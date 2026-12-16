import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {expect, it} from 'vitest';
import {REQUIRED_MANIFEST_FIELDS} from '../../scripts/lib/workspace.mjs';
import {addDirectory, callCli, golden, hex, json, read, tool, workspace, yaml} from './fixture.mjs';

const expected = golden('workspace');
const active = 'skills/active/meta/pitbox';

it('preserves the exact list of required manifest fields', () => {
  expect(REQUIRED_MANIFEST_FIELDS).toEqual(Object.keys(expected.manifest));
});

it('preserves the workspace layout, required manifest fields and deprecated lifecycle', () => {
  const f = workspace();
  expect(fs.readdirSync(path.join(f.root, 'skills/active')).sort()).toEqual(expected.categories);
  expect(fs.readdirSync(path.join(f.root, 'skills/inbox')).sort()).toEqual(expected.categories);
  expect(fs.statSync(path.join(f.root, 'ingest/raw')).isDirectory()).toBe(true);
  expect(read(f, active + '/SKILL.md')).toMatch(/^---\r?\nname: pitbox\r?\n/);
  const manifest = yaml(f, active + '/skill.yaml');
  expect(manifest).toEqual(expect.objectContaining(Object.fromEntries(
    Object.entries(expected.manifest).map(([key, value]) => [
      key, value === '' ? expect.any(String) : Array.isArray(value) ? expect.any(Array) : value && typeof value === 'object' ? expect.any(Object) : value
    ])
  )));
  addDirectory(f, 'sample-skill', {text: true});
  expect(read(f, 'ingest/processed/sample-skill/SKILL.md')).toContain('name: sample-skill');
  expect(fs.existsSync(path.join(f.root, 'ingest/raw/sample-skill'))).toBe(false);
  expect(yaml(f, 'ingest/ledger.yaml')).toMatchObject({schema_version: 1, entries: [expect.any(Object)]});
  const retired = 'skills/deprecated/meta/pitbox';
  fs.mkdirSync(path.dirname(path.join(f.root, retired)), {recursive: true});
  fs.renameSync(path.join(f.root, active), path.join(f.root, retired));
  fs.writeFileSync(path.join(f.root, retired, 'skill.yaml'), read(f, retired + '/skill.yaml').replace('lifecycle: active', 'lifecycle: deprecated'));
  expect(f.run(['status']).data.skills).toContainEqual(expect.objectContaining({name: 'pitbox', lifecycle: 'deprecated'}));
});

it('puts imported Skills in Inbox on disk, in CLI JSON and over MCP', () => {
  const f = workspace();
  addDirectory(f);
  // An Inbox Skill leaves Pitbox over MCP with name and state only (plan 0.1.1 E5).
  expect.soft(tool(f, 'skill_detail', {name: 'sample-skill'})).toMatchObject({name: 'sample-skill', state: 'inbox', servable: false});
  expect.soft(f.run(['status']).data.skills).toContainEqual(expect.objectContaining({name: 'sample-skill', lifecycle: 'inbox'}));
  expect.soft(fs.existsSync(path.join(f.root, 'skills/inbox/meta/sample-skill/SKILL.md'))).toBe(true);
  const file = path.join(f.root, 'skills/inbox/meta/sample-skill/skill.yaml');
  expect.soft(fs.existsSync(file) && yaml(f, 'skills/inbox/meta/sample-skill/skill.yaml')).toMatchObject({lifecycle: 'inbox'});
});

it.each([
  ['skills/in-progress/meta/old-skill', 'skills/in-progress'],
  ['skills/in-progress/inbox/old-drop', 'skills/in-progress/inbox'],
  [active, active + '/skill.yaml']
])('refuses the legacy source at %s in CLI and MCP without changing its bytes', (source, reportedPath) => {
  const f = workspace();
  const dir = path.join(f.root, source);
  if (source !== active) fs.cpSync(path.join(f.root, active), dir, {recursive: true});
  else {
    const file = path.join(dir, 'skill.yaml');
    fs.writeFileSync(file, read(f, source + '/skill.yaml').replace('lifecycle: active', 'lifecycle: in-progress'));
  }
  const relativeFiles = [source + '/SKILL.md', source + '/skill.yaml', 'registry/skills.yaml', 'REPO_MAP.md'];
  const snapshot = () => relativeFiles.map(file => fs.readFileSync(path.join(f.root, file)));
  const before = snapshot();
  const error = expect.objectContaining({
    code: 'legacy-layout',
    message: expect.stringContaining(reportedPath),
    hint: expect.stringContaining('pitbox validate')
  });
  for (const command of [['validate'], ['registry', 'build', '--yes'], ['registry', 'check']]) {
    expect.soft(callCli(f, command, 1)).toMatchObject({ok: false, errors: [error]});
  }
  expect.soft(tool(f, 'registry_search', {query: 'pitbox'})).toMatchObject({ok: false, errors: [error]});
  expect.soft(tool(f, 'skill_detail', {name: 'pitbox'})).toMatchObject(error);
  expect(snapshot()).toEqual(before);
});

