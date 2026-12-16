// Self-check of the plan 0.1.1 helper: assertRestorable executes the printed command into an empty target and compares bytes.
// These titles carry no AC id; the gate ignores them but they must stay green.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  UNICODE_SEGMENT,
  assertRestorable,
  captureOrigins,
  createSandbox,
  findRestoreSteps,
  removeTree,
  copyTree
} from '../helpers/sandbox.mjs';

const dirs = [];
afterEach(() => {
  for (const d of dirs.splice(0)) removeTree(d);
});
function scratch() {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.PITBOX68_SCRATCH || os.tmpdir(), 'pitbox68-helper-')));
  dirs.push(d);
  return d;
}
function write(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
}
// The sandbox's Git conditions: no system config, core.autocrlf=true (the Git for Windows default).
function gitEnv(d) {
  const config = path.join(d, 'gitconfig');
  fs.writeFileSync(config, '[user]\n\tname = t\n\temail = t@example.invalid\n[core]\n\tautocrlf = true\n');
  return { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config };
}
const git = (cwd, env, args) => spawnSync('git', args, { cwd, env, encoding: 'utf8' });
// Stand-in for the sandbox CLI: `restore <backup> --origin <path>` copies the backup back (only the helper's mechanics).
const fakeExec = args => {
  const [cmd, backup] = args,
    origin = args[args.indexOf('--origin') + 1];
  if (cmd !== 'restore' || !fs.existsSync(backup)) return { status: 1, text: 'restore failed', json: null };
  copyTree(backup, origin);
  return { status: 0, text: '', json: { ok: true, data: {} } };
};
const step = (origin, backup) => ({ origin, backup, command: `pitbox restore "${backup}" --origin "${origin}"` });

