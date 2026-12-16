// Plan 0.1.1 job B, "Install integrity": AC-B1 and AC-B2 against the real pinned installer.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { INSTALLER, createSandbox } from '../helpers/sandbox.mjs';
import { isInstalledFile } from '../../scripts/lib/copy-set.mjs';

const boxes = [];
afterEach(() => {
  for (const b of boxes.splice(0)) b.cleanup();
});
const box = opts => {
  const b = createSandbox(opts);
  boxes.push(b);
  return b;
};
const auditEntry = (sb, skill) => sb.run(['harness', 'audit']).data.skills.find(s => s.name === skill);
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe('plan 0.1.1 job B', () => {
  it(
    'AC-B1 after sync, repeated sync, unsync, deactivate, remove and a failed sync every lock entry ' +
      'Pitbox caused resolves to the reviewed bytes, foreign entries stay',
    () => {
      const sb = box({ name: 'b1' });
      const foreign = {
        source: 'example/foreign',
        sourceType: 'github',
        sourceUrl: 'https://github.com/example/foreign',
        skillFolderHash: 'f'.repeat(64),
        installedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      };
      fs.mkdirSync(path.dirname(sb.lockFile()), { recursive: true });
      fs.writeFileSync(sb.lockFile(), JSON.stringify({ version: 3, skills: { 'foreign-skill': foreign }, dismissed: {} }, null, 2));
      const ours = ['lock-a', 'lock-b', 'lock-c'];
      const problems = [];
      const check = step => {
        const lock = sb.readLock();
        if (!isDeepStrictEqual(lock.skills['foreign-skill'], foreign)) problems.push(`${step}: foreign entry changed`);
        for (const name of ours) {
          const entry = lock.skills[name];
          if (!entry) continue;
          // The installer records the source it read; a relative one cannot be resolved by anyone later.
          if (!path.isAbsolute(entry.source)) {
            problems.push(`${step}: ${name} lock source is not absolute (${entry.source})`);
            continue;
          }
          const source = entry.source;
          const snapshot = path.join(sb.root, 'registry', '_install-src', name);
          if (!fs.existsSync(path.join(source, 'SKILL.md'))) {
            problems.push(`${step}: ${name} lock source does not exist (${entry.source})`);
            continue;
          }
          if (path.relative(snapshot, source)) problems.push(`${step}: ${name} lock source is not registry/_install-src/${name}`);
          const reviewed = sb.skillDir(name);
          if (reviewed && !fs.readFileSync(path.join(source, 'SKILL.md')).equals(fs.readFileSync(path.join(reviewed, 'SKILL.md'))))
            problems.push(`${step}: ${name} lock source holds other bytes than the reviewed Skill`);
        }
      };
      sb.addInstalled('lock-a', 'agents');
      // lock-c stays installed to the end, so the installer's repair step below has a live Pitbox entry to check.
      sb.addInstalled('lock-c', 'agents');
      check('sync');
      sb.apply(['sync', 'lock-a', '--target', 'agents']);
      check('repeated sync');
      sb.addInstalled('lock-b', 'agents');
      sb.apply(['deactivate', 'lock-b', '--harness', 'agents']);
      check('unsync');
      sb.apply(['sync', 'lock-b', '--target', 'agents']);
      sb.apply(['deactivate', 'lock-b']);
      check('deactivate');
      sb.apply(['remove', 'lock-a']);
      check('remove');
      const failing = path.join(sb.base, 'failing-installer.mjs');
      fs.writeFileSync(failing, 'console.error("installer failure injected by AC-B1");process.exit(3);\n');
      sb.applyRaw(['sync', 'lock-b', '--target', 'agents'], { env: { PITBOX68_INSTALLER: failing } });
      check('failed sync');
      if (spawnSync('git', ['check-ignore', '-q', 'registry/_install-src/x'], { cwd: sb.root, env: sb.env }).status !== 0)
        problems.push('registry/_install-src is not git-ignored');
      // The repair command the installer prints (`To update: npx skills add <source> -g -y`) is run for Pitbox's own entries
      // through the pinned installer, limited to the shared agents folder.
      const listed = spawnSync(process.execPath, [INSTALLER, 'update', '-g', '-y'], {
        cwd: sb.base,
        env: sb.env,
        encoding: 'utf8',
        timeout: 60000
      });
      // The installer hard-codes ANSI colours (it ignores NO_COLOR); strip them before reading its repair line.
      const plain = `${listed.stdout}${listed.stderr}`.replace(/\u001b\[[0-9;]*m/g, '');
      const printed = [...plain.matchAll(/To update:\s*npx skills add (.+?) -g -y/g)].map(m => m[1].trim());
      const live = ours.filter(n => sb.readLock().skills[n]);
      if (!live.length) problems.push('no Pitbox lock entry is left to repair, the repair step would check nothing');
      for (const name of live) {
        const source = printed.find(p => path.basename(p.replace(/["']/g, '')) === name);
        if (!source) {
          problems.push(`installer prints no repair command for ${name}`);
          continue;
        }
        const args = ['add', source.replace(/^["']|["']$/g, ''), '-g', '-y', '-a', 'codex', '--copy'];
        const repair = spawnSync(process.execPath, [INSTALLER, ...args], { cwd: sb.base, env: sb.env, encoding: 'utf8', timeout: 60000 });
        if (repair.status !== 0) problems.push(`repair of ${name} failed: ${(repair.stdout + repair.stderr).slice(-300)}`);
      }
      check('after installer repair');
      expect(problems).toEqual([]);
    }
  );

  it(
    'AC-B2 a global install holds no skill.yaml and no absolute local path, isInstalledFile decides the ' +
      'copy set, and a 0.1.0 copy with skill.yaml audits in sync',
    () => {
      const sb = box({ name: 'b2' });
      sb.addInstalled('clean-copy', 'claude-code,agents', { files: { 'references/guide.md': 'Guide.\n' } });
      for (const target of ['claude-code', 'agents']) {
        const copy = sb.installed(target, 'clean-copy');
        expect.soft(fs.existsSync(path.join(copy, 'skill.yaml')), `${target} copy holds skill.yaml`).toBe(false);
        expect.soft(fs.existsSync(path.join(copy, 'references', 'guide.md'))).toBe(true);
        for (const file of walk(copy)) {
          const text = fs.readFileSync(file, 'utf8');
          for (const local of [sb.base, sb.base.replaceAll('\\', '/'), sb.home])
            expect.soft(text.includes(local), `${file} holds a local path`).toBe(false);
        }
      }
      // A project install uses the same copy set.
      sb.apply(['project', 'install', 'clean-copy', '--target', 'claude-code'], { cwd: sb.project });
      expect.soft(fs.existsSync(path.join(sb.project, '.claude', 'skills', 'clean-copy', 'skill.yaml'))).toBe(false);
      // A copy installed by 0.1.0 still carries skill.yaml and must audit as in sync.
      fs.copyFileSync(
        path.join(sb.skillDir('clean-copy'), 'skill.yaml'),
        path.join(sb.installed('claude-code', 'clean-copy'), 'skill.yaml')
      );
      expect.soft(auditEntry(sb, 'clean-copy').targets['claude-code'].state).toBe('in_sync');
      // One function decides the copied and hashed file set (plan 0.1.1 section 8); the seam throws until job B writes it.
      try {
        expect.soft(isInstalledFile('SKILL.md')).toBe(true);
        expect.soft(isInstalledFile('references/guide.md')).toBe(true);
        expect.soft(isInstalledFile('skill.yaml')).toBe(false);
      } catch (error) {
        expect.soft(error.message, 'isInstalledFile').toBe('');
      }
    }
  );
});