it('globally deactivates through enabled false while retaining active lifecycle', () => {
  const f = workspace();
  f.apply(['deactivate', 'pitbox']);
  const off = {name: 'pitbox', lifecycle: 'active', enabled: false};
  expect(yaml(f, active + '/skill.yaml')).toMatchObject(off);
  f.run(['registry', 'report']);
  expect(json(f, 'registry/install-status.json').skills).toContainEqual(expect.objectContaining(off));
  // Plan 0.1.1: default search names a Skill the scan gate withholds only by name and state; --all keeps the fields.
  expect(f.run(['search', 'pitbox']).data.results).toContainEqual({name: 'pitbox', state: 'off'});
  expect(f.run(['search', 'pitbox', '--all']).data.results).toContainEqual(expect.objectContaining(off));
  expect(callCli(f, ['sync', 'pitbox', '--target', 'pi'], 1).errors).toMatchObject([
    {code: 'failed', message: expect.stringContaining('Off'), hint: expect.stringContaining('activation')}
  ]);
});

it('generates versioned registry, audit, install status, scan, pack and receipt files', () => {
  const f = workspace();
  expect(yaml(f, 'registry/skills.yaml')).toMatchObject(expected.registry);
  expect(read(f, 'REPO_MAP.md')).toContain(active);
  for (const file of ['harnesses']) {
    expect(yaml({root: fileURLToPath(new URL('../../', import.meta.url))}, 'registry/' + file + '.yaml'))
      .toMatchObject({schema_version: 1, [file]: expect.any(Object)});
  }
  f.run(['registry', 'report']);
  expect(json(f, 'registry/install-status.json').skills).toEqual(expect.arrayContaining([expect.objectContaining({name: 'pitbox'})]));
  f.run(['harness', 'audit']);
  expect(json(f, 'registry/harness-audit.json')).toMatchObject({schema_version: 2, skills: expect.anything()});
  expect(json(f, 'registry/scan-state.json')).toMatchObject({schema_version: 1, skills: {pitbox: hex}});
  f.apply(['provenance', 'set', 'pitbox', '--layer', 'internal', '--handle', 'example', '--publication', 'eligible']);
  f.apply(['pack', 'create', 'example-pack', '--members', 'pitbox']);
  expect(yaml(f, 'registry/packs.yaml')).toMatchObject({schema_version: 1, packs: [{name: 'example-pack', members: ['pitbox']}]});
  const out = path.join(f.base, 'exported');
  f.apply(['pack', 'export', 'example-pack', '--out', out, '--owner', 'Example', '--repo', 'example/example-pack']);
  expect(yaml({root: out}, 'skillpack.yaml')).toMatchObject({schema_version: 1, name: 'example-pack'});
  const batch = f.apply(['sync-all', '--skills', 'pitbox', '--target', 'pi']);
  expect(json(f, 'private/local/sync-runs/' + batch.data.run_id + '.json')).toMatchObject({
    schema_version: 1, id: batch.data.run_id, fingerprint: hex, plan: expect.any(Array), outcomes: expect.any(Array)
  });
  const installed = path.join(f.home, '.pi/agent/skills/pitbox/SKILL.md');
  fs.appendFileSync(installed, '\nSynthetic installed edit.\n');
  f.apply(['sync', 'pitbox', '--target', 'pi', '--replace-divergent', '--require-plan']);
  // provenance set above saved the workspace folder first (plan 0.1.1 statement 1); this row counts the agent copy backups.
  const backups = fs.readdirSync(path.join(f.root, 'registry/_backups/pitbox')).filter(name => name.startsWith('pi-'));
  expect(backups).toHaveLength(1);
  expect(read(f, 'registry/_backups/pitbox/' + backups[0] + '/SKILL.md')).toContain('Synthetic installed edit.');
}, 60000);

