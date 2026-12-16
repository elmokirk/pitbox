// Plan 0.1.1 job C, "Drift truth": AC-C1 to AC-C5. State fixtures come from tests/fixtures/68-states.json (rule 7.5).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  STATES,
  applyState,
  assertRestorable,
  captureOrigins,
  createSandbox,
  fingerprint,
  stateSource,
  removeTree
} from '../helpers/sandbox.mjs';

const boxes = [];
afterEach(() => {
  for (const b of boxes.splice(0)) b.cleanup();
});
const box = opts => {
  const b = createSandbox(opts);
  boxes.push(b);
  return b;
};
const audit = sb => sb.run(['harness', 'audit']).data;
const auditEntry = (sb, skill) => audit(sb).skills.find(s => s.name === skill);
const textRow = (sb, skill) =>
  sb
    .exec(['harness', 'audit'], { json: false })
    .stdout.split('\n')
    .find(l => l.startsWith(skill + ' ')) || '';

describe('plan 0.1.1 job C', () => {
  it(
    'AC-C1 equal versions with a changed copy are content drift in direction diverged, in the audit, its ' +
      'counts and the update evidence',
    () => {
      const sb = box({ name: 'c1' });
      sb.addInstalled('edited', 'claude-code');
      fs.appendFileSync(path.join(sb.installed('claude-code', 'edited'), 'SKILL.md'), 'Edited in the agent folder.\n');
      const data = audit(sb);
      const target = data.skills.find(s => s.name === 'edited').targets['claude-code'];
      expect.soft(target.drift).toMatchObject({ kind: 'content', direction: 'diverged' });
      expect.soft(Object.keys(data.drift_counts)).toEqual(['diverged/content']);
      const evidence = sb.exec(['update', 'edited', '--from', sb.installed('claude-code', 'edited')], { json: false }).text;
      expect.soft(evidence).not.toMatch(/\b(?:behind|ahead|older|newer)\b/i);
    }
  );

  it(
    'AC-C2 update applies a changed upstream without --force on an untracked Skill, keeps the replaced ' +
      'version restorable, and refuses only a tracked modified Skill',
    () => {
      const sb = box({ name: 'c2' });
      const src = sb.source('upstream');
      sb.apply(['add', src, '--install', 'claude-code']);
      // Precondition built explicitly, so it survives auto-commit (job A): auto-commit off, a workspace without commits.
      sb.applyRaw(['settings', 'set', 'preferences.history.auto_commit', 'false']);
      removeTree(path.join(sb.root, '.git'));
      expect.soft(sb.git(['init', '-q']).status).toBe(0);
      expect.soft(sb.git(['rev-parse', '--verify', 'HEAD']).status, 'precondition: no commit').not.toBe(0);
      expect.soft(sb.git(['ls-files', 'skills']).stdout.trim(), 'precondition: the Skill is untracked').toBe('');
      fs.appendFileSync(path.join(src, 'SKILL.md'), 'Upstream improvement one.\n');
      const origins = captureOrigins([sb.skillDir('upstream')]);
      const applied = sb.applyRaw(['update', 'upstream']);
      expect.soft(applied.status, JSON.stringify(applied.json?.errors)).toBe(0);
      expect.soft(fs.readFileSync(path.join(sb.skillDir('upstream'), 'SKILL.md'), 'utf8')).toContain('Upstream improvement one.');
      try {
        assertRestorable(origins, applied.json, sb);
      } catch (error) {
        expect.soft(error.message, 'replaced version restorable').toBe('');
      }
      // Tracked and locally modified, with a changed upstream: the one case that refuses.
      sb.git(['add', '-A']);
      expect.soft(sb.git(['commit', '-qm', 'owner commit']).status).toBe(0);
      fs.appendFileSync(path.join(sb.skillDir('upstream'), 'SKILL.md'), 'Local uncommitted change.\n');
      fs.appendFileSync(path.join(src, 'SKILL.md'), 'Upstream improvement two.\n');
      // The refusal comes at apply: preview, then apply the reviewed plan in text form.
      const refusedPreview = sb.exec(['update', 'upstream']);
      const ref = refusedPreview.json?.data?.plan_ref;
      const refused = sb.exec(['update', 'upstream', '--yes', ...(ref ? ['--expect', ref] : [])], { json: false });
      expect.soft(refused.status).not.toBe(0);
      expect.soft(refused.text).toMatch(/SKILL\.md/);
      expect.soft(refused.text).toMatch(/commit/i);
      expect.soft(refused.text).toMatch(/--force/);
    }
  );

  it('AC-C3 CLI text, --json, MCP and the state labels name the same state for every fixture in 68-states.json', () => {
    const problems = [];
    const words = STATES.states.map(s => s.expect.word);
    for (const state of STATES.states) {
      const sb = box({ name: 'c3' });
      sb.apply(['add', stateSource(sb), '--install', STATES.target]);
      applyState(sb, state);
      const target = auditEntry(sb, STATES.skill)?.targets?.[STATES.target];
      if (!target) {
        problems.push(`${state.id}: no audit entry`);
        sb.cleanup();
        continue;
      }
      const { state: want, drift, word } = state.expect;
      if (want && target.state !== want) problems.push(`${state.id}: json state ${target.state}, expected ${want}`);
      if (drift !== undefined) {
        const got = target.drift && { kind: target.drift.kind, direction: target.drift.direction };
        if (JSON.stringify(got) !== JSON.stringify(drift))
          problems.push(`${state.id}: json drift ${JSON.stringify(got)}, expected ${JSON.stringify(drift)}`);
      }
      const mcp = JSON.stringify(sb.tool('drift_report', { name: STATES.skill }));
      if (drift && !mcp.includes(`"direction":"${drift.direction}"`))
        problems.push(`${state.id}: MCP drift_report lacks direction ${drift.direction}`);
      if (want && !mcp.includes(`"state":"${want}"`)) problems.push(`${state.id}: MCP drift_report lacks state ${want}`);
      // The Claude Code column of the text row: between the name and the first column separator.
      const cell = textRow(sb, STATES.skill).slice(STATES.skill.length).split('|')[0].trim();
      if (!cell.toLowerCase().includes(word.toLowerCase())) problems.push(`${state.id}: text cell "${cell}" lacks "${word}"`);
      for (const otherWord of words.filter(w => w !== word))
        if (cell.toLowerCase().includes(otherWord.toLowerCase())) problems.push(`${state.id}: text cell "${cell}" says "${otherWord}"`);
      sb.cleanup();
    }
    expect(problems).toEqual([]);
  });

  it(
    'AC-C4 add --install claude-code,agents gives exactly two folders in sync, counted as folders with ' + 'the agents each folder reaches',
    () => {
      const sb = box({ name: 'c4' });
      sb.addInstalled('two-folders', 'claude-code,agents');
      const entry = auditEntry(sb, 'two-folders');
      const inSync = Object.entries(entry.targets)
        .filter(([, t]) => t.state === 'in_sync')
        .map(([id]) => id)
        .sort();
      expect.soft(inSync).toEqual(['agents', 'claude-code']);
      expect.soft([...entry.targets['claude-code'].visible_to].sort()).toEqual(['claude-code']);
      expect.soft([...entry.targets.agents.visible_to].sort()).toEqual(['codex', 'cursor', 'opencode', 'pi']);
      expect.soft(entry.coverage).toEqual({ installed: 2, total: 2 });
      expect.soft(textRow(sb, 'two-folders')).toMatch(/2\/2 folders/);
    }
  );

  it(
    'AC-C5 harness audit carries per agent folder the Skill count and description characters, labelled ' +
      'as an estimate, deterministic and read-only',
    () => {
      const sb = box({ name: 'c5' });
      const d1 = 'Short description for the load estimate test.',
        d2 = 'A second, somewhat longer description for the load estimate test.';
      sb.addInstalled('load-one', 'claude-code', { description: d1 });
      sb.addInstalled('load-two', 'claude-code', { description: d2 });
      const watched = [path.join(sb.root, 'skills'), sb.target('claude-code')];
      const before = fingerprint(watched);
      const first = audit(sb),
        second = audit(sb);
      const group = data => data.storage_groups.find(g => g.id === 'claude-code');
      expect.soft(group(first).load_estimate).toEqual({ skills: 2, description_chars: d1.length + d2.length });
      expect.soft(group(second).load_estimate).toEqual(group(first).load_estimate);
      expect.soft(fingerprint(watched)).toBe(before);
      // Loose text check (rule 7.6): one line names the folder's two numbers and calls them an estimate.
      const text = sb.exec(['harness', 'audit'], { json: false }).stdout.split('\n');
      const line = text.find(l => /\b2\b/.test(l) && l.includes(String(d1.length + d2.length)) && /estimate/i.test(l));
      expect.soft(line, 'a text line with the Skill count, the character sum and the word estimate').toBeTruthy();
    }
  );
});