describe('T0-helper assertRestorable', () => {
  it('T0-helper executes the printed pitbox restore for two versions of one name and puts the after-state back', () => {
    const d = scratch(),
      a = path.join(d, 'claude/skills/same'),
      b = path.join(d, 'agents/skills/same');
    write(a, { 'SKILL.md': 'version one\r\n', 'bin/x.bin': Buffer.from([0, 1, 2, 255]) });
    write(b, { 'SKILL.md': 'version two\n' });
    const origins = captureOrigins([a, b]);
    const backups = [path.join(d, 'bk/a'), path.join(d, 'bk/b')];
    copyTree(a, backups[0]);
    copyTree(b, backups[1]);
    removeTree(a);
    fs.writeFileSync(path.join(b, 'SKILL.md'), 'replaced');
    const envelope = { data: { items: [{ restore: [step(a, backups[0])] }], restore: [step(b, backups[1])] } };
    expect(findRestoreSteps(envelope)).toHaveLength(2);
    assertRestorable(origins, envelope, { root: d, exec: fakeExec });
    expect(fs.existsSync(a)).toBe(false);
    expect(fs.readFileSync(path.join(b, 'SKILL.md'), 'utf8')).toBe('replaced');
  });

  it('T0-helper fails on a wrong command form, a missing command, a broken second step and a step outside data', () => {
    const d = scratch(),
      a = path.join(d, 'skill');
    write(a, { 'SKILL.md': 'original\n' });
    const origins = captureOrigins([a]);
    const bk = path.join(d, 'bk');
    copyTree(a, bk);
    removeTree(a);
    const ctx = { root: d, exec: fakeExec };
    expect(() =>
      assertRestorable(origins, { data: { restore: [{ origin: a, backup: bk, command: 'rm -rf / # nonsense' }] } }, ctx)
    ).toThrow(/shell syntax|neither/);
    expect(() => assertRestorable(origins, { data: { restore: [{ origin: a, backup: bk }] } }, ctx)).toThrow(/no command/);
    const broken = { origin: a, commit: 'deadbeef', command: `git -C "${d}" checkout deadbeef -- skill` };
    expect(() => assertRestorable(origins, { data: { restore: [step(a, bk), broken] } }, ctx)).toThrow(/printed command failed/);
    expect(() => assertRestorable(origins, { restore: [step(a, bk)] }, ctx)).toThrow(/no restore step/);
  });

  it('T0-helper fails when identical duplicate files are not both restored, and when bytes differ', () => {
    const d = scratch(),
      a = path.join(d, 'skill');
    write(a, { 'one.md': 'same bytes', 'two.md': 'same bytes' });
    const origins = captureOrigins([a]);
    const lost = path.join(d, 'lost');
    write(lost, { 'one.md': 'same bytes' });
    const other = path.join(d, 'other');
    write(other, { 'one.md': 'same bytes', 'two.md': 'other bytes' });
    removeTree(a);
    expect(() => assertRestorable(origins, { data: { restore: [step(a, lost)] } }, { root: d, exec: fakeExec })).toThrow(
      /missing \[two\.md\]/
    );
    expect(() => assertRestorable(origins, { data: { restore: [step(a, other)] } }, { root: d, exec: fakeExec })).toThrow(/bytes differ/);
  });

  it('T0-helper skips origins the command left unchanged but fails when nothing changed', () => {
    const d = scratch(),
      a = path.join(d, 'kept'),
      b = path.join(d, 'gone');
    write(a, { f: 'x' });
    write(b, { f: 'y' });
    const origins = captureOrigins([a, b]);
    const bk = path.join(d, 'bk');
    copyTree(b, bk);
    expect(() => assertRestorable(origins, { data: { restore: [] } }, { root: d, exec: fakeExec })).toThrow(/changed none/);
    removeTree(b);
    assertRestorable(origins, { data: { restore: [step(b, bk)] } }, { root: d, exec: fakeExec });
  });

  it('T0-helper fails for an untracked folder named with a commit (no Git history to restore from)', () => {
    const d = scratch(),
      env = gitEnv(d);
    expect(git(d, env, ['init', '-q']).status).toBe(0);
    write(d, { 'base.txt': 'b' });
    git(d, env, ['add', 'base.txt']);
    git(d, env, ['commit', '-qm', 'c']);
    const a = path.join(d, 'skills/untracked');
    write(a, { 'SKILL.md': 'never committed' });
    const origins = captureOrigins([a]);
    removeTree(a);
    const cmd = `git -C "${d}" checkout HEAD -- skills/untracked`;
    expect(() => assertRestorable(origins, { data: { restore: [{ origin: a, commit: 'HEAD', command: cmd }] } }, { root: d, env })).toThrow(
      /printed command failed/
    );
  });

  it('T0-helper under core.autocrlf=true: a commit restore changes LF bytes, with .gitattributes "* -text" it keeps every byte', () => {
    for (const attributes of [false, true]) {
      const d = scratch(),
        env = gitEnv(d);
      expect(git(d, env, ['init', '-q']).status).toBe(0);
      if (attributes) write(d, { '.gitattributes': '* -text\n' });
      const a = path.join(d, 'skills/tracked');
      write(a, { 'lf.md': 'one\ntwo\n', 'crlf.md': 'one\r\ntwo\r\n' });
      git(d, env, ['add', '-A']);
      expect(git(d, env, ['commit', '-qm', 'c']).status).toBe(0);
      const sha = git(d, env, ['rev-parse', 'HEAD']).stdout.trim();
      const origins = captureOrigins([a]);
      removeTree(a);
      const envelope = {
        data: { restore: [{ origin: 'skills/tracked', commit: sha, command: `git -C "${d}" checkout ${sha} -- skills/tracked` }] }
      };
      if (attributes) assertRestorable(origins, envelope, { root: d, env });
      else expect(() => assertRestorable(origins, envelope, { root: d, env })).toThrow(/lf\.md: bytes differ/);
    }
  });

  it('T0-helper removes a tree under a path with a space and a non-ASCII character, and its sandbox cleanup really deletes', () => {
    const d = scratch(),
      top = path.join(d, UNICODE_SEGMENT);
    write(top, { 'a/b/f.md': 'x', 'g.md': 'y' });
    fs.symlinkSync(path.join(top, 'a'), path.join(top, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    removeTree(top);
    expect(fs.existsSync(top)).toBe(false);
    expect(fs.readdirSync(d)).toEqual([]);
    const sb = createSandbox({ name: 'helper-unicode', unicode: true, init: false });
    expect(sb.home).toContain(UNICODE_SEGMENT);
    expect(sb.root).toContain(UNICODE_SEGMENT);
    fs.writeFileSync(path.join(sb.home, 'probe.md'), 'z');
    sb.cleanup();
    expect(fs.existsSync(sb.base)).toBe(false);
  });

  it('T0-helper parks the after-state outside the origin parent while the printed command runs', () => {
    const d = scratch(),
      parent = path.join(d, 'workspace', 'skills', 'active', 'meta'),
      a = path.join(parent, 'same-name');
    write(a, { 'SKILL.md': 'before\n' });
    write(parent, { 'neighbour/SKILL.md': 'n\n' });
    const origins = captureOrigins([a]);
    const bk = path.join(d, 'bk');
    copyTree(a, bk);
    fs.writeFileSync(path.join(a, 'SKILL.md'), 'after\n');
    const seen = [];
    const exec = args => {
      seen.push(fs.readdirSync(parent).sort());
      return fakeExec(args);
    };
    assertRestorable(origins, { data: { restore: [step(a, bk)] } }, { root: d, base: d, exec });
    expect(seen).toEqual([['neighbour']]);
    expect(fs.readFileSync(path.join(a, 'SKILL.md'), 'utf8')).toBe('after\n');
    expect(fs.readdirSync(parent).sort()).toEqual(['neighbour', 'same-name']);
  });
});
