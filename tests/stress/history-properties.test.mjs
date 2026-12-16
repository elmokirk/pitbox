import {afterAll, it} from 'vitest';
import {setImmediate as flush} from 'node:timers/promises';
import {directedSeeds, names, scenario} from './history-properties.generator.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {parse} from 'yaml';
import {isInstalledFile} from '../../scripts/lib/copy-set.mjs';
import {hashFileEntries, lfBytes} from '../../scripts/lib/hashing.mjs';
import {commandArgv, copyTree, createSandbox, findRestoreSteps, removeTree} from '../helpers/sandbox.mjs';

const files = ['notes/lf.md', 'notes/crlf.md'];
const projections = ['registry/skills.yaml', 'REPO_MAP.md'];
const manifestComment = '# Hand-written property fixture comment';
const manifestSpacing = /^schema_version: {4,}\S+/m;
const split = value => value.split('\0').filter(Boolean);
const posix = p => p.split(path.sep).join('/');
const parents = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'rebase-merge', 'rebase-apply', 'REVERT_HEAD', 'BISECT_LOG'];
const inside = (p, dir) => p === dir || p.startsWith(dir + '/');
const sorted = a => [...a].sort();
const scopeFor = file => file.match(/^skills\/[^/]+\/[^/]+\/[^/]+(?=\/)/)?.[0];
const canonicalSkillPath = file => file.replace(/^skills\/[^/]+\/[^/]+\//, '');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const textHash = bytes => sha256(bytes.toString('utf8').replaceAll('\r\n', '\n'));
const blobId = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');

class Violation extends Error {
  constructor(invariant, rule, detail, output) {
    super(`[${invariant}] ${rule}: ${detail}`);
    Object.assign(this, {invariant, rule, output});
  }
}

function requireProperty(ok, invariant, rule, detail, output) {
  if (!ok) throw new Violation(invariant, rule, detail, output);
}

function sandbox(unicode, gitIdentity) {
  const box = createSandbox({init: false, unicode, gitIdentity, name: 'prop'});
  const temp = path.join(box.home, 'tmp');
  fs.mkdirSync(temp, {recursive: true});
  const realHomes = [os.homedir(), process.env.HOME, process.env.USERPROFILE].filter(Boolean).map(p => path.resolve(p).toLowerCase());
  if (realHomes.includes(path.resolve(box.env.HOME).toLowerCase()) ||
      !inside(posix(box.env.HOME), posix(box.base))) {
    throw new Error('Refusing to run Pitbox without an isolated HOME');
  }
  for (const key of Object.keys(box.env)) {
    if (/^(?:PATH|TMPDIR|TEMP|TMP|NODE_OPTIONS|GIT_.+|PITBOX_.+)$/i.test(key) &&
        !['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'PITBOX_ROOT', 'PITBOX_CONFIG_DIR', 'PITBOX_NPM_CLI_DIR'].includes(key)) {
      delete box.env[key];
    }
  }
  const filters = [process.env.APPDATA && path.join(process.env.APPDATA, 'npm'), process.env.npm_config_prefix]
    .filter(Boolean).map(p => path.resolve(p).toLowerCase());
  const safePath = (process.env.PATH || '').split(path.delimiter).filter(dir => dir &&
    !filters.includes(path.resolve(dir).toLowerCase()) &&
    !['pitbox', 'pitbox.cmd', 'pitbox.ps1', 'pitbox.exe'].some(bin => fs.existsSync(path.join(dir, bin))));
  Object.assign(box.env, {
    PATH: safePath.join(path.delimiter), TMP: temp, TEMP: temp, TMPDIR: temp, LC_ALL: 'C.UTF-8',
    GIT_CONFIG_SYSTEM: path.join(box.base, 'no-system-config'), GIT_TERMINAL_PROMPT: '0',
    GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true', GIT_DEFAULT_HASH: 'sha1',
    CODEX_HOME: path.join(box.home, '.codex'), XDG_DATA_HOME: path.join(box.home, '.local', 'share'),
    XDG_CACHE_HOME: path.join(box.home, '.cache'), XDG_STATE_HOME: path.join(box.home, '.local', 'state')
  });
  for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TMP', 'TEMP', 'PITBOX_ROOT']) {
    if (!inside(posix(box.env[key]), posix(box.base))) throw new Error(`Fixture path escaped sandbox: ${key}`);
  }
  box.git = (args, {allow = false, extra, input, cwd = box.root} = {}) => {
    const result = spawnSync('git', ['-C', cwd, ...args], {
      env: {...box.env, ...extra}, input, encoding: 'utf8', timeout: 90000, maxBuffer: 16 * 1024 * 1024, windowsHide: true
    });
    if (result.error || (!allow && result.status !== 0)) {
      throw new Error(`git ${args.slice(0, 5).join(' ')}: ${result.error || result.stderr}`);
    }
    return result;
  };
  return box;
}

const templates = new Map();

function cleanupTemplates() {
  for (const box of templates.values()) box.cleanup();
  templates.clear();
}

function sequenceFixture(unicode, gitIdentity) {
  if (!templates.has(unicode)) templates.set(unicode, fixture(unicode));
  const template = templates.get(unicode);
  const box = fixture(unicode, {seedSkills: false, gitIdentity});
  try {
    copyTree(path.join(template.root, 'skills'), path.join(box.root, 'skills'));
    for (const rel of projections) put(box, rel, fs.readFileSync(path.join(template.root, rel)));
    git(box, 'add', '-A');
    git(box, 'add', '-f', '--', 'skills');
    git(box, '-c', 'user.name=Property Fixture', '-c', 'user.email=fixture@example.invalid',
      'commit', '-qm', 'Seed lifecycle and bundle fixtures');
    box.initial = head(box);
    return box;
  } catch (error) {
    box.cleanup();
    throw error;
  }
}

const git = (box, ...args) => box.git(args).stdout;
const head = box => git(box, 'rev-parse', 'HEAD').trim();
const maybeRead = file => fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file) : undefined;
const write = (target, bytes) => {
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.writeFileSync(target, bytes);
};
const put = (box, file, value) => write(path.join(box.root, file), value);
const commit = (box, message, ...args) => git(box, 'commit', '-qm', message, ...args);

function raw(box, args, options) {
  const result = box.exec(args, {timeout: 240000, ...options});
  if (!result.json || result.error) {
    throw new Error(`pitbox ${args[0]} returned no envelope: ${result.error || result.text.slice(0, 1000)}`);
  }
  return result.json;
}

function apply(box, args) {
  const preview = raw(box, args);
  if (!preview.ok || !preview.data?.plan_ref) throw new Error(`Fixture preview ${args[0]}: ${JSON.stringify(preview)}`);
  const result = raw(box, [...args, '--yes', '--expect', preview.data.plan_ref]);
  if (!result.ok) throw new Error(`Fixture apply ${args[0]}: ${JSON.stringify(result)}`);
  return result;
}

function fixture(unicode, {seedSkills = true, gitIdentity = true} = {}) {
  const box = sandbox(unicode, gitIdentity);
  try {
    const init = raw(box, ['init', box.root, '--yes']);
    if (!init.ok) throw new Error(`Fixture init: ${JSON.stringify(init)}`);
    git(box, 'config', 'gc.auto', '0');
    git(box, 'config', 'core.hooksPath', path.join(box.base, 'no-hooks'));
    box.validation = new Map();
    if (!seedSkills) return box;
    const source = path.join(box.sources, 'seed');
    for (const name of names) {
      const fixtureFiles = name === 'alpha' ? {'.gitignore': '*.tmp\n', 'cache.tmp': 'initial cache\n'} :
        name === 'beta' ? {'.env.example': 'FIXTURE_MODE=demo\n'} : {};
      box.source(name, {dir: path.join(source, 'skills', name), files: fixtureFiles});
    }
    for (const member of ['first', 'second']) {
      box.source(member, {dir: path.join(source, 'skills', 'family', 'members', member)});
    }
    apply(box, ['ingest-from', source]);
    apply(box, ['activate', 'gamma', 'delta']);
    apply(box, ['deactivate', 'delta']);
    const manifest = path.join(box.skillDir('epsilon'), 'skill.yaml');
    const before = fs.readFileSync(manifest, 'utf8');
    const after = before.replace(/^dependencies: \[\]$/m, 'dependencies:\n  - skill: zeta\n    optional: false');
    if (before === after) throw new Error('Fixture dependency was not added');
    fs.writeFileSync(manifest, after);
    put(box, 'registry/skills.yaml', 'schema_version: 1\nproduct: pitbox\nskills: []\n');
    apply(box, ['registry', 'build']);
    git(box, 'add', '-A');
    git(box, 'add', '-f', '--', posix(path.relative(box.root, path.join(box.skillDir('alpha'), 'cache.tmp'))));
    commit(box, 'Fixture snapshot');
    box.initial = head(box);
    box.validation = new Map();
    return box;
  } catch (error) {
    box.cleanup();
    throw error;
  }
}