it('writes log rows and exposes request files and owner decisions', () => {
  const f = workspace();
  f.apply(['settings', 'set', 'preferences.scan.strict', 'true']);
  const rows = read(f, 'registry/operations.jsonl').trim().split('\n').map(line=>JSON.parse(line));
  const row = rows.find(entry=>entry.command==='settings set'&&!entry.op);
  expect(Object.keys(row)).toEqual(expect.arrayContaining(expected.operationsKeys));
  expect(row).toMatchObject({agent: 'pitbox', command: 'settings set', harnesses: [], result: 0});
  expect(rows.find(entry=>entry.command==='settings set'&&entry.op)?.detail?.ok).toBe(true);
  const queued = tool(f, 'lifecycle_request', {skill: 'pitbox', action: 'sync'});
  expect(queued).toMatchObject({queued: true, request_id: expect.any(String)});
  expect(json(f, 'registry/_requests/' + queued.request_id + '.json')).toMatchObject({skill: 'pitbox', status: 'pending'});
  f.apply(['requests', 'deny', queued.request_id, '--reason', 'Synthetic owner decision']);
  expect(tool(f, 'request_status', {id: queued.request_id})).toMatchObject({status: 'denied'});
});

it('callers honor the shared action, receipt, request, proposal and pack locks', () => {
  const f = workspace();
  const lock = (file) => {
    fs.mkdirSync(path.dirname(path.join(f.root, file)), {recursive: true});
    fs.writeFileSync(path.join(f.root, file), '{}');
  };
  lock('registry/request-queue.lock');
  expect(tool(f, 'lifecycle_request', {skill: 'pitbox', action: 'sync'})).toMatchObject({queued: false});
  lock('registry/proposal-queue.lock');
  expect(tool(f, 'propose_skill', {name: 'draft-skill', description: 'Fixture draft', agent: 'example',
    files: [{path: 'SKILL.md', content: '---\nname: draft-skill\ndescription: Fixture draft\n---\n'}]})).toMatchObject({queued: false});
  const pack = ['pack', 'create', 'example-pack', '--members', 'pitbox'];
  const plan = f.run(pack).data.plan_ref;
  lock('registry/.packs.lock');
  expect(callCli(f, [...pack, '--yes', '--expect', plan], 1).errors[0].message).toMatch(/Pack store busy/i);
  lock('private/local/sync-runs/install.lock');
  expect(callCli(f, ['sync', 'pitbox', '--target', 'pi', '--yes'], 1).errors[0].message).toMatch(/another pitbox action is running/i);
  lock('private/local/ui-actions.lock');
  expect(callCli(f, ['deactivate', 'pitbox', '--yes'], 1).errors[0].message).toMatch(/another pitbox action is running/i);
});

it('maps target IDs to default and overridden roots and audits legacy copies', () => {
  const f = workspace();
  const targets = () => Object.fromEntries(f.run(['sync', 'pitbox', '--target', 'agents']).data.install_targets.map(
    entry => [entry.id, path.relative(f.home, entry.destination).split(path.sep).join('/')]
  ));
  delete f.env.CLAUDE_CONFIG_DIR;
  delete f.env.XDG_CONFIG_HOME;
  expect(targets()).toEqual(expected.installTargets);
  f.env.CLAUDE_CONFIG_DIR = path.join(f.home, 'custom-claude');
  f.env.XDG_CONFIG_HOME = path.join(f.home, 'custom-config');
  expect(targets()).toEqual({...expected.installTargets, 'claude-code': 'custom-claude/skills', opencode: 'custom-config/opencode/skills'});
  for (const legacy of ['.codex/skills', '.opencode/skills']) {
    fs.cpSync(path.join(f.root, active), path.join(f.home, legacy, 'pitbox'), {recursive: true});
  }
  f.run(['harness', 'audit']);
  const audit = read(f, 'registry/harness-audit.json').replaceAll('\\\\', '/');
  for (const legacy of ['.codex/skills', '.opencode/skills']) expect(audit).toContain(legacy);
});
