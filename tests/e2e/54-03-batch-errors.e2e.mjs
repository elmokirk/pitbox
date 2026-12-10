import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {expect, it} from 'vitest';
import {callCli, workspace} from '../contracts/fixture.mjs';
import {isolatedCli, writeSkill} from '../fixtures/isolated-cli.mjs';
import {args, partialSyncFixture} from '../fixtures/54-03-partial-sync.mjs';

it('keeps two successful installs beside the J6 failure and in the saved receipt', () => {
  const f = isolatedCli();
  try {
    const rejected = partialSyncFixture(f);
    const preview = callCli(f, args);
    const applied = callCli(f, [...args, '--yes', '--expect', preview.data.plan_ref], 1);
    expect(applied.data.items).toHaveLength(3);
    for (const value of rejected) expect(JSON.stringify(applied)).not.toContain(value);
    expect(applied.data.items).toEqual(expect.arrayContaining([
      {skill: 'fixture-first', target: 'claude-code', status: 'succeeded'},
      {skill: 'fixture-second', target: 'claude-code', status: 'succeeded'},
      {skill: 'fixture-missing', target: 'claude-code', status: 'failed', error: {
        code: 'sync-batch-failed', skill: 'fixture-missing', message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/)
      }}
    ]));
    expect(callCli(f, ['sync-all', '--status', applied.data.run_id]).data.items).toEqual(applied.data.items);
  } finally { f.cleanup(); }
});

it('rejects a reviewed sync after a destination changes', () => {
  const f = workspace();
  const args = ['sync-all', '--skills', 'pitbox', '--target', 'pi'];
  const preview = callCli(f, args);
  const destination = path.join(f.home, '.pi/agent/skills/pitbox');
  fs.mkdirSync(destination, {recursive: true});
  const changed = path.join(destination, 'SKILL.md');
  fs.writeFileSync(changed, 'Unreviewed state');
  const rejected = callCli(f, [...args, '--yes', '--expect', preview.data.plan_ref], 1);
  expect(rejected.errors[0]).toMatchObject({code: 'plan-stale', hint: expect.stringMatching(/\S/)});
  expect(fs.readFileSync(changed, 'utf8')).toBe('Unreviewed state');
});

it('revalidates a mixed intake before writing its healthy Skill to the Inbox', () => {
  const f = workspace();
  const source = path.join(f.base, 'mixed-intake');
  const healthy = path.join(source, 'healthy-tool');
  writeSkill(healthy, 'healthy-tool');
  writeSkill(path.join(source, 'other-source'), 'Bad_Name');
  const args = ['add', source, '--strict'];
  const preview = callCli(f, args, 1);
  expect(preview.data?.plan_ref).toEqual(expect.stringMatching(/^[a-f0-9]{64}$/));
  const inbox = path.join(f.root, 'skills/inbox/knowledge/healthy-tool');
  const confirm = ref => callCli(f, [...args, '--yes', '--expect', ref], 1);
  const preload = path.join(f.base, 'change-on-lock.mjs');
  fs.writeFileSync(preload, `import fs from 'node:fs';
import path from 'node:path';
const open = fs.openSync;
fs.openSync = (file, flags, ...args) => {
  const fd = open(file, flags, ...args);
  if (flags === 'wx' && path.basename(file) === 'ui-actions.lock') {
    fs.writeFileSync(${JSON.stringify(path.join(healthy, 'notes.txt'))}, 'Changed after review.');
  }
  return fd;
};`);
  const originalOptions = f.env.NODE_OPTIONS;
  f.env.NODE_OPTIONS += ' --import=' + pathToFileURL(preload).href;
  let stale;
  try { stale = confirm(preview.data.plan_ref); }
  finally { f.env.NODE_OPTIONS = originalOptions; }
  expect(stale.errors[0]).toMatchObject({code: 'plan-stale', message: 'The reviewed intake source changed before staging.'});
  expect(stale.actions).toEqual([]);
  expect(fs.existsSync(inbox)).toBe(false);

  const fresh = callCli(f, args, 1);
  expect(fresh.data.plan_ref).not.toBe(preview.data.plan_ref);
  const applied = confirm(fresh.data.plan_ref);
  expect(applied.data.items).toEqual([{skill: 'healthy-tool', status: 'succeeded'}, fresh.data.items[0]]);
  expect(fs.readFileSync(path.join(inbox, 'notes.txt'), 'utf8')).toBe('Changed after review.');
});
