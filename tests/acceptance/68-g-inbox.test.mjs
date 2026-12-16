// Plan 0.1.1 job G: AC-G1 (pitbox inbox) and AC-G2 (UI to CLI parity table).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, createSandbox } from '../helpers/sandbox.mjs';

const boxes = [];
afterEach(() => {
  for (const b of boxes.splice(0)) b.cleanup();
});
const box = opts => {
  const b = createSandbox(opts);
  boxes.push(b);
  return b;
};

describe('plan 0.1.1 job G', () => {
  it('AC-G1 pitbox inbox lists staged Skills grouped by Source and the pending request, each with its next command', () => {
    const sb = box({ name: 'g1' });
    for (const [source, skills] of [
      ['source-one', ['alpha-one', 'alpha-two']],
      ['source-two', ['beta-one']]
    ]) {
      const repo = path.join(sb.sources, source);
      for (const skill of skills) sb.source(skill, { dir: path.join(repo, 'skills', skill) });
      sb.exec(['ingest-from', repo, '--yes']);
    }
    sb.addInstalled('installed-one');
    const q = sb.tool('lifecycle_request', { skill: 'installed-one', action: 'deactivate', agent: 'g-agent' });
    // Setup proof (runs today): three staged Skills and one pending request exist before the inbox is read.
    const staged = (sb.exec(['status']).json?.data?.skills || []).filter(r => r.lifecycle === 'inbox').map(r => r.name);
    expect.soft(staged.sort(), 'setup: staged Skills').toEqual(['alpha-one', 'alpha-two', 'beta-one']);
    expect.soft(q.request_id, 'setup: pending request').toBeTruthy();
    const out = sb.exec(['inbox']);
    expect.soft(out.status, out.text.slice(0, 300)).toBe(0);
    const data = out.json?.data || {};
    const sources = data.sources || [];
    expect.soft(sources.map(g => g.source).length).toBe(2);
    expect.soft(sources.flatMap(g => (g.skills || []).map(r => r.name)).sort()).toEqual(['alpha-one', 'alpha-two', 'beta-one']);
    for (const group of sources) {
      expect.soft(typeof group.high).toBe('number');
      expect.soft(typeof group.medium).toBe('number');
      for (const row of group.skills || []) expect.soft(row.next).toMatch(/^pitbox /);
    }
    expect.soft((data.requests || []).map(r => r.id)).toEqual([q.request_id]);
    expect.soft(data.requests?.[0]?.next ?? '').toMatch(/^pitbox requests (approve|show) /);
    let brief = null;
    try {
      brief = JSON.parse(sb.exec(['inbox', '--brief']).stdout);
    } catch {}
    expect.soft(brief).toMatchObject({ staged: 3, requests: 1 });
  });

  it('AC-G2 every UI write action names the CLI command it runs, and each command exists in help all', () => {
    const table = JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'acceptance', '68-ui-cli-parity.json'), 'utf8'));
    const types = fs.readFileSync(path.join(REPO, 'ui', 'shared', 'types', 'pitbox.ts'), 'utf8');
    const union = types.slice(types.indexOf('export type ActionIntent'), types.indexOf('export interface ActionPreview'));
    // Every quoted literal between `kind:` and the next `;`, so a kind added as an alternative counts too.
    const kinds = [
      ...new Set([...union.matchAll(/kind:\s*([^;]+);/g)].flatMap(m => [...m[1].matchAll(/'([A-Za-z]+)'/g)].map(k => k[1])))
    ].sort();
    expect(kinds.length).toBeGreaterThan(0);
    const named = new Map(table.rows.map(r => [r.ui_action, r.cli]));
    expect(
      kinds.filter(k => !named.has(k)),
      'UI actions without a CLI command in the parity table'
    ).toEqual([]);
    // Every server route that can change state is the action pipeline, a direct write with its CLI equivalent,
    // or named as read-only with a reason; a new route fails until the table accounts for it.
    const api = path.join(REPO, 'ui', 'server', 'api');
    const walk = dir =>
      fs
        .readdirSync(dir, { withFileTypes: true })
        .flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    const routes = walk(api)
      .filter(f => /\.(post|put|patch|delete)\.ts$/.test(f))
      .map(f => path.relative(api, f).split(path.sep).join('/'))
      .sort();
    const listed = [...table.pipeline, ...table.direct.map(d => d.route), ...table.read_only.map(r => r.route)];
    expect(routes.filter(r => !listed.includes(r)), 'mutating routes outside the parity table').toEqual([]);
    expect(listed.filter(r => !routes.includes(r)), 'parity entries for routes that do not exist').toEqual([]);
    // Command routes from the structured help: literal words before the first placeholder or option,
    // alternatives split on `|` (`requests approve|deny <id>` is two routes).
    const sb = box({ name: 'g2', init: false });
    const help = JSON.parse(sb.exec(['help', 'all', '--json']).stdout).data;
    const literal = text => {
      const words = [];
      for (const token of text.split(/\s+/)) {
        if (!/^[a-z][a-z|-]*$/.test(token)) break;
        words.push(token.split('|'));
      }
      return words;
    };
    const known = new Set();
    for (const section of help.sections)
      for (const [syntax] of section.commands)
        literal(syntax).reduce((acc, alternatives) => acc.flatMap(prefix => alternatives.map(a => [...prefix, a])), [[]])
          .forEach(route => known.add(route.join(' ')));
    const commands = [...table.rows.map(r => r.cli), ...table.direct.map(d => d.cli).filter(Boolean)];
    const unknown = commands.filter(cli => !known.has(literal(cli.replace(/^pitbox\s+/, '')).map(w => w.join('|')).join(' ')));
    expect(unknown).toEqual([]);
  });
});
