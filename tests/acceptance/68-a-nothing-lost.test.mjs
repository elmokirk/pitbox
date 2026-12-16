// Plan 0.1.1 job A, "Nothing gets lost": AC-A1 to AC-A8, written before the fix (plan 0.1.1 rule 7.2).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import {
  assertRestorable,
  assertRestorableFromText,
  bumpWorkspace,
  captureOrigins,
  commandArgv,
  createSandbox,
  findRestoreSteps,
  fingerprint,
  removeTree,
  sameTree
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
const commitCount = sb => {
  const r = sb.git(['rev-list', '--count', 'HEAD']);
  return r.status === 0 ? Number(r.stdout.trim()) : 0;
};
const lastSubject = sb => sb.git(['log', '-1', '--format=%s']).stdout.trim();
function checkHead(sb, label, problems) {
  const checkout = path.join(sb.base, 'validate-head');
  const cloned = sb.git(['clone', '--quiet', '--no-local', sb.root, checkout]);
  try {
    if (cloned.status !== 0) throw new Error(cloned.stderr);
    const result = sb.exec(['validate'], { cwd: checkout, env: { PITBOX_ROOT: checkout } });
    if (result.status !== 0 || !result.json?.ok) throw new Error(JSON.stringify(result.json?.errors) || result.text);
  } catch (error) {
    problems.push(`${label}: HEAD does not validate: ${error.message}`);
  } finally {
    removeTree(checkout);
  }
}
const bareInit = sb => sb.exec(['init', sb.root, '--yes']);
const sourceId = (sb, name) => fs.readFileSync(path.join(sb.skillDir(name), 'skill.yaml'), 'utf8').match(/source_id:\s*(\S+)/)[1];
const other = (sb, name, body) => sb.source(name, { dir: path.join(sb.base, 'other', name), body });
// Makes a locally added Skill exportable (the way out that pack export's own error names).
const exportable = (sb, name) => sb.apply(['provenance', 'set', name, '--layer', 'internal', '--handle', 'sandbox']);
// Lines of a text output that are restore commands, as plan 0.1.1 statement 1 allows them.
// A Skill added from an offline GitHub mirror, then one newer upstream commit (the source of update --all).
function githubUpstreamChange(sb, skill) {
  sb.githubMirror('acme/kit', { [skill]: {} });
  sb.apply(['add', `acme/kit/${skill}`, '--install', 'claude-code']);
  const work = path.join(sb.base, 'mirror-work', 'acme', 'kit');
  fs.appendFileSync(path.join(work, 'skills', skill, 'SKILL.md'), 'Upstream change.\n');
  const git = args => spawnSync('git', args, { cwd: work, env: sb.env, encoding: 'utf8' });
  git(['add', '-A']);
  git(['-c', 'user.name=m', '-c', 'user.email=m@example.invalid', 'commit', '-qm', 'upstream']);
  const branch = git(['branch', '--show-current']).stdout.trim();
  for (const suffix of ['', '.git']) git(['push', '-q', '--force', path.join(sb.mirror, 'acme', 'kit' + suffix), `HEAD:${branch}`]);
}
const printedCommands = text =>
  text
    .split('\n')
    .map(l => l.match(/(pitbox restore .+|git -C .+)$/)?.[1]?.trim())
    .filter(Boolean);

