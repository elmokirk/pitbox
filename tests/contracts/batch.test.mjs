import fs from 'node:fs';
import path from 'node:path';
import {expect, it} from 'vitest';
import {cli, writeSkill} from '../fixtures/isolated-cli.mjs';
import {deepIntakePath, unsafeIntakeNames} from '../fixtures/54-03-intake.mjs';
import {spawnSync} from 'node:child_process';
import {callCli, golden, tool, workspace} from './fixture.mjs';

const batch = golden('batch-envelope');
const codes = golden('error-codes');

it.each(unsafeIntakeNames)('keeps a refused intake and MCP selection free of unsafe names: %s', name => {
  const f = workspace();
  const source = path.join(f.base, 'intake-fixture');
  writeSkill(source, JSON.stringify(name));
  const note = path.join(source, deepIntakePath);
  fs.mkdirSync(path.dirname(note), {recursive: true});
  fs.writeFileSync(note, 'Synthetic notes.');
  const command = ['add', source, '--strict', '--json'];
  const result = spawnSync(process.execPath, [cli, ...command], {cwd: f.base, env: f.env, encoding: 'utf8', timeout: 20000});
  const body = JSON.parse(result.stdout);
  expect(result.status).toBe(1);
  expect.soft(body.data.items).toMatchObject([{source: 'Intake source', status: 'failed',
    error: {source: 'Intake source', code: 'scan-limit', message: expect.stringMatching(/depth/i), hint: expect.stringMatching(/\S/)}
  }]);
  expect.soft(body.errors).toEqual(body.data.items.map(item => item.error));
  const [reply] = f.mcp([{method: 'tools/call', params: {name: 'skill_detail', arguments: {name}}}]);
  expect(reply.result.isError).toBe(true);
  expect(JSON.parse(reply.result.content[0].text)).toMatchObject({code: expect.stringMatching(/^invalid-(name|arguments)$/)});
  for (const value of [name, source, 'synthetic-subpath', 'hidden-intake']) {
    expect.soft(result.stdout + result.stderr).not.toContain(value);
    expect.soft(JSON.stringify(reply)).not.toContain(value);
  }
});

function expectErrors(errors) {
  expect(errors).not.toHaveLength(0);
  for (const error of errors) {
    expect(codes).toContain(error.code);
    expect(Object.keys(error)).toEqual(expect.arrayContaining(batch.requiredErrorKeys));
    for (const key of ['message', 'hint']) expect(error[key]).toEqual(expect.stringMatching(/\S/));
    for (const key of batch.optionalErrorKeys) if (Object.hasOwn(error, key)) expect(error[key]).toEqual(expect.any(String));
  }
}

it.each([
  {args: ['sync', 'absent', '--target', 'pi']},
  {args: ['settings', 'set', 'preferences.usage.enabled', 'true']},
  {args: ['add', 'missing-source']},
  {args: ['pack', 'show', 'missing-pack']}
])('returns actionable structured errors for $args', ({args}) => {
  expectErrors(callCli(workspace(), args, 1).errors);
});

it('emits succeeded, skipped and failed statuses for real sync runs', () => {
  const f = workspace();
  const args = ['sync-all', '--skills', 'pitbox', '--target', 'pi'];
  const result = f.apply(args);
  expect.soft(result.schema_version).toBe(batch.schema_version);
  expect.soft(result.data.items).toEqual([expect.objectContaining({status: batch.statuses[0]})]);
  expect.soft(f.apply(args).data.items).toEqual([expect.objectContaining({status: batch.statuses[1]})]);
  fs.writeFileSync(path.join(f.env.PITBOX_NPM_CLI_DIR, 'npx-cli.js'), 'process.exit(1);');
  const mixed = ['sync-all', '--skills', 'pitbox', '--target', 'claude-code,pi'];
  const preview = f.run(mixed);
  const failed = callCli(f, [...mixed, '--yes', '--expect', preview.data.plan_ref], 1);
  expect.soft(failed.data.items).toEqual(expect.arrayContaining([expect.objectContaining({status: batch.statuses[2]})]));
});

it('pins codes emitted by real argument and packaging failures', () => {
  const f = workspace();
  const invalid = callCli(f, ['sync', 'pitbox', '--agent', 'pi'], 1);
  expect(invalid.errors.map(error => error.code)).toEqual(['failed']);
  const absent = callCli(f, ['add', 'missing-source'], 1);
  expect(absent.errors.map(error => error.code)).toEqual(['not-found']);

  // A Skill marked personal blocks export; a merely private one is marked shareable by the reviewed plan.
  const manifest = path.join(f.root, 'skills/active/meta/pitbox/skill.yaml');
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('personal_context: false', 'personal_context: true'));
  f.apply(['pack', 'create', 'example-pack', '--members', 'pitbox']);
  const blocked = callCli(f, ['pack', 'export', 'example-pack', '--owner', 'Example', '--repo', 'example/example-pack',
    '--out', path.join(f.base, 'exported')], 1);
  expect(blocked.errors.map(error => error.code)).toContain('publish-blocked');
  for (const error of [...invalid.errors, ...absent.errors, ...blocked.errors]) expect(codes).toContain(error.code);
});

