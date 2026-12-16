import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { isolatedCli, writeSkill } from '../fixtures/isolated-cli.mjs';

let f;

beforeEach(() => {
  f = isolatedCli();
  delete f.env.PITBOX_PROJECT;
  f.apply(['init', f.root, '--adopt', 'none']);
});

afterEach(() => f?.cleanup());

const skillFile = dir => path.join(dir, 'SKILL.md');
const installedDir = name => path.join(f.env.CLAUDE_CONFIG_DIR, 'skills', name);
const registrySkill = name => f.run(['status']).data.skills.find(skill => skill.name === name);

function tool(name, args) {
  const [reply] = f.mcp([{ method: 'tools/call', params: { name, arguments: args } }]);
  expect(reply.error).toBeUndefined();
  expect(reply.result.isError).not.toBe(true);
  return JSON.parse(reply.result.content[0].text);
}

it('J1 brings a local source through add, scan, Inbox and activation before sync', () => {
  const name = 'sample-intake';
  const source = path.join(f.base, 'source');
  writeSkill(source, name);
  const add = ['add', source, '--category', 'meta', '--require-plan'];
  const preview = f.run(add);
  expect(preview.plan).toContainEqual(expect.objectContaining({
    scan: expect.objectContaining({ summary: expect.objectContaining({ high: 0 }) })
  }));
  expect(registrySkill(name)).toBeUndefined();
  f.run([...add, '--yes', '--expect', preview.data.plan_ref]);
  expect(registrySkill(name)).toMatchObject({ lifecycle: 'inbox' });
  const inbox = path.join(f.root, 'skills/inbox/meta', name);
  expect(fs.readFileSync(path.join(inbox, 'skill.yaml'), 'utf8')).toMatch(/^lifecycle: inbox$/m);
  expect(f.run(['scan', name, '--strict']).data).toMatchObject({
    recorded: 1, skills: [{ name, scan: { summary: { high: 0 } } }]
  });

  f.apply(['activate', name]);
  expect(registrySkill(name)).toMatchObject({ lifecycle: 'active' });
  expect(fs.existsSync(inbox)).toBe(false);
  expect(fs.existsSync(installedDir(name))).toBe(false);

  f.apply(['sync', name, '--target', 'claude-code', '--require-plan']);
  const canonical = skillFile(path.join(f.root, 'skills/active/meta', name));
  expect(fs.readFileSync(skillFile(installedDir(name)))).toEqual(fs.readFileSync(canonical));
  expect(tool('skill_detail', { name }).installed_in).toContain('claude-code');
});

it('J2 adopts an outside agent install into the registry and preserves the installed files', () => {
  const name = 'sample-adoption';
  const installed = installedDir(name);
  writeSkill(installed, name);
  const original = fs.readFileSync(skillFile(installed));
  expect(registrySkill(name)).toBeUndefined();
  expect(tool('registry_search', { query: name }).data.installed_ungoverned).toContainEqual(
    expect.objectContaining({ name, lifecycle: 'ungoverned' })
  );

  f.apply(['adopt', name, '--category', 'meta', '--require-plan']);
  expect(registrySkill(name)).toMatchObject({ lifecycle: 'inbox' });
  const governed = path.join(f.root, 'skills/inbox/meta', name);
  expect(fs.readFileSync(skillFile(governed), 'utf8')).toContain('Safe fixture instructions.');
  // Plan 0.1.1 E5: an Inbox Skill is found by name with its state only, never its text or origin.
  expect(tool('registry_search', { query: name }).data.results).toContainEqual({ name, state: 'inbox', servable: false });
  expect(fs.readdirSync(installed)).toEqual(['SKILL.md']);
  expect(fs.readFileSync(skillFile(installed))).toEqual(original);
});

it('J4 discovers a registry-only Skill and installs it only after the owner approves the reviewed plan', () => {
  const name = 'sample-discovery';
  const source = path.join(f.base, 'source');
  writeSkill(source, name);
  fs.appendFileSync(skillFile(source), 'Fixture paragraph.\n'.repeat(300) + 'Below the detail limit.\n');
  f.apply(['add', source, '--category', 'meta', '--require-plan']);
  f.apply(['activate', name]);

  const search = () => tool('registry_search', { query: name, k: 1 }).data.results;
  const absent = () => expect(fs.existsSync(installedDir(name))).toBe(false);
  expect(search()).toMatchObject([{ name, lifecycle: 'active', scope: 'registry', origin_url: null }]);
  const detail = tool('skill_detail', { name });
  expect(detail).toMatchObject({ name, lifecycle: 'active', installed_in: [] });
  expect(detail.skill_md_excerpt).toContain('Safe fixture instructions.');
  expect(detail.skill_md_excerpt).toHaveLength(4000);
  expect(detail.skill_md_excerpt).not.toContain('Below the detail limit.');
  absent();

  const queued = tool('lifecycle_request', { skill: detail.name, action: 'sync', targets: ['claude-code'] });
  expect(queued).toMatchObject({ queued: true, request_id: expect.any(String) });
  const status = () => tool('request_status', { id: queued.request_id });
  expect(status()).toMatchObject({ skill: name, action: 'sync', status: 'pending', completed: false });
  absent();

  // Plan 0.1.1 D3: the approval shows the reviewed sync plan and applies it in the same step.
  const review = f.run(['requests', 'approve', queued.request_id, '--require-plan']);
  absent();
  f.run(['requests', 'approve', queued.request_id, '--require-plan', '--yes', '--expect', review.data.plan_ref]);
  const canonical = skillFile(path.join(f.root, 'skills/active/meta', name));
  expect(fs.readFileSync(skillFile(installedDir(name)))).toEqual(fs.readFileSync(canonical));
  expect(status()).toMatchObject({ status: 'approved', completed: true, result: 'applied' });
  expect(search()).toMatchObject([{ name, scope: 'global' }]);
});
