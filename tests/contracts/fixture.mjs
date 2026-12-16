import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach, expect} from 'vitest';
import YAML from 'yaml';
import {cli, isolatedCli, writeSkill} from '../fixtures/isolated-cli.mjs';

const workspaces = [];
afterEach(() => {
  for (const workspace of workspaces.splice(0)) workspace.cleanup();
});

export function workspace({shared = false} = {}) {
  const fixture = isolatedCli();
  if (!shared) workspaces.push(fixture);
  delete fixture.env.PITBOX_PROJECT;
  delete fixture.env.PITBOX_PACKAGE;
  fs.mkdirSync(path.join(fixture.home, '.pi/agent'), {recursive: true});
  fixture.run(['init', fixture.root, '--adopt', 'none', '--yes']);
  return fixture;
}

export function callCli(fixture, args, status = 0) {
  const result = spawnSync(process.execPath, [cli, ...args, '--json'], {
    cwd: fixture.base, env: fixture.env, encoding: 'utf8', timeout: 20000
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(status);
  return JSON.parse(result.stdout);
}

export const read = (fixture, file) => fs.readFileSync(path.join(fixture.root, file), 'utf8');
export const yaml = (fixture, file) => YAML.parse(read(fixture, file));
export const json = (fixture, file) => JSON.parse(read(fixture, file));
export const golden = name => JSON.parse(fs.readFileSync(new URL(name + '.json', import.meta.url), 'utf8'));
export const hex = expect.stringMatching(/^[a-f0-9]{64}$/);

export function addDirectory(fixture, name = 'sample-skill', {text = false} = {}) {
  const source = path.join(fixture.root, 'ingest/raw', name);
  writeSkill(source, name);
  if (!text) return fixture.apply(['add', source, '--category', 'meta', '--require-plan']);
  const args = ['ingest-from', source, '--category', 'meta'];
  const preview = fixture.run(args);
  const result = spawnSync(process.execPath, [cli, ...args, '--yes', '--expect', preview.data.plan_ref], {
    cwd: fixture.base, env: fixture.env, encoding: 'utf8', timeout: 20000
  });
  expect(result.status, result.stdout + result.stderr).toBe(0);
  return result;
}

export function tool(fixture, name, args = {}) {
  const [reply] = fixture.mcp([{method: 'tools/call', params: {name, arguments: args}}]);
  return reply.error ?? JSON.parse(reply.result.content[0].text);
}

// Plan 0.1.1 D1: a non-interactive decision on High findings is refused by default. Tests that exercise the 0.1.0
// acceptance flow first see the refusal, then play the owner's hand edit of the workspace settings (the setting
// itself can only be changed in a terminal).
export function ownerAllowsAgentFindings(fixture) {
  const file = path.join(fixture.root, 'registry', 'pitbox.settings.json');
  const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {schema_version: 1};
  fs.writeFileSync(file, JSON.stringify({...current, preferences: {...current.preferences, approval: {high_findings: 'agent'}}}));
  return fixture;
}