function walk(root, rel, entries) {
  const dir = path.join(root, rel);
  if (!fs.existsSync(dir)) return;
  for (const item of fs.readdirSync(dir, {withFileTypes: true})) {
    const file = rel + '/' + item.name;
    if (item.isDirectory()) walk(root, file, entries);
    else if (item.isFile()) entries.set(file, fs.readFileSync(path.join(root, file)));
  }
}

function index(box) {
  const entries = new Map();
  for (const line of split(git(box, 'ls-files', '-s', '-z'))) {
    const tab = line.indexOf('\t');
    const name = line.slice(tab + 1);
    entries.set(name, (entries.get(name) || '') + line.slice(0, tab) + '\0');
  }
  return entries;
}

function status(box) {
  const output = split(git(box, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'));
  return new Map(output.map(row => [row.slice(3), row.slice(0, 2)]));
}

function stagedPaths(state) {
  return [...state.status].filter(([, code]) => ![' ', '?', '!'].includes(code[0])).map(([p]) => p);
}

function stageWorkspace(box) {
  // Git's case-insensitive index can otherwise leave a disk-only case rename out of git add -A.
  const filesOnDisk = new Map();
  walk(box.root, 'skills', filesOnDisk);
  const byFoldedPath = new Map([...filesOnDisk.keys()].map(file => [file.toLowerCase(), file]));
  for (const old of index(box).keys()) {
    if (!scopeFor(old) || filesOnDisk.has(old)) continue;
    const newPath = byFoldedPath.get(old.toLowerCase());
    if (!newPath) continue;
    git(box, 'update-index', '--force-remove', '--', old);
    git(box, 'add', '-f', '--', newPath);
  }
  git(box, 'add', '-A');
}

function snapshot(box, {objects = false} = {}) {
  const current = status(box);
  const bytes = new Map();
  walk(box.root, 'skills', bytes);
  for (const file of new Set([...projections, ...current.keys()])) {
    const content = maybeRead(path.join(box.root, file));
    if (content) bytes.set(file, content);
  }
  const entries = index(box);
  const marked = new Set(split(git(box, 'ls-files', '-v', '-z')).filter(row => /^[a-zS] /.test(row)).map(row => row.slice(2)));
  const hidden = [...marked].filter(file => scopeFor(file) && indexedBlob(entries.get(file)) !== diskBlob(bytes.get(file)));
  const detached = box.git(['symbolic-ref', '-q', 'HEAD'], {allow: true}).status === 1;
  const freshBlobs = objects ? missingObjects(box, [...bytes].filter(([file, content]) =>
    (current.has(file) || scopeFor(file)) && indexedBlob(entries.get(file)) !== blobId(content))
    .map(([, content]) => blobId(content))) : [];
  return {head: head(box), bytes, index: entries, status: current, detached, marked, hidden, freshBlobs,
    operation: parents.some(p => fs.existsSync(path.join(box.root, '.git', p)))};
}

const indexedBlob = entry => entry?.split(' ')[1];
const diskBlob = bytes => bytes ? blobId(bytes) : undefined;

function missingObjects(box, ids) {
  if (!ids.length) return [];
  const input = [...new Set(ids)].join('\n') + '\n';
  return box.git(['cat-file', '--batch-check'], {input}).stdout.split(/\r?\n/)
    .flatMap(row => row.endsWith(' missing') ? [row.split(' ')[0]] : []);
}

function changed(box, before, after) {
  return split(git(box, 'diff', '--name-only', '--no-renames', '-z', before, after));
}

function tree(box, commit) {
  const rows = split(git(box, 'ls-tree', '-r', '-z', commit));
  return new Map(rows.map(row => {
    const i = row.indexOf('\t');
    return [row.slice(i + 1), row.slice(0, i).split(' ')[2]];
  }));
}

function assertIndex(box, before, after, paths, output, label = 'a') {
  const protectedPaths = [...paths];
  const changedPaths = protectedPaths.filter(p => before.index.get(p) !== after.index.get(p));
  requireProperty(!changedPaths.length, label, 'index-entry-changed', changedPaths.join(', '), output);
  const staged = new Set(stagedPaths(before).filter(p => paths.has(p)).flatMap(p =>
    [...(before.index.get(p) || '').matchAll(/ [a-f0-9]{40} /g)].map(m => m[0].trim())));
  if (staged.size) {
    const unreachable = git(box, 'fsck', '--unreachable', '--no-reflogs').split('\n')
      .map(line => /^unreachable blob (\S+)/.exec(line)?.[1]).filter(oid => staged.has(oid));
    requireProperty(!unreachable.length, label, 'staged-blob-unreachable', unreachable.join(', '), output);
  }
}

function readRegistry(root) {
  const bytes = maybeRead(path.join(root, 'registry/skills.yaml'));
  try {return parse(bytes?.toString() || '')?.skills || [];} catch {return [];}
}

function errorKey(message, root) {
  const cycle = /^required dependency cycle: (.*)$/.exec(message);
  if (cycle) return 'cycle ' + sorted(new Set(cycle[1].split(' -> '))).join(',');
  const skill = /^skills\/[^/]+\/[^/]+\/(.+?): (.*)$/s.exec(message);
  if (skill) {
    const duplicate = /^duplicate ([\w-]+)$/.exec(skill[2]);
    if (duplicate) return 'duplicate ' + duplicate[1];
    return skill[1].split('/').filter(p => !['skills', 'members', 'skill.yaml', 'SKILL.md'].includes(p)).join('/') +
      ': ' + skill[2].replace(/^(behavior changed without version bump) \(.*\)$/, '$1');
  }
  if (/^harnesses unreadable/.test(message)) return 'harnesses unreadable';
  return message.replaceAll(root, '<checkout>').replaceAll(posix(root), '<checkout>');
}

function checkedTree(box, commitId) {
  if (box.validation.has(commitId)) return box.validation.get(commitId);
  const destination = fs.mkdtempSync(path.join(box.env.TMP, 'checkout-'));
  const checkout = path.join(destination, 'tree');
  fs.mkdirSync(checkout);
  const extra = {GIT_INDEX_FILE: path.join(destination, 'index')};
  try {
    box.git(['read-tree', commitId], {extra});
    box.git(['checkout-index', '--all', '--prefix=' + posix(checkout) + '/'], {extra});
    const result = raw(box, ['validate'], {cwd: checkout, env: {PITBOX_ROOT: checkout}});
    if (!Array.isArray(result.data?.errors)) throw new Error(`Unexpected validation envelope: ${JSON.stringify(result)}`);
    const rows = readRegistry(checkout);
    const skills = new Map();
    walk(checkout, 'skills', skills);
    const bytesFor = file => skills.get(file);
    const mismatches = new Set();
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (typeof row?.path !== 'string' || !/^skills\/[\w/-]+$/.test(row.path) || row.path.split('/').includes('..')) {
          mismatches.add(JSON.stringify(row));
          continue;
        }
        const manifest = bytesFor(row.path + '/skill.yaml');
        const skill = bytesFor(row.path + '/SKILL.md');
        const prefix = row.path + '/';
        const installed = [...skills].filter(([file]) => file.startsWith(prefix) && isInstalledFile(file.slice(prefix.length)));
        const content = hashFileEntries(installed.map(([file, bytes]) => [file.slice(prefix.length), lfBytes(bytes)]));
        if (!manifest || !skill || row.manifest_sha256 !== textHash(manifest) || row.skill_sha256 !== textHash(skill) ||
            row.content_sha256 !== content) {
          mismatches.add(JSON.stringify(row));
        }
      }
    }
    const manifestCounts = new Map();
    const manifestPaths = new Set();
    for (const [file, bytes] of skills) {
      if (!file.endsWith('/skill.yaml')) continue;
      try {
        const name = parse(bytes.toString())?.name;
        if (name) {
          manifestCounts.set(name, (manifestCounts.get(name) || 0) + 1);
          manifestPaths.add(path.posix.dirname(file));
        }
      } catch { /* malformed manifests are reported by validate */ }
    }
    const assessment = {errors: new Set(result.data.errors.map(message => errorKey(message, checkout))),
      mismatches, manifestCounts, manifestPaths, rows: new Map(Array.isArray(rows) ? rows.map(row => [row?.path, row]) : [])};
    box.validation.set(commitId, assessment);
    return assessment;
  } finally { removeTree(destination); }
}

function invalidProjectionNotice(output) {
  return (output?.warnings || []).some(warning => {
    if (warning.type !== 'projection-refresh') return false;
    const cause = warning.message?.match(/^Registry not refreshed: (.+)\. The write succeeded;/)?.[1];
    return /^skills\/[\w./-]+: (?:duplicate [\w-]+|missing skill\.yaml)$/.test(cause || '') ||
      /^harnesses unreadable: \S/.test(cause || '');
  });
}

