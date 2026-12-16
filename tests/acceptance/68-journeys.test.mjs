// Plan 0.1.1 journeys J-1 to J-5: packed tarball, real pinned installer, scratch home (plan 0.1.1 section 6, rule 7.8).
// Every journey runs all its steps today and collects problems, so no step waits behind a first failure.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  UNICODE_SEGMENT,
  assertRestorable,
  assertRestorableFromText,
  captureOrigins,
  createSandbox,
  fingerprint
} from '../helpers/sandbox.mjs';
import { spawnSync } from 'node:child_process';
import { skillsCliSpec } from '../../scripts/lib/cli/core.mjs';
import { nodeCliInvocation } from '../../scripts/lib/node-cli.mjs';

const boxes = [];
afterEach(() => {
  for (const b of boxes.splice(0)) b.cleanup();
});
const box = opts => {
  const b = createSandbox({ packed: true, ...opts });
  boxes.push(b);
  return b;
};
const auditEntry = (sb, skill) => sb.exec(['harness', 'audit']).json?.data?.skills?.find(s => s.name === skill);
const errors = out => JSON.stringify(out.json?.errors || out.text.slice(0, 200)).slice(0, 240);
const restorable = (problems, label, origins, envelope, sb) => {
  try {
    assertRestorable(origins, envelope, sb);
  } catch (error) {
    problems.push(`${label}: ${String(error.message).split('\n')[0].slice(0, 240)}`);
  }
};

// J-1: one Skill for the given targets; in sync, the other folders untouched, HEAD holds it.
function firstUse(sb, problems, targets, untouched) {
  const before = untouched.map(t => fingerprint([sb.target(t)]));
  const added = sb.applyRaw(['add', sb.source('first-skill'), '--install', targets.join(',')]);
  if (added.status !== 0) problems.push(`J-1 add: ${errors(added)}`);
  const entry = auditEntry(sb, 'first-skill');
  for (const t of targets) if (entry?.targets?.[t]?.state !== 'in_sync') problems.push(`J-1: ${t} is ${entry?.targets?.[t]?.state}`);
  untouched.forEach((t, i) => {
    if (fingerprint([sb.target(t)]) !== before[i]) problems.push(`J-1: the ${t} folder changed`);
  });
  const head = sb.git(['ls-tree', '-r', '--name-only', 'HEAD']);
  if (head.status !== 0) problems.push(`J-1: workspace has no HEAD: ${head.stderr.trim()}`);
  else if (!/\/first-skill\/SKILL\.md/.test(head.stdout)) problems.push('J-1: HEAD does not hold the Skill');
}

// Text mode as the README prints it: preview without --json, then run the apply line the preview names.
function applyText(sb, args) {
  const preview = sb.exec(args, { json: false });
  const ref = preview.text.match(/--expect ([0-9a-f]{64})/)?.[1];
  if (preview.status !== 0 || !ref) return { ...preview, status: preview.status || 1 };
  return sb.exec([...args, '--yes', '--expect', ref], { json: false });
}
const printedRestores = text =>
  text
    .split('\n')
    .map(l => l.match(/(pitbox restore .+)$/)?.[1]?.trim())
    .filter(Boolean);
const restorableText = (problems, label, origins, text, sb) => {
  try {
    assertRestorableFromText(origins, printedRestores(text), sb);
  } catch (error) {
    problems.push(`${label}: ${String(error.message).split('\n')[0].slice(0, 240)}`);
  }
};
// The kept edit is in Git: HEAD is the update commit and no workspace path is left uncommitted.
function committed(sb, problems, label, skill) {
  const subject = sb.git(['log', '-1', '--format=%s']).stdout.trim();
  if (!new RegExp(`^pitbox update ${skill} \\S+$`).test(subject)) problems.push(`${label}: HEAD subject "${subject}"`);
  const dirty = sb.git(['status', '--porcelain']).stdout.trim();
  if (dirty) problems.push(`${label}: uncommitted paths ${dirty.split('\n').join(', ')}`);
}