describe('plan 0.1.1 job A', () => {
  it(
    'AC-A1 init commits the new workspace with byte-preserving attributes, falls back to a local ' +
      'identity, and says "no history, backups only" without Git',
    () => {
      const withGit = box({ name: 'a1', init: false });
      expect.soft(bareInit(withGit).status).toBe(0);
      const head = withGit.git(['ls-tree', '-r', '--name-only', 'HEAD']);
      expect.soft(head.status, 'HEAD must exist after init: ' + head.stderr).toBe(0);
      expect.soft(head.stdout).toMatch(/registry\/skills\.yaml/);
      expect.soft(head.stdout.split('\n')).toContain('.gitattributes');
      const attributes = path.join(withGit.root, '.gitattributes');
      expect
        .soft(fs.existsSync(attributes) && fs.readFileSync(attributes, 'utf8').split(/\r?\n/), '.gitattributes with * -text')
        .toContain('* -text');
      expect.soft(withGit.git(['status', '--porcelain']).stdout.trim()).toBe('');

      const noIdentity = box({ name: 'a1-id', init: false, gitIdentity: false });
      const r = bareInit(noIdentity);
      expect.soft(r.status).toBe(0);
      expect.soft(noIdentity.git(['rev-parse', 'HEAD']).status, 'init without a Git identity must still commit').toBe(0);
      expect.soft(JSON.stringify(r.json)).toMatch(/identity/i);

      const noGit = box({ name: 'a1-nogit', init: false, git: false });
      const plain = noGit.exec(['init', noGit.root, '--yes'], { json: false });
      expect.soft(plain.status).toBe(0);
      expect.soft(plain.text).toMatch(/no history, backups only/);
      expect.soft(noGit.exec(['doctor'], { json: false }).text).toMatch(/no history, backups only/);
    }
  );

  it(
    'AC-A2 with auto_commit on, a command that writes workspace bytes makes exactly one commit of exactly those paths, ' +
      'other commands make none; user changes, no-op and commit failure hold',
    async () => {
      const problems = [];
      const first = box({ name: 'a2' });
      const setting = first.exec(['settings', 'show']).json?.data?.settings?.preferences?.history?.auto_commit;
      if (setting !== true) problems.push(`auto_commit default is ${setting}, expected true`);
      // writes: true = the command writes or deletes versionable workspace paths (spec A2 first list), false = second list.
      const rows = [
        ['add', true, sb => ['add', sb.source('c1'), '--install', 'claude-code']],
        ['ingest-from', true, sb => ['ingest-from', sb.source('c2')]],
        ['adopt', true, sb => (sb.source('c3', { dir: sb.installed('claude-code', 'c3') }), ['adopt', 'c3', '--activate'])],
        ['activate', true, sb => (sb.apply(['ingest-from', sb.source('c4')]), ['activate', 'c4'])],
        ['deactivate', true, sb => (sb.addInstalled('c5'), ['deactivate', 'c5'])],
        ['update', true, sb => (sb.addInstalled('c7'), ['update', 'c7', '--from', other(sb, 'c7', 'Newer.\n'), '--force'])],
        // A batch apply prints its own summary lines in text mode; its preview is --check.
        ['update --all', true, sb => (githubUpstreamChange(sb, 'c19'), ['update', '--all'])],
        ['edit', true, sb => (sb.addInstalled('c8'), ['edit', 'c8', '--description', 'Edited for the A2 table of commands.'])],
        ['remove', true, sb => (sb.addInstalled('c9'), ['remove', 'c9'])],
        [
          'provenance set',
          true,
          sb => (sb.addInstalled('c14'), ['provenance', 'set', 'c14', '--layer', 'internal', '--handle', 'sandbox'])
        ],
        [
          'requests approve',
          true,
          sb => {
            sb.addInstalled('c15');
            const q = sb.tool('lifecycle_request', { skill: 'c15', action: 'remove', agent: 'a2-remove' });
            return ['requests', 'approve', q.request_id];
          }
        ],
        [
          'activate --source',
          true,
          sb => (sb.apply(['ingest-from', sb.source('c16')]), ['activate', '--source', sourceId(sb, 'c16')])
        ],
        [
          'adopt --all',
          true,
          sb => (sb.source('c17', { dir: sb.installed('claude-code', 'c17') }), ['adopt', '--all'])
        ],
        [
          'restore',
          true,
          sb => {
            sb.addInstalled('c18');
            const dir = sb.skillDir('c18');
            const step = findRestoreSteps(sb.apply(['remove', 'c18'])).find(
              s => s.backup && path.resolve(sb.root, s.origin) === dir
            );
            return commandArgv(step.command).slice(1);
          }
        ],
        ['unsync', false, sb => (sb.addInstalled('c6', 'claude-code,agents'), ['deactivate', 'c6', '--harness', 'agents'])],
        [
          'sync',
          false,
          sb => (sb.apply(['add', sb.source('c10')]), sb.apply(['activate', 'c10']), ['sync', 'c10', '--target', 'claude-code'])
        ],
        ['project install', false, sb => (sb.addInstalled('c11'), ['project', 'install', 'c11', '--target', 'claude-code'])],
        [
          'project remove',
          false,
          sb => {
            sb.addInstalled('c12');
            sb.apply(['project', 'install', 'c12', '--target', 'claude-code'], { cwd: sb.project });
            return ['project', 'remove', 'c12'];
          }
        ],
        [
          'requests approve (sync)',
          false,
          sb => {
            sb.apply(['add', sb.source('c13')]);
            sb.apply(['activate', 'c13']);
            const q = sb.tool('lifecycle_request', { skill: 'c13', action: 'sync', targets: ['claude-code'], agent: 'a2-sync' });
            return ['requests', 'approve', q.request_id];
          }
        ]
      ];
      // Every row runs once with --json and once in text mode, where the apply prints lines instead of an envelope.
      const runs = [false, true].flatMap(text => rows.map(row => [text, ...row]));
      for (const [text, row, writes, setup] of runs) {
        const command = text ? `${row} (text)` : row;
        const sb = box({ name: 'a2-row' });
        try {
          const args = setup(sb);
          const cwd = row.startsWith('project') ? sb.project : undefined;
          // Baseline: everything the setup wrote is committed by the test, so the row measures only its own command.
          sb.git(['add', '-A']);
          sb.git(['commit', '-qm', 'baseline', '--allow-empty']);
          const head = sb.git(['rev-parse', 'HEAD']).stdout.trim();
          const preview = row === 'update --all' ? [...args, '--check'] : args;
          const ref = sb.exec(preview, { cwd }).json?.data?.plan_ref;
          const out = sb.exec([...args, '--yes', ...(ref ? ['--expect', ref] : [])], { cwd, json: !text });
          if (out.status !== 0) {
            problems.push(`${command} [setup]: apply failed ${JSON.stringify(out.json?.errors).slice(0, 160)}`);
            continue;
          }
          const commits = Number(sb.git(['rev-list', '--count', `${head}..HEAD`]).stdout.trim());
          const committed = sb.git(['diff', '--name-only', head, 'HEAD']).stdout.trim().split('\n').filter(Boolean);
          const uncommitted = sb.git(['status', '--porcelain']).stdout.trim().split('\n').filter(Boolean);
          const changed = committed.length + uncommitted.length;
          if (writes && !changed) problems.push(`${command}: the command changed no versionable workspace path`);
          // Every changed path of a listed command is one it recorded: a write site that does not record shows up here.
          const leftOut = text
            ? out.text.split('\n').filter(l => l.includes('Left out of the history commit'))
            : (out.json?.warnings || []).filter(w => w.type === 'history-left-out').map(w => w.message);
          if (leftOut.length) problems.push(`${command}: history-left-out ${leftOut.join(' ')}`);
          if (!writes && commits) problems.push(`${command}: ${commits} commits, expected none`);
          if (!writes && uncommitted.length) problems.push(`${command}: changed versionable paths ${uncommitted.join(', ')}`);
          if (writes && commits !== 1) problems.push(`${command}: ${commits} new commits, expected 1`);
          if (commits) checkHead(sb, command, problems);
          if (writes && uncommitted.length) problems.push(`${command}: paths left uncommitted: ${uncommitted.join(', ')}`);
          // For an approved request either reading of "<command>" is accepted: the approved action or requests approve.
          const label = row === 'requests approve' ? '(remove|requests approve)' : row.replace(/ --.*$/, '');
          if (writes && commits === 1 && !new RegExp(`^pitbox ${label} (\\S+ \\S+|\\d+ skills)$`).test(lastSubject(sb)))
            problems.push(`${command}: commit subject "${lastSubject(sb)}"`);
        } catch (error) {
          problems.push(`${command} [setup]: ${String(error.message).slice(0, 160)}`);
        } finally {
          sb.cleanup();
        }
      }
      // User changes stay as they are, a no-op apply makes no commit, ignored files never enter a commit.
      const sb = first;
      sb.git(['add', '-A']);
      sb.git(['commit', '-qm', 'baseline', '--allow-empty']);
      fs.writeFileSync(path.join(sb.root, 'user-notes.md'), 'tracked by the user\n');
      sb.git(['add', 'user-notes.md']);
      sb.git(['commit', '-qm', 'user commit']);
      fs.appendFileSync(path.join(sb.root, 'user-notes.md'), 'unstaged edit\n');
      fs.writeFileSync(path.join(sb.root, 'staged.md'), 'staged by the user\n');
      sb.git(['add', 'staged.md']);
      const userHead = sb.git(['rev-parse', 'HEAD']).stdout.trim();
      sb.addInstalled('commit-skill', 'claude-code');
      const files = sb.git(['diff', '--name-only', userHead, 'HEAD']).stdout.trim().split('\n').filter(Boolean);
      if (!files.some(f => /\/commit-skill\/SKILL\.md$/.test(f))) problems.push('add: no commit holds the Skill');
      if (files.includes('user-notes.md') || files.includes('staged.md')) problems.push('add: the commit holds user files');
      if (files.some(f => sb.git(['check-ignore', '-q', '--no-index', f]).status === 0))
        problems.push('add: the commit holds ignored files');
      if (sb.git(['diff', '--cached', '--name-only']).stdout.trim() !== 'staged.md') problems.push('user staging changed');
      const unstaged = sb.git(['diff', '--name-only']).stdout.trim().split('\n');
      if (!unstaged.includes('user-notes.md') || !fs.readFileSync(path.join(sb.root, 'user-notes.md'), 'utf8').includes('unstaged edit'))
        problems.push('user unstaged change touched');
      const before = commitCount(sb);
      sb.applyRaw(['sync', 'commit-skill', '--target', 'claude-code']);
      if (commitCount(sb) !== before) problems.push('a no-op apply made a commit');
      // A user edit saved while a listed command runs (held inside its write lock by the A7 test barrier) stays out of
      // the commit, stays unstaged, and the output names the file as left out.
      {
        const user = box({ name: 'a2-user' });
        user.addInstalled('run-skill');
        user.addInstalled('user-skill');
        user.git(['add', '-A']);
        user.git(['commit', '-qm', 'baseline', '--allow-empty']);
        const head = user.git(['rev-parse', 'HEAD']).stdout.trim();
        const args = ['edit', 'run-skill', '--description', 'Edited while the user saves another Skill.'];
        const ref = user.run(args).data.plan_ref;
        const hold = path.join(user.base, 'a2-hold');
        fs.writeFileSync(hold, '');
        const running = user.start([...args, '--yes', '--expect', ref], { extra: { PITBOX_DEBUG: '1', PITBOX_TEST_HOLD: hold } });
        for (const end = Date.now() + 20000; !fs.existsSync(hold + '.held') && Date.now() < end; ) await sleep(100);
        const userFile = path.join(user.skillDir('user-skill'), 'SKILL.md');
        const userRel = path.relative(user.root, userFile).split(path.sep).join('/');
        if (!fs.existsSync(hold + '.held')) problems.push('user change: the run did not hold');
        fs.appendFileSync(userFile, 'Saved by the user during the run.\n');
        removeTree(hold);
        const done = await running;
        const committed = user.git(['diff', '--name-only', head, 'HEAD']).stdout.trim().split('\n').filter(Boolean);
        if (done.status !== 0) problems.push(`user change: the run failed ${JSON.stringify(done.json?.errors).slice(0, 160)}`);
        if (!committed.some(f => f.endsWith('/run-skill/SKILL.md'))) problems.push('user change: the run committed not its own edit');
        if (committed.includes(userRel)) problems.push('user change: the commit holds the user\'s file');
        if (!user.git(['diff', '--name-only']).stdout.split('\n').includes(userRel)) problems.push('user change: no longer unstaged');
        const note = (done.json?.warnings || []).find(w => w.type === 'history-left-out');
        if (!note?.message.includes(userRel)) problems.push(`user change: no history-left-out note names ${userRel}`);
        if (committed.includes('registry/skills.yaml')) problems.push('user change: committed the working registry');
        if (!note?.message.includes('registry/skills.yaml')) problems.push('user change: the note omits the registry');
        checkHead(user, 'user change', problems);
      }
      for (const fail of [true, false]) {
        const user = box({ name: 'a2-remove' });
        user.addInstalled('run-skill');
        user.addInstalled('user-skill');
        const head = user.git(['rev-parse', 'HEAD']).stdout.trim();
        const args = ['remove', 'run-skill', '--keep-installed'];
        const ref = user.run(args).data.plan_ref;
        const userFile = path.join(user.skillDir('user-skill'), 'SKILL.md');
        fs.appendFileSync(userFile, 'Saved by the user before the run.\n');
        user.git(['add', path.relative(user.root, userFile)]);
        const env = fail ? { PITBOX_DEBUG: '1', PITBOX_REMOVE_FAIL: 'run-skill' } : {};
        const done = user.exec([...args, '--yes', '--expect', ref], { env });
        const commits = Number(user.git(['rev-list', '--count', `${head}..HEAD`]).stdout.trim());
        const label = fail ? 'failed remove' : 'remove with staged user edit';
        if (done.status !== Number(fail) || commits !== Number(!fail)) problems.push(`${label}: exit ${done.status}, ${commits} commits`);
        const note = done.json?.warnings?.find(w => w.type === 'history-left-out');
        if (!note?.message.includes('registry/skills.yaml')) problems.push(`${label}: the note omits the registry`);
        checkHead(user, label, problems);
      }
      // A commit failure is a warning; the applied change stays.
      sb.addInstalled('lock-skill');
      fs.writeFileSync(path.join(sb.root, '.git', 'index.lock'), '');
      const failed = sb.applyRaw(['deactivate', 'lock-skill']);
      removeTree(path.join(sb.root, '.git', 'index.lock'));
      if (failed.status !== 0 || fs.existsSync(sb.installed('claude-code', 'lock-skill')))
        problems.push('commit failure undid or blocked the change');
      if (!/commit/i.test(JSON.stringify(failed.json?.warnings || []))) problems.push('commit failure gave no warning');
      // A workspace inside a larger repository is never committed to; doctor says why.
      const outer = box({ name: 'a2-outer', init: false });
      outer.git(['init', '-q'], outer.base);
      bareInit(outer);
      outer.addInstalled('inner-skill', 'claude-code');
      if (outer.git(['rev-list', '--all', '--count'], outer.base).stdout.trim() !== '0')
        problems.push('committed into the larger repository');
      if (!/inside a larger (Git )?repository/i.test(JSON.stringify(outer.exec(['doctor']).json))) problems.push('doctor does not say why');
      expect(problems).toEqual([]);
    },
    600000
  );

  it(
    'AC-A3 remove saves the folder and every agent copy, prints working restore commands, states Git ' +
      "only for committed bytes, keeps this run's backups",
    () => {
      const problems = [];
      const attempt = (label, fn) => {
        try {
          fn();
        } catch (error) {
          problems.push(`${label}: ${String(error.message).split('\n')[0].slice(0, 240)}`);
        }
      };
      const sb = box({ name: 'a3' });
      sb.addInstalled('gone-skill', 'claude-code,agents');
      const dirs = [sb.skillDir('gone-skill'), sb.installed('claude-code', 'gone-skill'), sb.installed('agents', 'gone-skill')];
      const preview = sb.run(['remove', 'gone-skill']);
      const planned = JSON.stringify(preview.plan).replaceAll('\\\\', '/');
      for (const copy of dirs.slice(1)) {
        const abs = copy.split(path.sep).join('/'),
          tilde = '~/' + path.relative(sb.home, copy).split(path.sep).join('/');
        if (!planned.includes(abs) && !planned.includes(tilde)) problems.push(`plan does not list ${copy}`);
      }
      const origins = captureOrigins(dirs);
      const applied = sb.run(['remove', 'gone-skill', '--yes', '--expect', preview.data.plan_ref]);
      for (const dir of dirs) if (fs.existsSync(dir)) problems.push(`not deleted: ${dir}`);
      attempt('json restore', () => assertRestorable(origins, applied, sb));

      // The text form prints the same commands as the JSON form: two sandboxes with the same setup, normalized.
      const twins = [box({ name: 'a3-json' }), box({ name: 'a3-text' })];
      for (const twin of twins) twin.addInstalled('text-skill', 'claude-code');
      const textOrigins = captureOrigins([twins[1].skillDir('text-skill'), twins[1].installed('claude-code', 'text-skill')]);
      const viaJson = twins[0].apply(['remove', 'text-skill']);
      const textPreview = twins[1].run(['remove', 'text-skill']);
      const text = twins[1].exec(['remove', 'text-skill', '--yes', '--expect', textPreview.data.plan_ref], { json: false });
      if (!/registry[\\/]_backups[\\/]/.test(text.text)) problems.push('text output names no backup under registry/_backups');
      const norm = (twin, command) =>
        command
          .replaceAll(twin.base, '<base>')
          .replaceAll(twin.base.split(path.sep).join('/'), '<base>')
          .replace(/\d{14}/g, '<ts>')
          .replace(/-[0-9a-f]{6}\b/g, '-<hex>');
      const jsonCommands = findRestoreSteps(viaJson)
        .map(s => norm(twins[0], s.command))
        .sort();
      const textCommands = printedCommands(text.text)
        .map(c => norm(twins[1], c))
        .sort();
      if (JSON.stringify(jsonCommands) !== JSON.stringify(textCommands))
        problems.push(`text commands ${JSON.stringify(textCommands)} differ from JSON ${JSON.stringify(jsonCommands)}`);
      attempt('text restore', () => assertRestorableFromText(textOrigins, printedCommands(text.text), twins[1]));

      // Git is named only when HEAD holds the folder byte for byte: an uncommitted change gets no commit step.
      // No agent copy, so the remove is not refused for an unmanaged copy.
      sb.apply(['add', sb.source('dirty-skill')]);
      sb.apply(['activate', 'dirty-skill']);
      sb.git(['add', '-A']);
      sb.git(['commit', '-qm', 'owner commit', '--allow-empty']);
      bumpWorkspace(sb, 'dirty-skill', 'Uncommitted change.\n');
      const dirtyDir = sb.skillDir('dirty-skill');
      const dirty = sb.applyRaw(['remove', 'dirty-skill']);
      if (dirty.status !== 0) problems.push(`dirty remove [setup]: ${JSON.stringify(dirty.json?.errors).slice(0, 200)}`);
      const dirtySteps = findRestoreSteps(dirty.json).filter(s => path.resolve(sb.root, s.origin) === dirtyDir);
      if (!dirtySteps.length) problems.push('uncommitted folder: no restore step');
      if (dirtySteps.some(s => s.commit || /^git /.test(s.command || ''))) problems.push('uncommitted folder: a Git step was printed');

      // A backup made in this run is never pruned by this run, even with the backup limit already reached.
      sb.addInstalled('prune-skill', 'claude-code');
      for (const n of [1, 2, 3]) sb.apply(['update', 'prune-skill', '--from', other(sb, 'prune-skill', `Version ${n}.\n`), '--force']);
      const pruned = sb.apply(['remove', 'prune-skill']);
      const backups = findRestoreSteps(pruned)
        .filter(s => s.backup)
        .map(s => path.resolve(sb.root, s.backup));
      if (!backups.length) problems.push('prune: no backup printed');
      for (const b of backups) if (!fs.existsSync(b)) problems.push(`prune: ${b} pruned in the same run`);

      sb.addInstalled('kept-skill', 'claude-code');
      const kept = sb.installed('claude-code', 'kept-skill');
      const keep = sb.applyRaw(['remove', 'kept-skill', '--keep-installed']);
      if (keep.status !== 0) problems.push(`--keep-installed: ${JSON.stringify(keep.json?.errors).slice(0, 160)}`);
      if (sb.skillDir('kept-skill') !== null) problems.push('--keep-installed: workspace Skill still there');
      if (!fs.existsSync(path.join(kept, 'SKILL.md'))) problems.push('--keep-installed: the agent copy was removed');
      expect(problems).toEqual([]);
    }
  );

  it('AC-A4 every command that deletes or replaces Skill bytes leaves the replaced bytes restorable (table)', { timeout: 600000 }, () => {
    const failures = [];
    const proj = (sb, name) => [path.join(sb.project, '.claude', 'skills', name), path.join(sb.project, '.agents', 'skills', name)];
    const rows = [
      [
        'remove',
        sb => {
          sb.addInstalled('r1');
          return { args: ['remove', 'r1'], paths: [sb.skillDir('r1'), sb.installed('claude-code', 'r1')] };
        }
      ],
      [
        'remove --source',
        sb => {
          sb.addInstalled('r2');
          return { args: ['remove', '--source', sourceId(sb, 'r2')], paths: [sb.skillDir('r2'), sb.installed('claude-code', 'r2')] };
        }
      ],
      [
        'deactivate',
        sb => {
          sb.addInstalled('r3');
          return { args: ['deactivate', 'r3'], paths: [sb.installed('claude-code', 'r3')] };
        }
      ],
      [
        'unsync',
        sb => {
          sb.addInstalled('r4', 'claude-code,agents');
          return { args: ['deactivate', 'r4', '--harness', 'agents'], paths: [sb.installed('agents', 'r4')] };
        }
      ],
      [
        'update',
        sb => {
          const src = sb.source('r5');
          sb.apply(['add', src, '--install', 'claude-code']);
          fs.appendFileSync(path.join(src, 'SKILL.md'), 'Upstream change.\n');
          return { args: ['update', 'r5', '--force'], paths: [sb.skillDir('r5'), sb.installed('claude-code', 'r5')] };
        }
      ],
      [
        'update --from',
        sb => {
          sb.addInstalled('r6');
          return {
            args: ['update', 'r6', '--from', other(sb, 'r6', 'Other version.\n'), '--force'],
            paths: [sb.skillDir('r6'), sb.installed('claude-code', 'r6')]
          };
        }
      ],
      [
        'update --restore-snapshot',
        sb => {
          sb.addInstalled('r7');
          sb.apply(['update', 'r7', '--from', other(sb, 'r7', 'Newer.\n'), '--force']);
          return { args: ['update', 'r7', '--restore-snapshot', '--force'], paths: [sb.skillDir('r7')] };
        }
      ],
      [
        'edit',
        sb => {
          sb.addInstalled('r8');
          const f = path.join(sb.base, 'new-body.md');
          fs.writeFileSync(f, '---\nname: r8\ndescription: Edited body for the A4 table.\n---\n# r8\nEdited.\n');
          return {
            args: ['edit', 'r8', '--file', 'SKILL.md', '--content-file', f],
            paths: [sb.skillDir('r8'), sb.installed('claude-code', 'r8')]
          };
        }
      ],
      [
        'sync over an existing copy',
        sb => {
          sb.addInstalled('r9');
          bumpWorkspace(sb, 'r9', 'Workspace-only change.\n');
          return { args: ['sync', 'r9', '--target', 'claude-code'], paths: [sb.installed('claude-code', 'r9')] };
        }
      ],
      [
        'sync --replace-divergent',
        sb => {
          sb.addInstalled('r10');
          fs.appendFileSync(path.join(sb.installed('claude-code', 'r10'), 'SKILL.md'), 'Agent-side edit.\n');
          return { args: ['sync', 'r10', '--target', 'claude-code', '--replace-divergent'], paths: [sb.installed('claude-code', 'r10')] };
        }
      ],
      [
        'project install over an existing copy',
        sb => {
          sb.addInstalled('r11');
          const copy = sb.source('r11', { dir: path.join(sb.project, '.claude', 'skills', 'r11'), body: 'Project-local version.\n' });
          return { args: ['project', 'install', 'r11', '--target', 'claude-code', '--replace'], paths: [copy], cwd: sb.project };
        }
      ],
      [
        'project remove',
        sb => {
          sb.addInstalled('r12');
          sb.apply(['project', 'install', 'r12', '--target', 'claude-code'], { cwd: sb.project });
          return { args: ['project', 'remove', 'r12'], paths: proj(sb, 'r12'), cwd: sb.project };
        }
      ],
      [
        'project remove --force',
        sb => {
          sb.addInstalled('r13');
          sb.apply(['project', 'install', 'r13', '--target', 'claude-code'], { cwd: sb.project });
          sb.apply(['remove', 'r13']);
          return { args: ['project', 'remove', 'r13', '--force'], paths: proj(sb, 'r13'), cwd: sb.project };
        }
      ],
      [
        'provenance set',
        sb => {
          sb.addInstalled('r14');
          return { args: ['provenance', 'set', '--labels-map', JSON.stringify({ r14: ['a4'] })], paths: [sb.skillDir('r14')] };
        }
      ],
      [
        'pack export --replace',
        sb => {
          sb.addInstalled('r15');
          exportable(sb, 'r15');
          sb.apply(['pack', 'create', 'a4-pack', '--skills', 'r15']);
          const out = path.join(sb.base, 'pack-out');
          const args = ['pack', 'export', 'a4-pack', '--repo', 'example/a4-pack', '--out', out];
          sb.apply(args);
          fs.appendFileSync(path.join(out, 'README.md'), 'Owner edit in the previous export.\n');
          return { args: [...args, '--replace'], paths: [out] };
        }
      ],
      [
        'requests approve (proposal)',
        sb => {
          sb.addInstalled('r16');
          const content = fs.readFileSync(path.join(sb.skillDir('r16'), 'SKILL.md'), 'utf8') + 'Proposed change.\n';
          const q = sb.tool('propose_skill', {
            name: 'r16',
            agent: 'a4-agent',
            description: 'Proposal',
            files: [{ path: 'SKILL.md', content }]
          });
          return { args: ['requests', 'approve', q.request_id], paths: [sb.skillDir('r16')] };
        }
      ],
      [
        'requests approve (remove)',
        sb => {
          sb.addInstalled('r18');
          const q = sb.tool('lifecycle_request', { skill: 'r18', action: 'remove', agent: 'a4-agent-2' });
          return { args: ['requests', 'approve', q.request_id], paths: [sb.skillDir('r18'), sb.installed('claude-code', 'r18')] };
        }
      ],
      [
        'restore --replace',
        sb => {
          sb.addInstalled('r19');
          const workspaceDir = sb.skillDir('r19');
          const removed = sb.apply(['remove', 'r19']);
          // The workspace folder's step, by origin path (the agent copy has its own step).
          const step = findRestoreSteps(removed).find(s => s.backup && path.resolve(sb.root, s.origin) === workspaceDir);
          if (!step) throw new Error('remove printed no backup for restore --replace');
          sb.addInstalled('r19', 'claude-code', { body: 'A newer Skill with the same name.\n' });
          return { args: [...commandArgv(step.command).slice(1), '--replace'], paths: [sb.skillDir('r19')] };
        }
      ],
      [
        "second workspace removes the first one's copies (AST-03)",
        sb => {
          sb.addInstalled('r20', 'claude-code');
          const second = path.join(sb.base, 'workspace-b');
          const init = sb.exec(['init', second, '--yes'], { json: false });
          if (!/re-point/i.test(init.text))
            failures.push('AST-03 [init]: init on a machine with a default workspace must say it re-points the default');
          const env = { PITBOX_ROOT: second };
          sb.apply(['adopt', 'r20', '--activate'], { env });
          return {
            args: ['remove', 'r20'],
            paths: [sb.installed('claude-code', 'r20')],
            env,
            ctx: { root: second, env: sb.env, exec: (args, o = {}) => sb.exec(args, { ...o, env }) }
          };
        }
      ]
    ];
    for (const [label, setup] of rows) {
      const sb = box({ name: 'a4' });
      let step = 'setup';
      try {
        const row = setup(sb);
        const origins = captureOrigins(row.paths.filter(Boolean));
        step = 'apply';
        const out = sb.applyRaw(row.args, { cwd: row.cwd, env: row.env });
        if (out.status !== 0 || !out.json?.ok)
          throw new Error(`apply failed: ${JSON.stringify(out.json?.errors || out.text.slice(0, 300))}`);
        step = 'restore';
        assertRestorable(origins, out.json, row.ctx || sb);
        step = 'restore in place';
        assertRestorable(origins, out.json, row.ctx || sb, { inPlace: true });
      } catch (error) {
        failures.push(`${label} [${step}]: ${String(error.message).split('\n')[0].slice(0, 300)}`);
      } finally {
        sb.cleanup();
      }
    }
    // If the backup fails, nothing destructive happens: a file where the backup folder belongs blocks the remove.
    const sb = box({ name: 'a4-fail' });
    sb.addInstalled('kept');
    const watched = [sb.skillDir('kept'), sb.installed('claude-code', 'kept')];
    const before = fingerprint(watched);
    removeTree(path.join(sb.root, 'registry', '_backups'));
    fs.writeFileSync(path.join(sb.root, 'registry', '_backups'), 'not a folder');
    const blocked = sb.applyRaw(['remove', 'kept']);
    if (blocked.status === 0 || fingerprint(watched) !== before) failures.push('backup failure: remove still deleted bytes');
    // Guard row: an approved install-source request only writes new folders; on a conflict it refuses and keeps every byte.
    const guard = box({ name: 'a4-guard' });
    guard.githubMirror('example/a4-source', { r17: { body: 'Reviewed source version.\n' } });
    const foreign = guard.source('r17', { dir: guard.installed('claude-code', 'r17'), body: 'Foreign copy placed by hand.\n' });
    const foreignBefore = fingerprint([foreign]);
    const q = guard.tool('lifecycle_request', {
      source: 'example/a4-source',
      action: 'install-source',
      targets: ['claude-code'],
      agent: 'a4'
    });
    if (!q.request_id) failures.push(`install-source guard [setup]: ${JSON.stringify(q).slice(0, 200)}`);
    else {
      const approved = guard.applyRaw(['requests', 'approve', q.request_id]);
      const stored = JSON.parse(fs.readFileSync(path.join(guard.root, 'registry', '_requests', `${q.request_id}.json`), 'utf8'));
      if (approved.status === 0) failures.push('install-source guard: approve over a foreign copy did not refuse');
      if (fingerprint([foreign]) !== foreignBefore) failures.push('install-source guard: the foreign copy changed');
      if (stored.result === 'applied') failures.push('install-source guard: the request reads applied');
    }
    expect(failures).toEqual([]);
  });

  it('AC-A5 init --yes without an argument creates the workspace at PITBOX_ROOT and the next command succeeds', () => {
    const sb = box({ name: 'a5', init: false });
    const r = sb.exec(['init', '--yes']);
    expect.soft(r.status).toBe(0);
    expect
      .soft(
        fs.existsSync(path.join(sb.root, 'registry', 'skills.yaml')),
        `workspace expected at ${sb.root}, init reported ${r.json?.data?.path}`
      )
      .toBe(true);
    expect.soft(sb.exec(['status']).status).toBe(0);
  });

  it(
    'AC-A6 project remove --force deletes an orphaned copy after a backup, skips it without --force, and ' +
      'project status reports state and workspace_state',
    () => {
      const sb = box({ name: 'a6' });
      sb.addInstalled('orphan');
      sb.apply(['project', 'install', 'orphan', '--target', 'claude-code'], { cwd: sb.project });
      const removed = sb.applyRaw(['remove', 'orphan']);
      expect.soft(removed.status).toBe(0);
      expect.soft(JSON.stringify(removed.json)).toMatch(/project copies may remain/i);
      const items = sb.run(['project', 'status'], { cwd: sb.project }).data.items.filter(i => (i.name || i.skill) === 'orphan');
      expect.soft(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect.soft(item.workspace_state).toBe('removed');
        expect.soft(typeof item.state).toBe('string');
        expect.soft(item).not.toHaveProperty('workspace_lifecycle');
      }
      const copies = [path.join(sb.project, '.claude', 'skills', 'orphan'), path.join(sb.project, '.agents', 'skills', 'orphan')].filter(
        p => fs.existsSync(p)
      );
      expect.soft(copies.length).toBeGreaterThan(0);
      const skipped = sb.applyRaw(['project', 'remove', 'orphan'], { cwd: sb.project });
      expect.soft(copies.every(p => fs.existsSync(p))).toBe(true);
      expect.soft(JSON.stringify(skipped.json)).toMatch(/--force/);
      const origins = captureOrigins(copies);
      const forced = sb.applyRaw(['project', 'remove', 'orphan', '--force'], { cwd: sb.project });
      expect.soft(forced.status).toBe(0);
      expect.soft(copies.some(p => fs.existsSync(p))).toBe(false);
      try {
        assertRestorable(origins, forced.json, sb);
      } catch (error) {
        expect.soft(error.message, 'orphaned copy restorable').toBe('');
      }
    }
  );

  it('AC-A7 with one writer held, four more writers all return workspace-busy quickly and a retry after release succeeds', async () => {
    const problems = [];
    const sb = box({ name: 'a7' });
    // Five Skills, one plan each: only the write lock can refuse the four later writers (never plan-stale).
    const names = [0, 1, 2, 3, 4].map(i => `busy-skill-${i}`);
    for (const name of names) sb.addInstalled(name);
    const describe = i => `Concurrent description ${i} for the A7 barrier test.`;
    const plans = names.map((name, i) => sb.run(['edit', name, '--description', describe(i)]).data.plan_ref);
    const apply = (i, extra) => sb.start(['edit', names[i], '--description', describe(i), '--yes', '--expect', plans[i]], { extra });
    // Test barrier of plan 0.1.1 A7: PITBOX_DEBUG=1 plus PITBOX_TEST_HOLD=<file>; the writer creates <file>.held and waits.
    const hold = path.join(sb.base, 'a7-hold');
    fs.writeFileSync(hold, '');
    const held = apply(0, { PITBOX_DEBUG: '1', PITBOX_TEST_HOLD: hold });
    const until = async (check, ms) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (check()) return true;
      return check();
    };
    if (!(await until(() => fs.existsSync(hold + '.held'), 20000))) problems.push('the writer did not hold (no <file>.held)');
    const others = await Promise.all([1, 2, 3, 4].map(i => apply(i)));
    const codes = others.map(r => r.json?.errors?.[0]?.code ?? (r.status === 0 ? 'applied' : 'none'));
    if (codes.some(code => code !== 'workspace-busy')) problems.push(`the four writers returned ${codes.join(', ')}`);
    if (Math.max(...others.map(r => r.ms)) >= 15000) problems.push('a busy writer took 15 seconds or more');
    removeTree(hold);
    const first = await held;
    if (first.status !== 0) problems.push(`the held writer failed after release: ${JSON.stringify(first.json?.errors)}`);
    removeTree(hold + '.held');
    const retry = sb.run(['edit', names[1], '--description', 'After release the retry succeeds.']);
    const retried = sb.exec([
      'edit',
      names[1],
      '--description',
      'After release the retry succeeds.',
      '--yes',
      '--expect',
      retry.data.plan_ref
    ]);
    if (retried.status !== 0) problems.push('the retry after release failed');
    expect(problems).toEqual([]);
  });

  it(
    'AC-A8 pitbox restore puts a printed backup back, refuses other content without --replace, saves it ' +
      'with --replace, and refuses a damaged backup',
    () => {
      const problems = [];
      const sb = box({ name: 'a8' });
      sb.addInstalled('back-again', 'claude-code');
      const dir = sb.skillDir('back-again');
      const origins = captureOrigins([dir]);
      const removed = sb.apply(['remove', 'back-again']);
      const step = findRestoreSteps(removed).find(s => s.backup && path.resolve(sb.root, s.origin) === dir);
      if (!step) problems.push('remove prints no backup step for the workspace folder');
      // The printed command, as the owner would run it (no rebuilding from the backup field).
      const printed = step ? commandArgv(step.command).slice(1) : ['restore', path.join(sb.root, 'registry', '_backups', 'missing')];
      if (step && printed[0] !== 'restore') problems.push(`the printed command is not pitbox restore: ${step.command}`);
      const restored = sb.applyRaw(printed);
      if (restored.status !== 0) problems.push(`restore failed: ${JSON.stringify(restored.json?.errors).slice(0, 200)}`);
      else if (!sameTree(dir, origins)) problems.push('restored bytes differ');
      // Other content at the origin: refused, naming --replace; --replace saves the current content first.
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: back-again\ndescription: Arrived after the backup.\n---\nNew.\n');
      const current = captureOrigins([dir]);
      const refused = sb.applyRaw(printed);
      if (refused.status === 0) problems.push('restore over other content was not refused');
      if (!/--replace/.test(JSON.stringify(refused.json?.errors || []))) problems.push('the refusal does not name --replace');
      if (!sameTree(dir, current)) problems.push('the refused restore changed the origin');
      const replaced = sb.applyRaw([...printed, '--replace']);
      if (replaced.status !== 0) problems.push(`restore --replace failed: ${JSON.stringify(replaced.json?.errors).slice(0, 200)}`);
      else {
        if (!sameTree(dir, origins)) problems.push('restore --replace did not bring the backup back');
        try {
          assertRestorable(current, replaced.json, sb);
        } catch (error) {
          problems.push(`--replace did not save the current content: ${error.message.slice(0, 200)}`);
        }
      }
      // A backup that fails its integrity check is refused and writes nothing.
      if (step) {
        const damaged = path.resolve(sb.root, step.backup);
        if (fs.existsSync(path.join(damaged, 'SKILL.md'))) fs.appendFileSync(path.join(damaged, 'SKILL.md'), 'tampered\n');
        else problems.push('the printed backup folder does not exist');
      }
      removeTree(dir);
      const bad = sb.applyRaw(printed);
      if (bad.status === 0) problems.push('a damaged backup was restored');
      if (fs.existsSync(dir)) problems.push('a refused restore wrote the origin');
      expect(problems).toEqual([]);
    }
  );
});