function registryLagNotice(state, filesChanged, output) {
  if (filesChanged.includes('registry/skills.yaml')) return false;
  if (invalidProjectionNotice(output)) return true;
  const untracked = [...state.bytes.keys()].filter(file => scopeFor(file) && !state.index.has(file));
  const candidates = [...state.status.keys(), ...untracked].filter(file => scopeFor(file) && !filesChanged.includes(file));
  return (output?.warnings || []).some(warning => {
    if (warning.type !== 'history-left-out' || !warning.paths?.includes('registry/skills.yaml')) return false;
    const noticeText = [warning.message, warning.hint, ...(warning.commands || [])].join('\n');
    if (/Your staged change of .*?registry\/skills\.yaml.*? is why it is left out/.test(warning.message || '') &&
        warning.commands?.some(command => command.includes(' diff --cached -- "registry/skills.yaml"')) &&
        warning.commands?.some(command => command.includes(' show ":registry/skills.yaml"'))) {
      return true;
    }
    const locations = (noticeText.match(/skills\/[\w./-]+/g) || []).map(file => file.replace(/[./]+$/, ''));
    const namesCause = candidates.some(file => locations.some(location =>
      scopeFor(location + '/file') && inside(file, location)));
    const givesStep = warning.commands?.length || /(?:commit|unstage|abort|switch|revert|git status)/i.test(warning.hint || '');
    return namesCause && Boolean(givesStep);
  });
}

function noWorse(box, before, after, filesChanged, label, output, automatic = false) {
  const parent = checkedTree(box, before.head);
  const child = checkedTree(box, after.head);
  const duplicates = [...child.manifestCounts].filter(([name, count]) => count > Math.max(1, parent.manifestCounts.get(name) || 0));
  requireProperty(!duplicates.length, label, 'new-duplicate', JSON.stringify(duplicates), output);
  const introduced = [...child.errors].filter(error => !parent.errors.has(error));
  requireProperty(!introduced.length, label, 'new-validation-error', introduced.join(' | '), output);
  const inconsistent = [...child.mismatches].filter(value => {
    const row = JSON.parse(value);
    return !isDeepStrictEqual(row, parent.rows.get(row?.path));
  });
  requireProperty(!inconsistent.length, label, 'registry-row-without-matching-bytes',
    inconsistent.map(row => JSON.parse(row)?.path).join(', '), output);
  const stale = [...child.mismatches].filter(value => {
    const skill = canonicalSkillPath(JSON.parse(value)?.path + '/');
    return !parent.mismatches.has(value) || filesChanged.some(file => canonicalSkillPath(file).startsWith(skill));
  });
  const noticed = registryLagNotice(after, filesChanged, output);
  requireProperty(!stale.length || noticed, 'b', 'registry-lag-without-notice',
    stale.map(row => JSON.parse(row)?.path).join(', '), output);
  if (automatic && noticed && box.metrics) box.metrics.registryNotices++;
}

function verifyAutomatic(box, before, after, output, recovered = new Set()) {
  const ownFiles = [...before.bytes.keys()].filter(file => scopeFor(file) && !before.index.has(file));
  const staged = new Set(stagedPaths(before));
  const dirty = new Set([...before.status.keys(), ...before.hidden, ...ownFiles].filter(file =>
    !recovered.has(file) && (!projections.includes(file) || staged.has(file))));
  assertIndex(box, before, after, dirty, output);
  if (before.head === after.head) {
    requireProperty(isDeepStrictEqual(sorted(before.marked),sorted(after.marked)), 'a', 'index-flags-changed-without-commit',
      sorted(before.marked).join(', '), output);
    const stillMissing = new Set(missingObjects(box, before.freshBlobs));
    const written = before.freshBlobs.filter(oid => !stillMissing.has(oid));
    requireProperty(!written.length, 'a', 'user-blob-written-without-commit', written.join(', '), output);
    return false;
  }
  const ids = git(box, 'rev-list', `${before.head}..${after.head}`).trim().split('\n');
  requireProperty(ids.length === 1, 'a', 'multiple-automatic-commits', ids.join(', '), output);
  const previous = git(box, 'rev-parse', after.head + '^').trim();
  requireProperty(previous === before.head, 'a', 'commit-parent-moved', previous, output);
  const contents = tree(box, after.head);
  const dirtyLogical = new Set([...dirty].filter(scopeFor).map(canonicalSkillPath));
  const productPaths = changed(box, before.head, after.head);
  requireProperty(productPaths.length > 0, 'a', 'empty-automatic-commit', after.head, output);
  for (const file of productPaths) {
    const was = before.bytes.get(file);
    const now = after.bytes.get(file);
    const copiedUserFile = scopeFor(file) && dirtyLogical.has(canonicalSkillPath(file));
    requireProperty(!dirty.has(file) && !copiedUserFile, 'a', 'user-path-in-automatic-commit', file, output);
    const matchesWrite = (was || now) && (!was || !now || !was.equals(now)) &&
      contents.get(file) === (now ? blobId(now) : undefined);
    requireProperty((scopeFor(file) || projections.includes(file)) && matchesWrite,
      'a', 'commit-includes-unwritten-path', file, output);
  }
  noWorse(box, before, after, productPaths, 'b', output, true);
  return true;
}

function shellRun(box, command, shell) {
  const windows = process.platform === 'win32';
  const gitBash = path.join(process.env.ProgramFiles || '', 'Git', 'bin', 'bash.exe');
  const usePowerShell = shell === 'pwsh' && windows;
  const executable = usePowerShell ? 'powershell.exe' : windows ? gitBash : 'bash';
  const script = "$ErrorActionPreference='Stop'; " + command + '; exit $LASTEXITCODE';
  const args = usePowerShell ?
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')] :
    ['--noprofile', '--norc', '-c', command];
  return spawnSync(executable, args, {cwd: box.root, env: box.env, encoding: 'utf8', timeout: 90000, windowsHide: true});
}