// J-2: edit the installed copy; audit says diverged; diff shows the hunk and names the keep command;
// update --from <target id> takes it; restorable. `from` selects the path form instead of the target id.
function rescue(sb, problems, skill, { text = false, from } = {}) {
  const copy = sb.installed('claude-code', skill);
  if (!fs.existsSync(path.join(copy, 'SKILL.md'))) return problems.push('J-2 [setup]: no installed copy to edit');
  fs.appendFileSync(path.join(copy, 'SKILL.md'), 'Rescued local improvement.\n');
  const drift = auditEntry(sb, skill)?.targets?.['claude-code']?.drift;
  if (drift?.kind !== 'content' || drift?.direction !== 'diverged') problems.push(`J-2: drift ${JSON.stringify(drift)}`);
  const diff = sb.exec(['diff', skill, '--target', 'claude-code']).json;
  const hunks = (diff?.data?.files || []).find(f => f.path === 'SKILL.md')?.hunks?.join('\n') || '';
  if (!hunks.includes('+Rescued local improvement.')) problems.push('J-2: diff does not show the hunk');
  const hint = sb.exec(['diff', skill, '--target', 'claude-code'], { json: false }).text;
  if (!hint.includes(`Keep the installed version: pitbox update ${skill} --from claude-code.`))
    problems.push(`J-2: diff hint "${hint.trim().split('\n').pop().slice(0, 200)}"`);
  const origins = captureOrigins([sb.skillDir(skill)]);
  const args = ['update', skill, '--from', from || 'claude-code'];
  const applied = text ? applyText(sb, args) : sb.applyRaw(args);
  if (applied.status !== 0) return problems.push(`J-2 update --from: ${errors(applied)}`);
  if (!fs.readFileSync(path.join(sb.skillDir(skill), 'SKILL.md'), 'utf8').includes('Rescued local improvement.'))
    problems.push('J-2: the workspace did not take the edit');
  if (!text) return restorable(problems, 'J-2 restore', origins, applied.json, sb);
  committed(sb, problems, 'J-2 text', skill);
  // The next edit is taken the same way, without --force and without an "uncommitted changes" stop.
  fs.appendFileSync(path.join(copy, 'SKILL.md'), 'Second local improvement.\n');
  const again = applyText(sb, ['update', skill, '--from', 'claude-code']);
  if (again.status !== 0) problems.push(`J-2 text second update: ${again.text.trim().split('\n').slice(-3).join(' | ').slice(0, 240)}`);
  else committed(sb, problems, 'J-2 text second update', skill);
  // Last, because running the printed restore commits the old bytes before the check puts the current ones back.
  restorableText(problems, 'J-2 text restore', origins, applied.text, sb);
}

// J-2, two agents hold different edits: update without --from refuses and names one command per copy;
// update --from agents keeps that edit, and the replaced workspace version is restorable.
function rescueTwo(sb, problems, { text = false } = {}) {
  const skill = 'twin-skill';
  sb.addInstalled(skill, 'claude-code,agents');
  fs.appendFileSync(path.join(sb.installed('claude-code', skill), 'SKILL.md'), 'Claude Code edit.\n');
  fs.appendFileSync(path.join(sb.installed('agents', skill), 'SKILL.md'), 'Shared folder edit.\n');
  const refused = sb.exec(['update', skill], { json: !text });
  const said = text ? refused.text : JSON.stringify(refused.json?.errors || []);
  if (refused.status === 0) problems.push('J-2 two copies: update without --from did not refuse');
  for (const id of ['claude-code', 'agents'])
    if (!said.includes(`pitbox update ${skill} --from ${id}`)) problems.push(`J-2 two copies: no command for ${id}`);
  const origins = captureOrigins([sb.skillDir(skill)]);
  const args = ['update', skill, '--from', 'agents'];
  const preview = sb.exec(args, { json: !text });
  const warned = text ? preview.text : JSON.stringify(preview.json?.warnings || []);
  if (!/claude-code holds a different edit/.test(warned)) problems.push('J-2 two copies: the preview does not name the other edit');
  const applied = text ? applyText(sb, args) : sb.applyRaw(args);
  if (applied.status !== 0) return problems.push(`J-2 two copies update --from agents: ${errors(applied)}`);
  if (!fs.readFileSync(path.join(sb.skillDir(skill), 'SKILL.md'), 'utf8').includes('Shared folder edit.'))
    problems.push('J-2 two copies: the workspace did not take the agents edit');
  if (!fs.readFileSync(path.join(sb.installed('claude-code', skill), 'SKILL.md'), 'utf8').includes('Shared folder edit.'))
    problems.push('J-2 two copies: the Claude Code copy does not hold the kept edit');
  if (!text) return restorable(problems, 'J-2 two copies restore', origins, applied.json, sb);
  committed(sb, problems, 'J-2 two copies text', skill);
  restorableText(problems, 'J-2 two copies text restore', origins, applied.text, sb);
}