it('rejects corrupt batch receipt JSON without returning parser excerpts', () => {
  const f = workspace();
  const stored = f.apply(['sync-all', '--skills', 'pitbox', '--target', 'pi']).data.run_id;
  const file = path.join(f.root, 'private/local/sync-runs', stored + '.json');
  const values = ['C:/Users/Example/private/data.txt', 'ghp_' + 'x'.repeat(36)];
  values.push(...values.map(value => encodeURIComponent(value).replaceAll('_', '%5F')));
  fs.writeFileSync(file, values.join(' '));
  const body = callCli(f, ['sync-all', '--status', stored], 1);
  expectErrors(body.errors);
  expect(body.errors[0].code).toBe('unexpected-envelope');
  for (const value of values) expect(JSON.stringify(body)).not.toContain(value);
});

it('returns safe per-item selection errors and preserves CLI and MCP diagnostics', () => {
  const f = workspace();
  const unsafe = ['C:/Users/Example/private/notes.txt', 'ghp_' + 'a'.repeat(36)];
  const variants = [...unsafe, ...unsafe.map(value => encodeURIComponent(value).replaceAll('_', '%5F'))];
  for (const name of ['missing-skill', ...variants]) {
    const cli = callCli(f, ['sync', name, '--target', 'pi'], 1);
    const mcp = tool(f, 'skill_detail', {name});
    if (name === 'missing-skill') {
      expect(cli.data.items[0]).toMatchObject({skill: name, error: {code: 'tool-failed'}});
      expect(mcp).toMatchObject({code: 'skill-not-found', hint: 'Call registry_search to find the exact name.'});
    } else {
      expect(mcp).toMatchObject({code: cli.errors[0].code, hint: cli.errors[0].hint});
      expect(cli.data.items[0]).toMatchObject({source: 'Selected Skill'});
      expect(JSON.stringify([cli, mcp])).not.toContain(name);
    }
  }
  for (const args of [
    ['sync-all', '--target', 'pi'],
    ['deactivate-selected', '--harness', 'pi']
  ]) {
    const command = [...args, '--skills', ['pitbox', 'missing-skill', ...variants].join(',')];
    const preview = callCli(f, command, 1);
    expect(preview.data.items).toHaveLength(5);
    const receipt = callCli(f, [...command, '--yes', '--expect', preview.data.plan_ref], 1);
    expect(receipt.data.items).toHaveLength(6);
    expect(receipt.data.items[0].status).toBe('succeeded');
    for (const value of variants) expect(JSON.stringify([preview, receipt])).not.toContain(value);
  }
});

it.each(['sync-all', 'deactivate-selected'])('validates saved %s results before status and resume', command => {
  const f = workspace();
  const args = command === 'sync-all' ? [command, '--target', 'pi'] : [command];
  const stored = f.apply([...args, '--skills', 'pitbox']).data.run_id;
  const file = path.join(f.root, 'private/local/sync-runs', stored + '.json');
  const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  const token = 'ghp_' + 'x'.repeat(36);
  const encoded = token.replace('_', '%5f').replaceAll('x', '%78');
  const invalidName = 'C:/Users/Example/private/data.txt';
  const diagnostic = 'Installer reported ' + token + ' and ' + encoded;
  const receipt = structuredClone(original);
  Object.assign(receipt.outcomes[0], { result: 'failed', error: diagnostic, hint: diagnostic, extra: invalidName });
  fs.writeFileSync(file, JSON.stringify(receipt));
  const safe = callCli(f, [command, '--status', stored]);
  expect(safe.data.outcomes[0].error).toContain('[token redacted]');
  expect(safe.data.outcomes[0]).not.toHaveProperty('extra');
  for (const value of [token, encoded, invalidName]) expect(JSON.stringify(safe)).not.toContain(value);
  for (const bad of [
    current => { if (command === 'sync-all') current.plan[0].skills = null; else current.plan[0].steps = null; },
    current => { if (command === 'sync-all') current.plan[0].skills[0] = invalidName; else current.selection[0] = invalidName; },
    current => { if (command === 'sync-all') current.outcomes[0].applied = [invalidName]; else current.outcomes[0].name = invalidName; }
  ]) {
    const corrupt = structuredClone(original);
    bad(corrupt);
    fs.writeFileSync(file, JSON.stringify(corrupt));
    for (const flags of [['--status', stored], ['--resume', stored, '--yes']]) {
      const body = callCli(f, [command, ...flags], 1);
      expectErrors(body.errors);
      expect(body.errors[0].code).toBe('unexpected-envelope');
      expect(JSON.stringify(body)).not.toContain(invalidName);
    }
  }
});

it('gives the same no-workspace recovery hint in a CLI command and an MCP tool', () => {
  const f = workspace();
  f.env.PITBOX_ROOT = path.join(f.base, 'missing-workspace');
  const cli = callCli(f, ['sync', 'pitbox', '--target', 'pi'], 1).errors[0];
  expect(cli.message).not.toContain(f.env.PITBOX_ROOT);
  const mcp = tool(f, 'skill_detail', {name: 'pitbox'});
  expect(cli).toMatchObject({code: 'no-workspace', hint: expect.stringMatching(/pitbox init/)});
  expect(mcp.data).toMatchObject({code: cli.code, hint: cli.hint});
});