function commandDetails(box, command, output) {
  if(command==='git status')return {command,verb:'status',args:[],scopes:[],inspection:true};
  const [bin, option, root, verb, ...args] = commandArgv(command);
  requireProperty(command.length <= 2000, 'c', 'command-length', String(command.length), output);
  const inspection = ['status','diff','show'].includes(verb);
  const [first, second] = args;
  const scopes = verb === 'show' ? [first?.slice(1)] :
    args.filter((arg, i) => !arg.startsWith('-') && args[i - 1] !== '-m');
  const allowed = {
    status: !args.some(arg => arg.startsWith('-') && arg !== '--ignored=matching'),
    diff: first === '--cached' && second === '--' && args.length === 3 && projections.includes(args[2]),
    show: args.length === 1 && first?.startsWith(':') && projections.includes(first.slice(1)),
    add: ['-A', '-f'].includes(first) && args.slice(1).every(arg => !arg.startsWith('-')),
    commit: first === '-m' && Boolean(second) && args.slice(2).every(arg => !arg.startsWith('-'))
  };
  requireProperty(bin === 'git' && option === '-C' && root && path.resolve(root) === box.root &&
    allowed[verb] === true &&
    args.every(arg => !/[;&|<>`$\r\n]/.test(arg)) &&
    scopes.every(p => p && !path.isAbsolute(p) && !p.includes('\\') && !p.split('/').includes('..') && !p.startsWith(':')),
  'c', 'unexpected-printed-command', command, output);
  return {command, verb, args, scopes, inspection};
}

function printedCommands(value) {
  if (typeof value === 'string') {
    const scoped=/\bgit -C "[^"\r\n]+" [\w-]+(?: (?:--?[\w=-]+|"[^"\r\n]*"))*/g;
    const plain=/\bgit (?:status|add|commit|restore|reset|checkout|switch|revert|stash|update-index|config)\b/g;
    const references=/^git config --local user\.(?:name|email)(?= with )/;
    const matches=[...value.matchAll(scoped)].map(match=>match[0]);
    for (const match of value.matchAll(plain)) {
      if (references.test(value.slice(match.index))) continue;
      matches.push(match[0]);
    }
    return matches;
  }
  if (value && typeof value === 'object') return Object.values(value).flatMap(printedCommands);
  return [];
}

function checkInstructions(box, before, state, output, text) {
  const groups = (output?.warnings || []).filter(w => Array.isArray(w.commands) && w.commands.length);
  const known = new Set(groups.flatMap(warning => warning.commands));
  const extras = [...new Set([...printedCommands(output), ...printedCommands(text)])].filter(command => !known.has(command));
  if (extras.length) groups.push({type:'receipt text',commands:extras});
  const runScopes = new Set([...new Set([...before.bytes.keys(), ...state.bytes.keys()])]
    .filter(file => diskBlob(before.bytes.get(file)) !== diskBlob(state.bytes.get(file))).map(scopeFor).filter(Boolean));
  return groups.map(warning => {
    const commands = [...new Set(warning.commands)].map(command => commandDetails(box, command, output));
    const changing = commands.filter(command => !command.inspection);
    const named = warning.commits || [];
    if (changing.length) {
      requireProperty(!state.detached && !state.operation, 'c', 'commands-in-blocked-git-state', warning.type, output);
      const identity = ['user.name', 'user.email'].every(field => box.git(['config', '--get', field], {allow:true}).stdout.trim());
      requireProperty(identity, 'c', 'commands-without-git-identity', warning.type, output);
      const scopes = changing.flatMap(command => command.scopes);
      for (const command of changing) {
        requireProperty(command.scopes.length > 0, 'c', 'unscoped-git-command', command.command, output);
      }
      const foreign = scopes.filter(file => !projections.includes(file) && !runScopes.has(scopeFor(file)));
      requireProperty(!foreign.length, 'c', 'commands-touch-foreign-skill', foreign.join(', '), output);
      requireProperty(named.length > 0 && named.length <= 30, 'c', 'unnamed-or-too-many-files', String(named.length), output);
      const commits = changing.filter(command => command.verb === 'commit');
      requireProperty(commits.length === 1 && isDeepStrictEqual(sorted(commits[0].scopes),sorted(named)),
        'c', 'printed-commit-files-mismatch', named.join(', '), output);
      const staged = stagedPaths(state).filter(file => scopes.some(scope => inside(file, scope)));
      requireProperty(!staged.length, 'c', 'commands-touch-staged-files', staged.join(', '), output);
      const marked = [...state.marked].filter(file => scopes.some(scope => inside(file, scope)));
      requireProperty(!marked.length, 'c', 'commands-touch-marked-files', marked.join(', '), output);
      checkPrintedCandidate(box, state.head, changing, named, output);
    }
    return {warning, commands, tip: state.head};
  });
}

function checkPrintedCandidate(box, tip, commands, named, output) {
  const indexDir = fs.mkdtempSync(path.join(box.env.TMP, 'candidate-'));
  const objects = path.join(indexDir, 'objects');
  fs.mkdirSync(objects);
  const extra = {GIT_INDEX_FILE: path.join(indexDir, 'index'), GIT_OBJECT_DIRECTORY: objects,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: path.join(box.root, '.git', 'objects')};
  try {
    box.git(['read-tree', tip], {extra});
    for (const command of commands.filter(item => item.verb === 'add')) {
      const result = box.git(['add', ...command.args], {extra, allow: true});
      requireProperty(result.status === 0, 'c', 'printed-add-cannot-stage', result.stderr, output);
    }
    const result = box.git(['diff', '--cached', '--name-only', '--no-renames', '-z', tip], {extra});
    const candidate = sorted(split(result.stdout));
    requireProperty(candidate.length <= 30, 'c', 'command-would-stage-too-many-files', candidate.length, output);
    requireProperty(JSON.stringify(candidate) === JSON.stringify(sorted(named)), 'c', 'printed-add-files-mismatch',
      JSON.stringify({candidate, named}), output);
  } finally { removeTree(indexDir); }
}

function executeInstructions(box, group, mode, shell, output) {
  const descriptions = mode === 'first' ? group.commands.slice(0, 1) : group.commands;
  const named = new Set(group.warning.commits || []);
  for (const {command, verb, scopes, inspection} of descriptions) {
    const previous = snapshot(box);
    const result = shellRun(box, command, shell);
    requireProperty(result.status === 0 && !result.error, 'c', 'printed-command-failed',
      `${shell} ${command}: ${result.error || result.stderr || result.stdout}`, output);
    const later = snapshot(box);
    const outside = new Set([...new Set([...previous.index.keys(), ...later.index.keys()])]
      .filter(p => inspection || !scopes.some(scope => inside(p, scope))));
    assertIndex(box, previous, later, outside, output, 'c');
    if (previous.head !== later.head) {
      const actual = sorted(changed(box, previous.head, later.head));
      requireProperty(verb === 'commit' && JSON.stringify(actual) === JSON.stringify(sorted(named)),
        'c', 'printed-commit-files-mismatch', JSON.stringify({actual, named: sorted(named)}), output);
      noWorse(box, previous, later, actual, 'b', output);
    } else {
      requireProperty(verb !== 'commit', 'c', 'printed-commit-did-not-commit', command, output);
    }
  }
}

function checkLifecycle(box, preview, before, after, output) {
  const activated = (output.actions || []).filter(action => action.type === 'activate' && action.result === 'active');
  for (const action of activated) {
    const plan = preview.plan?.find(item => item.type === 'activate' && item.target === action.target);
    if (!plan) throw new Error('Applied activation has no matching preview');
    checkLifecycleTree(box, before, after, plan.source, plan.destination, true, output);
  }
  const turnedOff = (output.actions || []).filter(action => action.type === 'lifecycle' && action.result === 'off');
  for (const action of turnedOff) {
    const manifest = [...before.bytes].find(([file, bytes]) =>
      file.endsWith('/skill.yaml') && parse(bytes.toString())?.name === action.target);
    if (!manifest) throw new Error('Applied deactivation has no matching workspace Skill');
    const dir = path.posix.dirname(manifest[0]);
    checkLifecycleTree(box, before, after, dir, dir, false, output);
  }
}

function checkLifecycleTree(box, before, after, source, destination, activate, output) {
  const oldFiles = new Map([...before.bytes].filter(([file]) => file.startsWith(source + '/'))
    .map(([file, bytes]) => [file.slice(source.length + 1), bytes]));
  const newFiles = new Map([...after.bytes].filter(([file]) => file.startsWith(destination + '/'))
    .map(([file, bytes]) => [file.slice(destination.length + 1), bytes]));
  requireProperty(oldFiles.size && isDeepStrictEqual(sorted(oldFiles.keys()), sorted(newFiles.keys())),
    'lifecycle', 'lifecycle-file-list-changed', source + ' -> ' + destination, output);
  const residue = source !== destination && [...after.bytes.keys()].some(file => file.startsWith(source + '/'));
  requireProperty(!residue, 'lifecycle', 'lifecycle-move-left-source', source, output);
  for (const [file, bytes] of oldFiles) {
    const next = newFiles.get(file);
    if (path.posix.basename(file) !== 'skill.yaml') {
      requireProperty(bytes.equals(next), 'lifecycle', 'lifecycle-file-bytes-changed', destination + '/' + file, output);
      continue;
    }
    const originalText = bytes.toString();
    const currentText = next.toString();
    const hadComment = originalText.includes(manifestComment);
    const hadSpacing = manifestSpacing.test(originalText);
    if (hadComment || hadSpacing) box.metrics.handEditedManifest = true;
    if ((hadComment && !currentText.includes(manifestComment)) || (hadSpacing && !manifestSpacing.test(currentText))) {
      box.metrics.lostManifestFormatting = true;
    }
    const original = parse(originalText);
    const current = parse(currentText);
    const expected = activate ? {...original, lifecycle: 'active'} : original;
    if (file === 'skill.yaml' || (activate && source !== destination)) {
      if (!activate || current.enabled !== undefined || original.enabled === false) expected.enabled = activate;
    }
    requireProperty(isDeepStrictEqual(current, expected), 'lifecycle', 'lifecycle-manifest-fields-changed',
      destination + '/' + file, output);
  }
}

function checkRestore(box, before, after, output) {
  const relocated = new Map([...after.bytes].filter(([file]) => scopeFor(file))
    .map(([file, bytes]) => [canonicalSkillPath(file), bytes]));
  const lost = [...before.bytes].filter(([file, bytes]) => {
    const current = after.bytes.get(file) || relocated.get(canonicalSkillPath(file));
    return scopeFor(file) && (!current || !bytes.equals(current));
  });
  if (!lost.length) return;
  const steps = findRestoreSteps(output);
  const covering = new Map();
  for (const [file] of lost) {
    const step = steps.find(item => inside(posix(path.resolve(box.root, item.origin)), posix(box.root)) &&
      inside(file, posix(path.relative(box.root, path.resolve(box.root, item.origin)))));
    requireProperty(Boolean(step?.command), 'restore', 'missing-restore-step', file, output);
    if (!covering.has(step)) covering.set(step, []);
    covering.get(step).push(file);
  }
  const original = path.join(box.base, 'restore-original');
  fs.renameSync(box.root, original);
  try {
    copyTree(original, box.root);
    for (const [step] of covering) {
      const [bin, ...args] = commandArgv(step.command);
      if (bin === 'pitbox' && args[0] === 'restore' && inside(posix(path.resolve(args[1])), posix(box.root))) {
        const first = raw(box, args);
        const ref = first.data?.plan_ref;
        const result = first.ok && ref && !args.includes('--yes') ? raw(box, [...args, '--yes', '--expect', ref]) : first;
        requireProperty(result.ok, 'restore', 'printed-restore-failed', JSON.stringify(result.errors), output);
      } else {
        requireProperty(bin === 'git' && args[0] === '-C' && path.resolve(args[1]) === box.root &&
          ['checkout', 'restore'].includes(args[2]), 'restore', 'unexpected-restore-command', step.command, output);
        const result = box.git(args.slice(2), {allow: true});
        requireProperty(result.status === 0, 'restore', 'git-restore-failed', result.stderr, output);
      }
    }
    for (const [file, bytes] of lost) {
      const restored = maybeRead(path.join(box.root, file));
      requireProperty(restored && bytes.equals(restored), 'restore', 'restored-bytes-differ', file, output);
    }
  } finally {
    removeTree(box.root);
    fs.renameSync(original, box.root);
  }
}

function recoverOperation(box) {
  for (const [mark, verb] of [['MERGE_HEAD', 'merge'], ['CHERRY_PICK_HEAD', 'cherry-pick'],
    ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase']]) {
    if (!fs.existsSync(path.join(box.root, '.git', mark))) continue;
    const aborted = box.git([verb, '--abort'], {allow: true});
    if (aborted.status === 0) continue;
    // Aborting can refuse a later user edit. Keep the worktree and resolve only the generated conflict.
    const unmerged = split(git(box, 'diff', '--name-only', '--diff-filter=U', '-z'));
    if (unmerged.some(file => !/^user-conflict-\d+\.md$/.test(file))) throw new Error(aborted.stderr);
    git(box, verb, '--quit');
    if (unmerged.length) git(box, 'add', '--', ...unmerged);
  }
  if (box.git(['symbolic-ref', '-q', 'HEAD'], {allow: true}).status === 1) {
    git(box, 'switch', '-qc', 'resume-' + (box.branchCount = (box.branchCount || 0) + 1));
  }
}

function conflict(box, operation, id) {
  recoverOperation(box);
  const current = git(box, 'branch', '--show-current').trim();
  const file = 'user-conflict-' + id + '.md';
  put(box, file, 'common\n');
  git(box, 'add', '--', file);
  commit(box, 'Common ancestor', '--', file);
  const side = 'other-' + id;
  git(box, 'switch', '-qc', side);
  put(box, file, 'other\n');
  commit(box, 'Other branch', '--', file);
  const other = head(box);
  git(box, 'switch', '-q', current);
  put(box, file, 'current\n');
  commit(box, 'Current branch', '--', file);
  const args = operation === 'merge' ? ['merge', '--no-edit', other] :
    operation === 'rebase' ? ['rebase', other] : ['cherry-pick', other];
  const result = box.git(args, {allow: true});
  if (result.status !== 1 || !parents.some(p => fs.existsSync(path.join(box.root, '.git', p)))) {
    throw new Error(`Fixture did not leave a conflicting ${operation}: ${result.stderr}`);
  }
}

function seedName(name, id) {
  return name + '-' + id;
}

const matrixDraft = 'user-ignored-draft.txt';

function prepareIgnoredFixture(box, step) {
  const dir = box.skillDir(step.name);
  if (!dir) throw new Error('Missing fixture Skill for ' + step.name);
  const relative = posix(path.relative(box.root, path.join(dir, matrixDraft)));
  const ignore = {
    root: path.join(box.root, '.gitignore'),
    skill: path.join(dir, '.gitignore'),
    exclude: path.join(box.root, '.git/info/exclude'),
    global: path.join(box.base, 'git-excludes')
  }[step.ignore];
  const ignoredPath = step.transition === 'move-in' ? relative.replace('skills/inbox/', 'skills/active/') : relative;
  const folderRule = step.ignore === 'skill' ? '/' + matrixDraft : '/' + ignoredPath;
  const pattern = step.transition === 'move-portable' && step.ignore !== 'skill' ? matrixDraft : folderRule;
  fs.appendFileSync(ignore, '\n' + pattern + '\n');
  if (step.ignore === 'global') Object.assign(box.env, {
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.excludesFile', GIT_CONFIG_VALUE_0: ignore
  });
  if (step.ignore === 'root' || step.ignore === 'skill') {
    git(box, 'add', '--', posix(path.relative(box.root, ignore)));
    if (step.ignore === 'skill') {
      put(box, 'registry/skills.yaml', 'schema_version: 1\nproduct: pitbox\nskills: []\n');
      apply(box, ['registry', 'build']);
      git(box, 'add', '--', ...projections);
    }
    commit(box, 'Seed the ignore rule');
  }
  put(box, relative, 'Synthetic ignored user bytes\n');
  const initiallyIgnored = box.git(['check-ignore', '-q', '--', relative], {allow: true}).status === 0;
  if (initiallyIgnored !== (step.transition !== 'move-in')) {
    throw new Error('Unexpected ignore state at the fixture draft source: ' + relative);
  }
}

function mutate(box, step) {
  const {kind, name, id, note, variant} = step;
  if (kind === 'ignored-fixture') return prepareIgnoredFixture(box, step);
  const dir = name && box.skillDir(name);
  if (kind === 'index-flag') {
    const clearing = step.flag.startsWith('no-');
    const file = path.join(dir,'notes','lf.md');
    box.flaggedFile ??= new Map();
    const relative = clearing ? box.flaggedFile.get(name) : posix(path.relative(box.root,file));
    git(box,'update-index','--'+step.flag,'--',relative);
    if (!clearing) {
      box.flaggedFile.set(name,relative);
      fs.appendFileSync(file,'\nSynthetic marked bytes '+id+'\n');
    }
    return;
  }
  if (kind === 'git-identity') {
    git(box,'config','--local','user.name','Property Fixture');
    git(box,'config','--local','user.email','fixture@example.invalid');
    return;
  }
  if (kind === 'manifest-format') {
    if (dir) {
      const file = path.join(dir, 'skill.yaml');
      const text = fs.readFileSync(file, 'utf8');
      if (!text.includes(manifestComment)) fs.writeFileSync(file,
        manifestComment + '\n' + text.replace(/^schema_version: +/m, 'schema_version:     '));
    }
    return;
  }
  const skillFile = dir && path.join(dir, files[note]);
  const relative = skillFile && posix(path.relative(box.root, skillFile));
  const fileText = `Synthetic user bytes ${id}\n`;
  const writable = skillFile && fs.existsSync(skillFile);
  if (['edit-file', 'stage-edit', 'stage-then-edit', 'delete-file', 'move-file', 'case-rename', 'ignore-file',
    'untracked-skill', 'stage-new', 'many-files', 'partial-commit'].includes(kind) && !dir) return;
  if (['edit-file', 'stage-edit', 'stage-then-edit'].includes(kind) && writable) {
    write(skillFile, fileText);
    if (kind !== 'edit-file') git(box, 'add', '--', relative);
    if (kind === 'stage-then-edit') write(skillFile, fileText + 'New working bytes\n');
  } else if (['untracked-skill', 'untracked-root', 'stage-new', 'many-files'].includes(kind)) {
    const folder = kind === 'untracked-root' ? box.root : dir;
    const count = kind === 'many-files' ? 31 + variant : 1;
    for (let i = 0; i < count; i++) {
      const target = path.join(folder, 'draft-' + id + '-' + i + '.md');
      write(target, fileText);
      if (kind === 'stage-new') git(box, 'add', '--', posix(path.relative(box.root, target)));
    }
  } else if (writable && ['delete-file', 'move-file'].includes(kind)) {
    const tracked = box.git(['ls-files', '--error-unmatch', '--', relative], {allow: true}).status === 0;
    if (tracked && kind === 'delete-file') git(box, 'rm', '-f', '--', relative);
    if (tracked && kind === 'move-file') git(box, 'mv', '--', relative, relative + '.' + id);
  } else if (writable && kind === 'case-rename') {
    fs.renameSync(skillFile, skillFile + '.case-tmp');
    fs.renameSync(skillFile + '.case-tmp', path.join(path.dirname(skillFile), path.basename(skillFile).toUpperCase()));
  } else if (kind === 'ignore-file') {
    const target = path.join(dir, 'ignored-' + id);
    write(target, fileText);
    const rel = posix(path.relative(box.root, target));
    const ignore = [path.join(box.root, '.gitignore'), path.join(dir, '.gitignore'), path.join(box.root, '.git/info/exclude')][variant];
    fs.appendFileSync(ignore, '\n' + (variant === 1 ? '/' + path.basename(target) : '/' + rel) + '\n');
  } else if (['commit-all', 'commit-staged', 'partial-commit', 'amend', 'reset'].includes(kind)) {
    recoverOperation(box);
    if (kind === 'reset') {
      if (head(box) !== box.initial && box.git(['rev-parse', '--verify', 'HEAD^'], {allow: true}).status === 0) {
        git(box, 'reset', '--hard', 'HEAD~1');
      }
      return;
    }
    if (kind === 'amend') git(box, 'commit', '--amend', '--no-edit', '--allow-empty');
    else if (kind === 'partial-commit' && writable && status(box).has(relative) &&
        box.git(['ls-files', '--error-unmatch', '--', relative], {allow: true}).status === 0) {
      commit(box, 'User chooses one file', '--', relative);
    } else if (kind !== 'partial-commit') {
      if (kind === 'commit-all') stageWorkspace(box);
      if (stagedPaths({status: status(box)}).length) commit(box, 'User snapshot');
    }
  } else if (kind === 'branch' || kind === 'detach') {
    recoverOperation(box);
    if (kind === 'branch') git(box, 'switch', '-qc', 'generated-' + id);
    else git(box, 'switch', '--detach', '-q');
  } else if (['merge', 'rebase', 'cherry-pick'].includes(kind)) {
    if (!status(box).size) conflict(box, kind, id);
  } else if (kind === 'delete-cache') {
    removeTree(path.join(box.root, '.git/pitbox'));
  } else if (kind === 'damage-cache') {
    put(box, '.git/pitbox/manifest-rows.json', '{garbled cache\n');
    put(box, '.git/pitbox/index-pending', 'nonsense\nnever-a-real-path\0');
  } else if (kind === 'registry-edit') {
    fs.appendFileSync(path.join(box.root, 'registry/skills.yaml'), '\n# user annotation ' + id + '\n');
    if (variant !== 0) git(box, 'add', '--', 'registry/skills.yaml');
  } else if (kind === 'bad-harnesses' || kind === 'invalid-head') {
    recoverOperation(box);
    const rel = kind === 'bad-harnesses' ? 'registry/harnesses.yaml' : 'skills/active/knowledge/inherited/SKILL.md';
    const old = maybeRead(path.join(box.root, rel));
    put(box, rel, kind === 'bad-harnesses' ? 'harnesses: [\n' : 'Unregistered Skill\n');
    git(box, 'add', '-f', '--', rel);
    commit(box, 'Commit before repairing on disk', '--allow-empty', '--', rel);
    if (old) put(box, rel, old);
    else removeTree(path.join(box.root, rel));
  } else if (kind === 'ds-store') {
    for (const rel of ['.DS_Store', 'skills/.DS_Store', 'skills/inbox/.DS_Store', 'registry/.DS_Store']) put(box, rel, fileText);
    if (dir && variant === 0) write(path.join(dir, '.DS_Store'), fileText);
  } else if (kind === 'duplicate') {
    recoverOperation(box);
    const anchor = box.skillDir('zeta');
    if (!anchor) return;
    const duplicate = 'skills/inbox/knowledge/twin-' + id;
    copyTree(anchor, path.join(box.root, duplicate));
    git(box, 'add', '--', duplicate);
    commit(box, 'Inherited duplicate', '--', duplicate);
    removeTree(path.join(box.root, duplicate));
  } else if (kind === 'hidden-skill' && box.skillDir('zeta')) {
    const hidden = 'skills/inbox/knowledge/hidden-' + id;
    copyTree(box.skillDir('zeta'), path.join(box.root, hidden));
    for (const file of ['SKILL.md', 'skill.yaml']) {
      const rel = hidden + '/' + file;
      put(box, rel, fs.readFileSync(path.join(box.root, rel), 'utf8').replace(/^name: zeta$/m, 'name: hidden-' + id));
    }
    fs.appendFileSync(path.join(box.root, '.git/info/exclude'), '\n/' + hidden + '/\n');
  }
}

function pitboxArgs(box, step) {
  const {kind, name, id, label, variant} = step;
  const dir = name && box.skillDir(name);
  if (kind === 'add' || kind === 'recover') {
    return ['add', box.source(kind === 'recover' ? 'final-probe' : seedName('new', id))];
  }
  if (kind === 'edit' || kind === 'interrupt') return ['edit', name, '--description', `Reviewed fixture change ${id}`];
  if (kind === 'update') {
    if (!dir) return ['update', name];
    const source = box.source(name, {dir: path.join(box.sources, 'upstream', name), body: `Upstream revision ${label}.\n`});
    return ['update', name, '--from', source, '--force'];
  }
  if (kind === 'provenance') return ['provenance', 'set', name, '--layer', 'internal', '--handle', `fixture-${id}`];
  if (kind === 'restore') {
    const backup = box.backups.at(-1 - variant);
    return backup ? ['restore', backup, '--replace'] : ['restore', path.join(box.root, 'no-backup')];
  }
  if (kind === 'approve') {
    if (!dir) return ['requests', 'approve', 'absent-request'];
    const requestId = 'req-property-' + id;
    const queued = {id: requestId, skill: name, action: 'remove', targets: [], status: 'pending',
      requested_by: 'property-fixture', requested_at: new Date().toISOString()};
    put(box, 'registry/_requests/' + requestId + '.json', JSON.stringify(queued));
    return ['requests', 'approve', requestId];
  }
  if (kind === 'batch') return ['activate', ...step.batch];
  if (kind === 'clean-probe') return ['add', box.source(seedName('probe', id))];
  return [kind, name];
}

async function stopAtBarrier(box, args, preview) {
  const hold = path.join(box.base, 'write-hold');
  write(hold, '');
  const child = spawn(process.execPath, [box.product.cli, ...args, '--yes', '--expect', preview.data.plan_ref, '--json'], {
    env: {...box.env, PITBOX_DEBUG: '1', PITBOX_TEST_HOLD: hold}, cwd: box.root, windowsHide: true
  });
  const errors = [];
  child.stderr.on('data', chunk => errors.push(chunk.toString()));
  child.stdout.resume();
  let exited = false;
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (status, signal) => {exited = true; resolve({status, signal});});
  });
  try {
    const until = Date.now() + 45000;
    while (!fs.existsSync(hold + '.held') && !exited && Date.now() < until) await delay(25);
    if (!fs.existsSync(hold + '.held')) throw new Error('Barrier was never reached: ' + errors.join(''));
    if (!child.kill()) throw new Error('Could not stop the held writer');
    return await done;
  } finally {
    if (!exited) child.kill();
    removeTree(hold);
    removeTree(hold + '.held');
  }
}

function ignoredDraft(step, state) {
  return step.ignoredRecovery && [...state.bytes].find(([file]) =>
    canonicalSkillPath(file) === step.name + '/' + matrixDraft && !state.index.has(file));
}

function checkIgnoredRun(box, step, before, after, output) {
  const candidate = ignoredDraft(step, before);
  if (!candidate) return null;
  const [origin, bytes] = candidate;
  const current = [...after.bytes].find(([file]) => canonicalSkillPath(file) === canonicalSkillPath(origin));
  requireProperty(output.ok, 'a', 'ignored-user-file-blocked-lifecycle', origin, output);
  requireProperty(current && current[1].equals(bytes), 'a', 'ignored-user-bytes-changed', origin, output);
  const expectedIgnored = step.ignore === 'skill' || step.transition !== 'move-out';
  const remainsIgnored = box.git(['check-ignore', '-q', '--', current[0]], {allow: true}).status === 0;
  if (remainsIgnored !== expectedIgnored) throw new Error('Unexpected ignore state at the draft destination: ' + current[0]);
  requireProperty(after.head === before.head, 'a', 'ignored-user-file-did-not-hold-commit', current[0], output);
  assertIndex(box, before, after, new Set([...before.index.keys(), ...after.index.keys()]), output);
  requireProperty((output.warnings || []).some(warning => warning.paths?.includes(current[0])),
    'c', 'ignored-user-file-not-named', current[0], output);
  return current[0];
}

function checkIgnoredRecovery(box, step, ignored, instructions, output) {
  const exactForce = instructions.find(group => group.commands.some(command => command.verb === 'add' &&
    isDeepStrictEqual(command.args.filter(arg => arg !== '--'), ['-f', ignored])));
  if (step.noIdentity) {
    requireProperty(!exactForce && instructions.some(group => group.commands.some(command => command.inspection)
      && group.warning.hint?.includes('user.name') && group.warning.hint?.includes('user.email')),
      'c', 'missing-identity-inspection', ignored, output);
  } else requireProperty(Boolean(exactForce), 'c', 'ignored-user-file-force-command-missing', ignored, output);
  if (step.ignoredRecovery === 'follow') executeInstructions(box, exactForce, 'all', step.shell, output);
  else fs.renameSync(path.join(box.root, ignored), path.join(box.base, matrixDraft));
}

function applyForProperty(box, args, textMode) {
  if (!textMode) return {output:raw(box,args)};
  const file = path.join(box.root,'registry','operations.jsonl');
  const size = fs.statSync(file,{throwIfNoEntry:false})?.size || 0;
  const result = box.exec(args,{json:false,timeout:240000});
  const added = fs.readFileSync(file).subarray(size).toString().trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const output = added.findLast(row => row.detail)?.detail;
  if (!output || result.status !== 0 || result.error) throw new Error('Text apply did not write its operation receipt: '+result.text);
  return {output,text:result.text};
}

async function pitboxStep(box, step) {
  const args = pitboxArgs(box, step);
  const previewBefore = snapshot(box,{objects:true});
  const preview = raw(box, args);
  const previewAfter = snapshot(box,{objects:true});
  const previewCommitted = verifyAutomatic(box, previewBefore, previewAfter, preview);
  requireProperty(!previewCommitted, 'a', 'preview-made-commit', args.join(' '), preview);
  checkInstructions(box, previewBefore, previewAfter, preview);
  box.output = preview;
  if (!preview.ok || !preview.data?.plan_ref) {
    requireProperty(!ignoredDraft(step, previewAfter), 'a', 'ignored-user-file-blocked-preview', args.join(' '), preview);
    requireProperty(!['recover', 'clean-probe'].includes(step.kind), 'd', 'fresh-write-cannot-preview',
      JSON.stringify(preview.errors), preview);
    return;
  }
  const source = args[0] === 'add' ? args[1] : args[args.indexOf('--from') + 1];
  const changedSource = step.stale && ['add', 'update'].includes(args[0]) &&
    source && fs.existsSync(path.join(source, 'SKILL.md'));
  if (changedSource) fs.appendFileSync(path.join(source, 'SKILL.md'), '\nAn upstream change after the preview.\n');
  const before = previewAfter;
  const ref = step.stale && !changedSource ? '0'.repeat(preview.data.plan_ref.length) : preview.data.plan_ref;
  if (step.kind === 'interrupt' && !step.stale) {
    const stopped = await stopAtBarrier(box, args, preview);
    const after = snapshot(box);
    box.output = stopped;
    const committed = verifyAutomatic(box, before, after, stopped);
    requireProperty(!committed, 'a', 'held-writer-made-commit', args[0], stopped);
    return;
  }
  const {output,text} = applyForProperty(box,[...args,'--yes','--expect',ref],step.text);
  box.output = output;
  const after = snapshot(box);
  checkLifecycle(box, preview, before, after, output);
  const committed = verifyAutomatic(box, before, after, output);
  const ignored = checkIgnoredRun(box, step, before, after, output);
  const instructions = checkInstructions(box, before, after, output, text);
  if (step.stagedRegistry) {
    const file = 'registry/skills.yaml';
    const inspections = instructions.flatMap(group => group.commands).filter(command => command.scopes.includes(file));
    requireProperty(inspections.some(command => command.verb === 'diff') && inspections.some(command => command.verb === 'show'),
      'c', 'staged-projection-inspection-missing', file, output);
    assertIndex(box, before, after, new Set([file]), output);
  }
  if (step.forceManifest && before.bytes.has(step.forceManifest) && !before.index.has(step.forceManifest)) {
    const commands = instructions.flatMap(group => group.commands);
    requireProperty(commands.some(command => command.verb === 'status' && command.args.includes('--ignored=matching') &&
      command.scopes.includes(scopeFor(step.forceManifest))), 'c', 'foreign-ignored-manifest-inspection-missing',
    step.forceManifest, output);
  }
  if (step.stale) {
    requireProperty(!committed && !output.ok, 'a', 'stale-plan-applied', args[0], output);
    if (changedSource) requireProperty(output.errors.some(error => error.code === 'plan-stale'),
      'a', 'changed-source-not-recognized-as-stale', args[0], output);
  }
  for (const restore of findRestoreSteps(output)) if (restore.backup) box.backups.push(restore.backup);
  if (ignored) {
    checkIgnoredRecovery(box, step, ignored, instructions, output);
    box.lastInstructions = null;
  } else if (instructions.length) box.lastInstructions = {output, instructions};
  if (step.follow !== 'none') {
    for (const group of instructions) executeInstructions(box, group, step.follow, step.shell, output);
    if (instructions.length && step.follow === 'all') box.lastInstructions = null;
  }
  const destructive = ['update', 'edit', 'remove', 'restore', 'approve', 'provenance'];
  if (step.restore && destructive.includes(step.kind)) {
    checkRestore(box, before, after, output);
  }
  if (['recover', 'clean-probe'].includes(step.kind)) {
    requireProperty(output.ok && committed, 'd', step.kind === 'recover' ? 'final-write-made-no-commit' : 'inherited-error-blocks-write',
      JSON.stringify(output.warnings || output.errors), output);
  }
  const target = step.name && box.skillDir(step.name);
  const rel = target && posix(path.relative(box.root, target));
  const unrelated = rel && ![...before.status.keys()].some(p => inside(p, rel)) && !before.operation && !before.detached;
  const cause = (output.warnings || []).some(w => ['history-not-committed', 'commit-failed'].includes(w.type) && w.hint);
  const changedTarget = rel && [...after.bytes].some(([file, data]) =>
    inside(file, rel) && !data.equals(before.bytes.get(file) || Buffer.alloc(0)));
  if (committed || !output.ok || !unrelated || !changedTarget || step.stale) box.halted = [];
  else box.halted.push({name: step.name, cause});
  const lastThree = box.halted.slice(-3);
  requireProperty(new Set(lastThree.map(entry => entry.name)).size < 3 || lastThree.every(entry => entry.cause),
    'd', 'three-unrelated-writes-without-commit', lastThree.map(entry => entry.name).join(', '), output);
}

function settle(box) {
  const last = box.lastInstructions;
  if (last && last.instructions.every(group => group.tip === head(box)) && !box.userChanged) {
    for (const group of last.instructions) executeInstructions(box, group, 'all', box.finalShell, last.output);
  }
  recoverOperation(box);
  const marked = [...snapshot(box).marked];
  if (marked.length) {
    git(box,'update-index','--no-assume-unchanged','--',...marked);
    git(box,'update-index','--no-skip-worktree','--',...marked);
  }
  if (!box.git(['config','--get','user.email'],{allow:true}).stdout.trim()) mutate(box,{kind:'git-identity'});
  stageWorkspace(box);
  // The final user settlement includes synthetic Skill files still covered by ignore rules.
  const ignored = split(git(box, 'ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', 'skills'))
    .filter(file => scopeFor(file) && (path.posix.basename(file) === 'skill.yaml' || isInstalledFile(canonicalSkillPath(file))));
  if (ignored.length) git(box, 'add', '-f', '--', ...ignored);
  if (stagedPaths({status: status(box)}).length) commit(box, 'Settle own changes before final write');
}

const gitKinds = new Set([
  'edit-file', 'stage-edit', 'stage-then-edit', 'untracked-skill', 'untracked-root', 'stage-new', 'delete-file', 'move-file',
  'ignore-file', 'commit-all', 'partial-commit', 'commit-staged', 'amend', 'reset', 'branch', 'detach', 'merge', 'rebase',
  'cherry-pick', 'delete-cache', 'damage-cache', 'registry-edit', 'bad-harnesses', 'ds-store', 'case-rename', 'many-files',
  'invalid-head', 'duplicate', 'hidden-skill', 'ignored-fixture', 'manifest-format', 'index-flag', 'git-identity'
]);

async function replay(scenario, steps = scenario.steps, metrics) {
  const box = sequenceFixture(scenario.unicode,scenario.gitIdentity);
  box.backups = [];
  box.halted = [];
  box.metrics = metrics || {registryNotices: 0};
  box.finalShell = scenario.shell;
  let step = null;
  const failureOf = error => {
    const redact = text => String(text).replaceAll(posix(box.base), '<sandbox>').replaceAll(box.base, '<sandbox>')
      .replaceAll(JSON.stringify(box.base).slice(1, -1), '<sandbox>');
    return {
      invariant: error.invariant || 'test', rule: error.rule || 'fixture-error', step,
      detail: redact(error.message), stack: error instanceof Violation ? undefined : redact(error.stack),
      output: redact(JSON.stringify(error.output || box.output || null))
    };
  };
  let first = null;
  try {
    for (step of steps) {
      if (step.kind === 'follow') {
        const last = box.lastInstructions;
        if (last && !box.userChanged && last.instructions.every(group => group.tip === head(box))) {
          for (const group of last.instructions) executeInstructions(box, group, step.follow, step.shell, last.output);
          if (step.follow === 'all') box.lastInstructions = null;
        }
      } else if (gitKinds.has(step.kind)) {
        mutate(box, step);
        box.userChanged = true;
      } else {
        const last = box.lastInstructions;
        await pitboxStep(box, step);
        box.userChanged = last === box.lastInstructions;
      }
    }
  } catch (error) {
    first = failureOf(error);
    // A red intermediate step must not make us replay suspect instructions during settlement.
    box.lastInstructions = null;
  }
  try {
    if (first && (!metrics || first.invariant === 'test')) return first;
    step = {kind: 'recover', id: 'final', follow: 'none'};
    let finalFailure;
    try {
      settle(box);
      await pitboxStep(box, step);
    } catch (error) { finalFailure = failureOf(error); }
    if (!finalFailure || finalFailure.invariant !== 'test') {
      const result = checkedTree(box, head(box));
      const stale = [...result.mismatches].map(value => JSON.parse(value)?.path);
      const missing = [...result.manifestPaths].filter(dir => !result.rows.has(dir));
      const detail = [...new Set([...stale, ...missing])].join(', ');
      if (detail && !invalidProjectionNotice(box.output)) {
        box.metrics.unhealedRegistry = true;
        const lag = failureOf(new Violation('b', 'registry-lag-not-healed', detail, box.output));
        if (first || finalFailure) box.metrics.lagFailure = lag;
        else finalFailure = lag;
      }
    }
    if (first && finalFailure) box.metrics.recoveryFailure = finalFailure;
    return first || finalFailure || null;
  } catch (error) {
    return first || failureOf(error);
  } finally { box.cleanup(); }
}

function largeRepair() {
  const box = fixture(true, {seedSkills: false});
  try {
    const source = path.join(box.sources, 'large');
    for (let skill = 0; skill < 10; skill++) {
      const name = 'large-' + skill;
      const notes = Object.fromEntries(Array.from({length: 200}, (_, i) =>
        [`notes/long-directory-name/fixture-note-${i}.md`, `Original ${i}\n`]));
      box.source(name, {dir: path.join(source, 'skills', name), files: notes});
    }
    const hook = path.join(box.base, 'pause-index.mjs');
    write(hook, [
      "import cp from 'node:child_process';",
      "import fs from 'node:fs';",
      "import path from 'node:path';",
      "import {syncBuiltinESMExports} from 'node:module';",
      "const original = cp.spawnSync;",
      "cp.spawnSync = (command, args, options) => {",
      "  const result = original(command, args, options);",
      "  if (command === 'git' && args.includes('update-ref') && result.status === 0) {",
      "    fs.writeFileSync(path.join(options.cwd, '.git', 'index.lock'), '');",
      "  }",
      "  return result;",
      "};",
      "syncBuiltinESMExports();"
    ].join('\n'));
    const args = ['ingest-from', source];
    const preview = raw(box, args, {timeout: 300000});
    if (!preview.ok || !preview.data?.plan_ref) throw new Error('Large fixture did not preview');
    const before = snapshot(box);
    const hookUrl = pathToFileURL(hook);
    const interrupted = raw(box, [...args, '--yes', '--expect', preview.data.plan_ref], {
      timeout: 300000, env: {NODE_OPTIONS: '--import=' + hookUrl.href}
    });
    const after = snapshot(box);
    verifyAutomatic(box, before, after, interrupted);
    checkInstructions(box, before, after, interrupted);
    const affected = new Set(changed(box, before.head, after.head));
    requireProperty(affected.size >= 2000 &&
      interrupted.warnings.some(w => w.type === 'commit-index-stale'), 'd', 'large-interruption-seam',
    String(affected.size), interrupted);
    removeTree(path.join(box.root, '.git/index.lock'));
    const file = posix(path.relative(box.root, path.join(box.skillDir('large-0'), 'notes/long-directory-name/fixture-note-0.md')));
    put(box, file, 'User staged bytes\n');
    git(box, 'add', '--', file);
    put(box, file, 'User unstaged bytes\n');
    affected.delete(file);
    const pending = snapshot(box);
    const next = apply(box, ['add', box.source('fresh-after-large')]);
    const repaired = snapshot(box);
    verifyAutomatic(box, pending, repaired, next, affected);
    const expected = tree(box, after.head);
    const unrepaired = [...affected].filter(p => !repaired.index.get(p)?.includes(expected.get(p)));
    requireProperty(!unrepaired.length, 'd', 'large-index-repair-leftover',
      `${unrepaired.length} files, starting with ${unrepaired[0]}`, next);
    requireProperty(repaired.bytes.get(file)?.equals(pending.bytes.get(file)), 'a', 'user-working-bytes-overwritten', file, next);
  } finally { box.cleanup(); }
}

afterAll(cleanupTemplates);

function setting(name, fallback, min, max) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer ${min}..${max}`);
  return value;
}

async function shrink(original, failure) {
  const same = result => result?.rule === failure.rule && result?.invariant === failure.invariant;
  let steps = failure.step?.id === 'final' ? original.steps : original.steps.filter(step => step.id <= failure.step?.id);
  let result = failure;
  let tries = 0;
  for (const candidate of [steps.slice(0, -1), steps]) {
    if (candidate.length === original.steps.length) continue;
    const next = await replay(original, candidate);
    tries++;
    if (same(next)) {steps = candidate; result = next; break;}
  }
  for (let i = 0; i < steps.length && tries < 5;) {
    const candidate = steps.filter((_, n) => n !== i);
    const next = await replay(original, candidate);
    tries++;
    if (same(next)) {steps = candidate; result = next;}
    else i++;
  }
  return {steps, ...result};
}

it('AC-A2 property: automatic history preserves user bytes, acceptable trees and recovery', async () => {
  const seed = process.env.PITBOX_PROP_SEED === undefined ? null : setting('PITBOX_PROP_SEED', 0, 0, 0xffffffff);
  const runs = seed === null ? setting('PITBOX_PROP_RUNS', 18, 1, 2000) : 1;
  const size = setting('PITBOX_PROP_STEPS', 12, 1, 100);
  const start = setting('PITBOX_PROP_START', runs > 18 ? 865000 : 18000, 0, 0xffffffff - runs);
  const failures = [];
  const reduced = new Set();
  const shard = /^(\d+)\/(\d+)$/.exec(process.env.PITBOX_PROP_SHARD || '1/1');
  const index = Number(shard?.[1]), count = Number(shard?.[2]);
  if (!(index >= 1 && count >= index && count <= runs) || (seed !== null && count !== 1)) {
    throw new Error('PITBOX_PROP_SHARD must select a valid one-based shard of the campaign');
  }
  const seeds = seed === null ? Array.from({length: runs}, (_, i) => start + i) : [seed];
  if (seed === null && runs === 18 && start === 18000) seeds.push(...directedSeeds);
  let executed = 0;
  const ledger = process.env.PITBOX_PROP_LEDGER;
  if (ledger && (!/^[\w-]+\.jsonl$/.test(ledger) || !process.env.PITBOX68_SCRATCH)) {
    throw new Error('PITBOX_PROP_LEDGER must name a JSONL file in PITBOX68_SCRATCH');
  }
  const recordRun = result => {
    if (ledger) fs.appendFileSync(path.join(process.env.PITBOX68_SCRATCH, ledger), JSON.stringify(result) + '\n');
  };
  for (let i = index - 1; i < seeds.length; i += count) {
    executed++;
    if (runs > 18 && (executed - 1) % 5 === 0) console.log('PITBOX_PROP_PROGRESS ' + executed + ' sequences, seed ' + seeds[i]);
    const generated = scenario(seeds[i], size);
    const metrics = {registryNotices: 0};
    const failure = await replay(generated, generated.steps, metrics);
    await flush();
    if (!failure) {
      recordRun({seed: generated.seed, passed: true, ...metrics});
      continue;
    }
    const key = failure.invariant + '/' + failure.rule;
    const small = reduced.has(key) || failure.invariant === 'test' ? failure : await shrink(generated, failure);
    reduced.add(key);
    const prefix = failure.step?.id === 'final' ? generated.steps : generated.steps.filter(step => step.id <= failure.step?.id);
    const recoverySteps = (metrics.recoveryFailure || metrics.lagFailure) ? prefix : undefined;
    const record = {seed: generated.seed, sequenceLength: generated.steps.length, ...metrics,
      recoverySteps, ...small, steps: small.steps || prefix};
    console.log('PITBOX_PROP_FAILURE ' + JSON.stringify(record));
    failures.push(record);
    recordRun(record);
  }
  console.log(`PITBOX_PROP_SUMMARY ${executed - failures.length}/${executed} sequences passed, up to ${size} generated steps`);
  if (failures.length) throw new Error(`${failures.length} sequences failed; first seed ${failures[0].seed}: ${failures[0].detail}`);
}, 4 * 60 * 60 * 1000);

it.runIf(process.env.PITBOX_PROP_LARGE === '1')('AC-A2 property: a 2,000-file history interruption repairs its index', () => {
  largeRepair();
}, 900000);