// J-3: adopt --activate, remove, run the printed restore step, bytes identical at the original paths.
function tryAndUndo(sb, problems) {
  const native = sb.source('native-skill', { dir: sb.installed('claude-code', 'native-skill') });
  const adopted = sb.applyRaw(['adopt', 'native-skill', '--activate']);
  if (adopted.status !== 0) return problems.push(`J-3 adopt: ${errors(adopted)}`);
  const workspaceDir = sb.skillDir('native-skill');
  if (!workspaceDir) return problems.push('J-3: adopt created no workspace Skill');
  const origins = captureOrigins([workspaceDir, native]);
  const removed = sb.applyRaw(['remove', 'native-skill']);
  if (removed.status !== 0) return problems.push(`J-3 remove: ${errors(removed)}`);
  for (const o of origins) if (fs.existsSync(o.path)) problems.push(`J-3: reported removed but still exists: ${o.path}`);
  restorable(problems, 'J-3 restore', origins, removed.json, sb);
}

describe('plan 0.1.1 journeys', () => {
  it(
    'J-1 first use: init, add a local source for Claude Code; it audits in sync, the shared folder is ' + 'untouched, HEAD holds the Skill',
    () => {
      const problems = [];
      firstUse(box({ name: 'j1' }), problems, ['claude-code'], ['agents']);
      expect(problems).toEqual([]);
    }
  );

  it(
    'J-2 rescue an edit: audit says diverged, diff shows the hunk, update --from takes it, the replaced version is ' +
      'restorable; in JSON and text mode, and with two agents holding different edits',
    () => {
      const problems = [];
      for (const text of [false, true]) {
        const sb = box({ name: text ? 'j2-text' : 'j2' });
        const found = [];
        sb.addInstalled('rescue-skill', 'claude-code');
        rescue(sb, found, 'rescue-skill', { text });
        rescueTwo(box({ name: text ? 'j2-two-text' : 'j2-two' }), found, { text });
        problems.push(...found.map(p => `[${text ? 'text' : 'json'}] ${p}`));
      }
      expect(problems).toEqual([]);
    },
    300000
  );

  it('J-3 try and undo: adopt --activate, remove, run the printed restore step, bytes identical at the original paths', () => {
    const problems = [];
    tryAndUndo(box({ name: 'j3' }), problems);
    expect(problems).toEqual([]);
  });

  it(
    'J-4 agent request: lifecycle_request sync, requests approve installs, request_status reports ' +
      'applied, a second approve changes nothing',
    () => {
      const problems = [];
      const sb = box({ name: 'j4' });
      sb.apply(['add', sb.source('requested-skill')]);
      sb.apply(['activate', 'requested-skill']);
      if (fs.existsSync(sb.installed('claude-code', 'requested-skill'))) problems.push('J-4 [setup]: already installed');
      const request = sb.tool('lifecycle_request', {
        skill: 'requested-skill',
        action: 'sync',
        targets: ['claude-code'],
        agent: 'journey-agent',
        reason: 'J-4'
      });
      if (!request.request_id) problems.push(`J-4 [setup]: request refused ${JSON.stringify(request).slice(0, 200)}`);
      else {
        const approved = sb.applyRaw(['requests', 'approve', request.request_id]);
        if (approved.status !== 0) problems.push(`J-4 approve: ${errors(approved)}`);
        if (!fs.existsSync(path.join(sb.installed('claude-code', 'requested-skill'), 'SKILL.md'))) problems.push('J-4: not installed');
        const status = sb.tool('request_status', { id: request.request_id });
        if (!(status.status === 'approved' && status.completed === true && status.result === 'applied'))
          problems.push(
            `J-4: request_status ${JSON.stringify({ status: status.status, completed: status.completed, result: status.result })}`
          );
        const watched = [sb.installed('claude-code', 'requested-skill'), path.join(sb.root, 'registry', '_requests')];
        const before = fingerprint(watched);
        sb.applyRaw(['requests', 'approve', request.request_id]);
        if (fingerprint(watched) !== before) problems.push('J-4: a second approve changed state');
      }
      expect(problems).toEqual([]);
    }
  );

  it(
    'J-5 non-ASCII home: J-1 to J-3 again with home, workspace and agent folders under a path with a space and a ' +
      'non-ASCII character, with the real installer for the shared folder; nothing half-written, no misencoded folder',
    () => {
      const problems = [];
      const sb = box({ name: 'j5', unicode: true, init: false });
      // Production installer resolution (no debug shim): warm a scratch npm cache once, then resolve offline.
      sb.env.PITBOX_DEBUG = '0';
      delete sb.env.PITBOX_NPM_CLI_DIR;
      delete sb.env.PITBOX68_INSTALLER;
      sb.env.npm_config_cache = path.join(sb.home, 'npm-cache');
      const warm = nodeCliInvocation('npx', ['--yes', skillsCliSpec, '--version']);
      const result = spawnSync(warm.file, warm.args, {
        cwd: sb.base,
        env: { ...sb.env, npm_config_offline: 'false', npm_config_prefer_offline: 'true' },
        encoding: 'utf8',
        timeout: 60000,
        shell: false
      });
      expect(result.status, result.error?.message || result.stderr).toBe(0);
      sb.env.npm_config_offline = 'true';
      const init = sb.exec(['init', sb.root, '--yes']);
      if (init.status !== 0 || !fs.existsSync(path.join(sb.root, 'registry', 'skills.yaml'))) {
        problems.push(`init: ${errors(init)}`);
        // Every later section is skipped and named, so J-5 can never pass with J-1 to J-3 unrun.
        problems.push('J-1 skipped: no workspace', 'J-2 skipped: no workspace', 'J-3 skipped: no workspace');
      } else {
        // J-1 with claude-code (Pitbox copies) and agents (the pinned installer copies and writes its lock entry).
        firstUse(sb, problems, ['claude-code', 'agents'], []);
        const agentsCopy = sb.installed('agents', 'first-skill');
        const reviewed = sb.skillDir('first-skill');
        if (!fs.existsSync(path.join(agentsCopy, 'SKILL.md'))) problems.push('J-1: no agents copy (pinned installer)');
        else if (reviewed && !fs.readFileSync(path.join(agentsCopy, 'SKILL.md')).equals(fs.readFileSync(path.join(reviewed, 'SKILL.md'))))
          problems.push('J-1: the agents copy holds other bytes than the reviewed Skill');
        const entry = sb.readLock().skills?.['first-skill'];
        if (!entry) problems.push('J-1: the installer wrote no lock entry');
        else if (!path.isAbsolute(entry.source) || !fs.existsSync(path.join(entry.source, 'SKILL.md')))
          problems.push(`J-1: the lock entry source does not resolve (${entry.source})`);
        rescue(sb, problems, 'first-skill', { from: sb.installed('claude-code', 'first-skill') });
        tryAndUndo(sb, problems);
      }
      // Nothing half-written and no lock left behind.
      for (const t of ['claude-code', 'agents']) {
        const dir = sb.target(t);
        for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : [])
          if (!fs.existsSync(path.join(dir, name, 'SKILL.md'))) problems.push(`half-written copy: ${t}/${name}`);
      }
      const walk = dir =>
        (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).flatMap(e =>
          e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
        );
      for (const f of walk(path.join(sb.root, 'private')).filter(f => /\.(lock|recovery)$/.test(f)))
        problems.push(`lock file left: ${path.relative(sb.root, f)}`);
      // F11: no wrongly encoded sibling of the non-ASCII folder.
      const siblings = fs.readdirSync(sb.base).filter(n => n !== UNICODE_SEGMENT && /^ws /.test(n));
      if (siblings.length) problems.push(`wrongly encoded folders next to "${UNICODE_SEGMENT}": ${siblings.join(', ')}`);
      expect(problems).toEqual([]);
    }
  );
});
