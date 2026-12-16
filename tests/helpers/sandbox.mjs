// Plan 0.1.1 sandbox: drives Pitbox from outside (CLI binary, MCP server over stdio, packed tarball)
// with a scratch home, a scratch workspace and the pinned real `skills` installer.
// Nothing here imports product code; tests read state from disk after each command (plan 0.1.1 rule 7.4).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const REPO = fileURLToPath(new URL('../..', import.meta.url));
export const SOURCE_CLI = path.join(REPO, 'scripts', 'skillctl.mjs');
export const INSTALLER = path.join(REPO, 'node_modules', 'skills', 'dist', 'cli.mjs');
export const INSTALLER_VERSION = '1.11.0';
export const STATES = JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'fixtures', '68-states.json'), 'utf8'));
const scratchRoot = () => fs.realpathSync.native(process.env.PITBOX68_SCRATCH || os.tmpdir());
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

// Forwards `npx --prefix <dir> skills@<pin> add ...` to the pinned installer from node_modules (npm ci, offline).
const SHIM = `const a=process.argv.slice(2);let i=0;while(i<a.length&&a[i].startsWith('--')){i+=a[i]==='--prefix'?2:1;}
if(a[i]!=='skills@${INSTALLER_VERSION}'){console.error('pinned installer expected, got '+a[i]);process.exit(2);}
const r=require('node:child_process').spawnSync(process.execPath,[process.env.PITBOX68_INSTALLER,...a.slice(i+1)],
  {env:process.env,stdio:'inherit'});
process.exit(r.status??1);`;

// Node 24 on Windows: fs.rmSync silently leaves, and fs.cpSync crashes on or mis-encodes, paths with a character such
// as `Ä` (probe in evidence/T0.md). The helper therefore deletes with per-entry calls and checks the result.
export function removeTree(target) {
  const st = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isDirectory() && !st.isSymbolicLink()) {
    for (const name of fs.readdirSync(target)) removeTree(path.join(target, name));
    fs.rmdirSync(target);
  } else {
    try {
      fs.unlinkSync(target);
    } catch (error) {
      if (error.code !== 'EPERM') throw error;
      fs.chmodSync(target, 0o666);
      fs.unlinkSync(target);
    }
  }
  if (fs.lstatSync(target, { throwIfNoEntry: false })) throw new Error(`removeTree: ${target} still exists`);
}

/** Copies a tree with per-entry calls (no fs.cpSync, see removeTree). */
export function copyTree(from, to) {
  const st = fs.lstatSync(from);
  if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), to, process.platform === 'win32' ? 'junction' : 'dir');
  else if (st.isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from)) copyTree(path.join(from, name), path.join(to, name));
  } else fs.copyFileSync(from, to);
}

// One packed product per test run: `npm pack --ignore-scripts` into the scratch folder, extracted next to it.
// PITBOX68_TARBALL points at a prebuilt tarball (the release gate passes the one with the built UI).
// The acceptance config packs once in its global setup (fresh=true); workers then reuse ready.json.
export function packedPackage({ fresh = false } = {}) {
  const dir = path.join(scratchRoot(), 'pitbox68-pack');
  const ready = path.join(dir, 'ready.json');
  if (!fresh && fs.existsSync(ready)) return JSON.parse(fs.readFileSync(ready, 'utf8'));
  removeTree(dir);
  fs.mkdirSync(dir, { recursive: true });
  let tarball = process.env.PITBOX68_TARBALL;
  if (!tarball) {
    const npm =
      process.env.npm_execpath && /npm-cli\.js$/.test(process.env.npm_execpath)
        ? process.env.npm_execpath
        : path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const packed = spawnSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', dir], {
      cwd: REPO,
      encoding: 'utf8',
      timeout: 180000
    });
    if (packed.status !== 0) throw new Error('npm pack failed: ' + packed.stderr);
    tarball = path.join(dir, JSON.parse(packed.stdout)[0].filename);
  }
  // Relative names: GNU tar on Windows reads `C:` in an archive path as a remote host.
  const extract = spawnSync('tar', ['-xzf', path.relative(dir, tarball)], { cwd: dir, encoding: 'utf8', timeout: 120000 });
  if (extract.status !== 0) throw new Error('tar failed: ' + extract.stderr);
  const pkg = path.join(dir, 'package');
  // Runtime dependencies come from the lockfile install of this checkout; no network.
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(pkg, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const info = { tarball, pkg, cli: path.join(pkg, 'scripts', 'skillctl.mjs'), mcp: path.join(pkg, 'scripts', 'mcp-server.mjs') };
  fs.writeFileSync(ready, JSON.stringify(info));
  return info;
}

function pathWithoutGit() {
  const sep = path.delimiter;
  return (process.env.PATH || '')
    .split(sep)
    .filter(dir => dir && !['git', 'git.exe'].some(bin => fs.existsSync(path.join(dir, bin))))
    .join(sep);
}

/**
 * createSandbox({packed, init, git, gitIdentity, name})
 * packed: run the CLI and MCP server from the packed tarball (journeys) instead of the checkout.
 * init: run `pitbox init --yes` into `root` (default true). git: false hides Git from PATH.
 * Git runs with `core.autocrlf = true` (the Git for Windows default) and without the system config,
 * and rewrites https://github.com/ to local mirrors (sb.githubMirror), so no test needs the network.
 * unicode: home, workspace, project and sources (so every agent folder) sit under `ws \u00c4 b` (J-5, plan 0.1.1 job P).
 */
export const UNICODE_SEGMENT = 'ws \u00c4 b';
export function createSandbox({ packed = false, init = true, git = true, gitIdentity = true, name = 'sbx', unicode = false } = {}) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(scratchRoot(), `pitbox68-${name}-`)));
  const user = unicode ? path.join(base, UNICODE_SEGMENT) : base;
  const home = path.join(user, 'home'),
    root = path.join(user, 'workspace'),
    project = path.join(user, 'project');
  const tools = path.join(base, 'tools'),
    sources = path.join(user, 'sources'),
    mirror = path.join(base, 'mirror');
  for (const dir of [home, project, tools, sources, mirror]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(tools, 'npx-cli.js'), SHIM);
  const gitconfig = path.join(base, 'gitconfig');
  const mirrorUrl = 'file:///' + mirror.split(path.sep).join('/').replace(/^\/+/, '') + '/';
  fs.writeFileSync(
    gitconfig,
    [
      ...(gitIdentity ? ['[user]', '\tname = Sandbox Owner', '\temail = owner@example.invalid'] : []),
      '[init]',
      '\tdefaultBranch = main',
      '[core]',
      '\tautocrlf = true',
      `[url "${mirrorUrl}"]`,
      '\tinsteadOf = https://github.com/',
      ''
    ].join('\n')
  );
  const product = packed ? packedPackage() : { cli: SOURCE_CLI, mcp: path.join(REPO, 'scripts', 'mcp-server.mjs') };
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    PITBOX_ROOT: root,
    PITBOX_CONFIG_DIR: path.join(home, '.config', 'pitbox'),
    XDG_CONFIG_HOME: path.join(home, '.config'),
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    // The pinned installer also writes into Hermes Agent's folder; keep it inside the scratch home.
    HERMES_HOME: path.join(home, '.hermes'),
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: '1',
    PITBOX_DEBUG: '1',
    PITBOX_NPM_CLI_DIR: tools,
    PITBOX68_INSTALLER: INSTALLER,
    npm_config_offline: 'true',
    npm_config_cache: path.join(base, 'npm-cache'),
    DISABLE_TELEMETRY: '1',
    DO_NOT_TRACK: '1',
    NO_COLOR: '1'
  };
  for (const key of [
    'GIT_AUTHOR_NAME',
    'GIT_AUTHOR_EMAIL',
    'GIT_COMMITTER_NAME',
    'GIT_COMMITTER_EMAIL',
    'EMAIL',
    'SKILLS_CLI_SPEC',
    'PITBOX_ACTOR',
    'CI'
  ])
    delete env[key];
  if (!git) env.PATH = pathWithoutGit();
  // A user like `J\u00f6rg` has TEMP under the non-ASCII home too.
  if (unicode) {
    const temp = path.join(home, 'AppData', 'Local', 'Temp');
    fs.mkdirSync(temp, { recursive: true });
    Object.assign(env, { TMP: temp, TEMP: temp, TMPDIR: temp });
  }

  // Raw run: never throws, returns status, streams and the parsed envelope when --json was asked for.
  const exec = (args, { cwd = base, input, env: extra, json = true, timeout = 120000 } = {}) => {
    const argv = json && !args.includes('--json') && !args.includes('--brief') ? [...args, '--json'] : args;
    const r = spawnSync(process.execPath, [product.cli, ...argv], {
      cwd,
      env: { ...env, ...extra },
      input,
      encoding: 'utf8',
      timeout,
      maxBuffer: 64 * 1024 * 1024
    });
    let out = null;
    try {
      out = JSON.parse(r.stdout);
    } catch {}
    return {
      status: r.status,
      stdout: r.stdout || '',
      stderr: r.stderr || '',
      json: out,
      text: (r.stdout || '') + (r.stderr || ''),
      error: r.error
    };
  };
  // Async start, for concurrency tests that need several writers at once.
  const start = (args, { cwd = base, extra } = {}) =>
    new Promise(resolve => {
      const child = spawn(process.execPath, [product.cli, ...args, '--json'], { cwd, env: { ...env, ...extra } });
      let stdout = '',
        stderr = '';
      const began = Date.now();
      child.stdout.on('data', d => {
        stdout += d;
      });
      child.stderr.on('data', d => {
        stderr += d;
      });
      child.on('close', status => {
        let out = null;
        try {
          out = JSON.parse(stdout);
        } catch {}
        resolve({ status, stdout, stderr, json: out, ms: Date.now() - began });
      });
    });
  const sb = { base, user, home, root, project, sources, mirror, env, product, exec, start };
  sb.run = (args, opts) => {
    const r = exec(args, opts);
    if (r.status !== 0 || !r.json?.ok)
      throw new Error(`pitbox ${args.join(' ')} failed (${r.status}): ${r.stdout.slice(0, 2000)}${r.stderr.slice(0, 1000)}`);
    return r.json;
  };
  // Preview, then apply the reviewed plan (native Skill flow: preview, then apply).
  sb.apply = (args, opts = {}) => {
    const preview = sb.run(args, opts);
    const ref = preview.data?.plan_ref;
    return sb.run([...args, '--yes', ...(ref ? ['--expect', ref] : [])], opts);
  };
  sb.applyRaw = (args, opts = {}) => {
    const preview = exec(args, opts);
    const ref = preview.json?.data?.plan_ref;
    return exec([...args, '--yes', ...(ref ? ['--expect', ref] : [])], opts);
  };
  sb.mcp = (messages, { client = 'claude-code', extra } = {}) => {
    const init = {
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: client, version: '1' } }
    };
    const lines = [init, ...messages].map((m, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, ...m })).join('\n') + '\n';
    const r = spawnSync(process.execPath, [product.mcp], {
      cwd: base,
      env: { ...env, ...extra },
      input: lines,
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: 64 * 1024 * 1024
    });
    if (r.status !== 0 && !r.stdout) throw new Error('MCP server failed: ' + r.stderr);
    return r.stdout
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line))
      .slice(1);
  };
  sb.tool = (name, args = {}, opts) => {
    const [reply] = sb.mcp([{ method: 'tools/call', params: { name, arguments: args } }], opts);
    if (reply.error) return { error: reply.error };
    const text = reply.result?.content?.[0]?.text;
    try {
      return JSON.parse(text);
    } catch {
      return { text, isError: reply.result?.isError };
    }
  };
  // A local Skill source folder; files maps relative path -> content. Every fixture carries one LF and one CRLF file,
  // so a restore that rewrites line endings fails the byte comparison.
  sb.source = (
    skill,
    {
      description = `Sandbox Skill ${skill} for plan 0.1.1 acceptance tests.`,
      body = 'Follow these sandbox instructions.\n',
      files = {},
      dir
    } = {}
  ) => {
    const folder = dir || path.join(sources, skill);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: ${skill}\ndescription: ${description}\n---\n# ${skill}\n${body}`);
    const all = { 'notes/lf.md': 'Line one.\nLine two.\n', 'notes/crlf.md': 'Line one.\r\nLine two.\r\n', ...files };
    for (const [rel, content] of Object.entries(all)) {
      fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true });
      fs.writeFileSync(path.join(folder, rel), content);
    }
    return folder;
  };
  // A GitHub source `owner/repo` served offline from a local bare repository (Git url.insteadOf).
  // skills maps Skill name -> sb.source options; each Skill sits under skills/<name>, or under opts.path in the repository.
  sb.githubMirror = (ownerRepo, skills) => {
    const work = path.join(base, 'mirror-work', ownerRepo);
    for (const [skill, opts] of Object.entries(skills)) {
      sb.source(skill, { ...opts, dir: path.join(work, opts.path || path.join('skills', skill)) });
    }
    const g = (args, cwd) => {
      const r = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, env, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    };
    g(['init', '-q'], work);
    g(['add', '-A'], work);
    g(['-c', 'user.name=m', '-c', 'user.email=m@example.invalid', 'commit', '-qm', 'mirror'], work);
    for (const suffix of ['', '.git']) g(['clone', '-q', '--bare', work, path.join(mirror, ownerRepo + suffix)], base);
    return ownerRepo;
  };
  // Stage, activate and install one local Skill (the 0.1.0 two-step flow, independent of AC-D4).
  sb.addInstalled = (skill, targets = 'claude-code', opts = {}) => sb.apply(['add', sb.source(skill, opts), '--install', targets]);
  sb.target = id => ({ 'claude-code': path.join(home, '.claude', 'skills'), agents: path.join(home, '.agents', 'skills') })[id];
  sb.installed = (id, skill) => path.join(sb.target(id), skill);
  sb.lockFile = () => path.join(home, '.agents', '.skill-lock.json');
  sb.readLock = () => {
    try {
      return JSON.parse(fs.readFileSync(sb.lockFile(), 'utf8'));
    } catch {
      return { skills: {} };
    }
  };
  sb.skillDir = skill => {
    for (const stage of ['active', 'inbox', 'deprecated']) {
      const stageDir = path.join(root, 'skills', stage);
      if (!fs.existsSync(stageDir)) continue;
      for (const category of fs.readdirSync(stageDir)) {
        const dir = path.join(stageDir, category, skill);
        if (fs.existsSync(path.join(dir, 'SKILL.md'))) return dir;
      }
    }
    return null;
  };
  sb.git = (args, cwd = root) => spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  sb.ops = () => {
    try {
      return fs
        .readFileSync(path.join(root, 'registry', 'operations.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(l => JSON.parse(l));
    } catch {
      return [];
    }
  };
  sb.cleanup = () => {
    if (!process.env.PITBOX68_KEEP) removeTree(base);
  };
  if (init) {
    // init writes the workspace at an explicit path so this sandbox does not depend on AC-A5.
    const r = exec(['init', root, '--yes']);
    if (r.status !== 0) throw new Error('sandbox init failed: ' + r.text.slice(0, 2000));
  }
  return sb;
}

// ---- restorability (plan 0.1.1 statement 1, AC-A3, AC-A4, AC-A8) ----

function readTree(target) {
  const st = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!st) return null;
  const entries = new Map();
  const walk = (abs, rel) => {
    const s = fs.lstatSync(abs);
    if (s.isSymbolicLink()) entries.set(rel, { type: 'symlink', link: fs.readlinkSync(abs) });
    else if (s.isDirectory()) {
      entries.set(rel, { type: 'dir' });
      for (const name of fs.readdirSync(abs).sort()) walk(path.join(abs, name), rel ? rel + '/' + name : name);
    } else entries.set(rel, { type: 'file', bytes: fs.readFileSync(abs) });
  };
  walk(target, '');
  return entries;
}

/** Capture tree, file types and raw bytes of each path before a command. Absent paths are recorded as absent. */
export function captureOrigins(paths) {
  return paths.map(p => ({ path: path.resolve(p), tree: readTree(path.resolve(p)) }));
}

const digest = e => (e.bytes ? createHash('sha256').update(e.bytes).digest('hex') : e.link || '');
const treeText = (where, tree) =>
  !tree ? `${where}: absent` : [...tree].map(([rel, e]) => `${where}/${rel}:${e.type}:${digest(e)}`).join('\n');

/** True when the tree at dir now equals the captured origin (tree, file types, raw bytes). */
export function sameTree(dir, origins) {
  const want = origins.find(o => same(o.path, path.resolve(dir)));
  return treeText(path.resolve(dir), want?.tree ?? null) === treeText(path.resolve(dir), readTree(path.resolve(dir)));
}

/** Comparable digest of the current state of paths (Maps do not survive JSON.stringify). */
export function fingerprint(paths) {
  return captureOrigins(paths)
    .map(o => treeText(o.path, o.tree))
    .join('\n');
}

/**
 * Restore-step contract (plan 0.1.1 statement 1): `data.restore[]`, for a batch `data.items[].restore[]`, entries
 *   {origin, backup | commit, command}
 * `command` is mandatory and is exactly one of
 *   pitbox restore <backup> ...      executed through the sandbox CLI (preview, then --yes --expect when it returns a plan)
 *   git -C <workspace> ...           executed with spawn, no shell
 * Any other command form fails. Relative origins resolve against the workspace root.
 */
export function findRestoreSteps(envelope) {
  const data = envelope?.data || {};
  const lists = [data.restore, ...(Array.isArray(data.items) ? data.items.map(item => item?.restore) : [])];
  return lists
    .filter(Array.isArray)
    .flat()
    .filter(step => step && typeof step.origin === 'string');
}

/** Splits a printed command line into argv; double and single quotes group, no other shell syntax is accepted. */
export function commandArgv(command) {
  if (typeof command !== 'string' || !command.trim()) throw new Error('restore step has no command');
  if (/[;&|<>`$]/.test(command.replace(/"[^"]*"|'[^']*'/g, ''))) throw new Error(`restore command uses shell syntax: ${command}`);
  return command.match(/"[^"]*"|'[^']*'|\S+/g).map(a => a.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1'));
}

function runCommand(step, ctx) {
  const argv = commandArgv(step.command);
  if (argv[0] === 'pitbox' && argv[1] === 'restore') {
    if (!ctx.exec) throw new Error('a pitbox restore step needs the sandbox CLI');
    const args = argv.slice(1).filter(a => a !== '--json');
    let r = ctx.exec(args);
    const ref = r.json?.data?.plan_ref;
    if (r.status === 0 && ref && !args.includes('--yes')) r = ctx.exec([...args, '--yes', '--expect', ref]);
    if (r.status !== 0) throw new Error(`printed command failed: ${step.command}: ${r.text.slice(0, 300)}`);
    return;
  }
  if (argv[0] === 'git' && argv[1] === '-C' && argv.length > 3) {
    const r = spawnSync('git', argv.slice(1), { env: ctx.env || process.env, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`printed command failed: ${step.command}: ${r.stderr.slice(0, 300)}`);
    return;
  }
  throw new Error(`restore command is neither "pitbox restore" nor "git -C <workspace>": ${step.command}`);
}

function compareTrees(expected, actual, where) {
  if (!actual) throw new Error(`${where}: nothing restored`);
  const missing = [...expected.keys()].filter(k => !actual.has(k)),
    extra = [...actual.keys()].filter(k => !expected.has(k));
  if (missing.length || extra.length)
    throw new Error(`${where}: restored tree differs; missing [${missing.join(', ')}], extra [${extra.join(', ')}]`);
  for (const [rel, want] of expected) {
    const got = actual.get(rel);
    if (got.type !== want.type) throw new Error(`${where}/${rel}: type ${got.type}, expected ${want.type}`);
    if (want.type === 'file' && !want.bytes.equals(got.bytes)) throw new Error(`${where}/${rel}: bytes differ after restore`);
    if (want.type === 'symlink' && want.link !== got.link) throw new Error(`${where}/${rel}: link target differs after restore`);
  }
}

/**
 * For each captured origin the command changed, execute every printed restore step for it into an empty target
 * (whatever sits at the path now is moved aside) and compare tree, file types and raw bytes; the state after the
 * command is put back each time. Origins the command left unchanged need no step; if none changed, the check fails,
 * so a row cannot pass vacuously. ctx: the sandbox (root, env, exec) or {root, env, exec} for self-checks.
 */
// The after-state is parked outside the workspace and the agent folders (sb.base, or the scratch root for self-checks),
// so no stray sibling with the same Skill name exists while the printed command runs.
let asideCount = 0;
function removeEmptyAside(aside) {
  const dir = path.dirname(aside);
  try {
    if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  } catch {}
}
function asidePath(ctx, origin) {
  const dir = path.join(ctx.base || scratchRoot(), '.pitbox68-aside');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${process.pid}-${++asideCount}-${path.basename(origin)}`);
}

export function assertRestorable(origins, envelope, ctx = {}, { inPlace = false } = {}) {
  const root = ctx.root || '';
  const steps = findRestoreSteps(envelope);
  const changed = origins.filter(o => o.tree && treeText(o.path, o.tree) !== treeText(o.path, readTree(o.path)));
  if (!changed.length) throw new Error('the command changed none of the captured origins');
  for (const origin of changed) {
    // The empty-target assertion already checks the printed command when the origin was deleted.
    if (inPlace && !fs.existsSync(origin.path)) continue;
    const mine = steps.filter(s => same(path.resolve(root, s.origin), origin.path));
    if (!mine.length) throw new Error(`no restore step printed for ${origin.path} (steps: ${JSON.stringify(steps).slice(0, 600)})`);
    if (inPlace) {
      for (const step of mine) {
        runCommand(step, ctx);
        compareTrees(origin.tree, readTree(origin.path), origin.path);
      }
      continue;
    }
    for (const step of mine) {
      const aside = asidePath(ctx, origin.path);
      const present = fs.existsSync(origin.path);
      if (present) fs.renameSync(origin.path, aside);
      try {
        runCommand(step, ctx);
        compareTrees(origin.tree, readTree(origin.path), origin.path);
      } finally {
        removeTree(origin.path);
        if (present) fs.renameSync(aside, origin.path);
        removeEmptyAside(aside);
      }
    }
  }
  return steps;
}

/** Text form: move every captured origin aside, run every printed command, then each origin must hold its bytes again. */
export function assertRestorableFromText(origins, commands, ctx = {}) {
  if (!commands.length) throw new Error('the text output prints no restore command');
  const held = origins.filter(o => o.tree);
  const moved = held.map(o => {
    const aside = asidePath(ctx, o.path);
    const present = fs.existsSync(o.path);
    if (present) fs.renameSync(o.path, aside);
    return { o, aside, present };
  });
  try {
    for (const command of commands) runCommand({ command }, ctx);
    for (const { o } of moved) compareTrees(o.tree, readTree(o.path), o.path);
  } finally {
    for (const { o, aside, present } of moved) {
      removeTree(o.path);
      if (present) fs.renameSync(aside, o.path);
      removeEmptyAside(aside);
    }
  }
}

// ---- installation states (tests/fixtures/68-states.json) ----

export function stateSource(sb) {
  const dir = sb.source(STATES.skill, { description: 'State probe Skill for plan 0.1.1 installation-state fixtures.' });
  return rewriteVersion(dir, STATES.version, true);
}

function rewriteVersion(dir, version, initial = false) {
  const file = path.join(dir, 'SKILL.md');
  let text = fs.readFileSync(file, 'utf8');
  text = initial
    ? text.replace(/^---\n/, `---\nmetadata:\n  version: ${version}\n`)
    : text.replace(/^(\s+version:\s*)["']?[\w.-]+["']?$/m, `$1${version}`);
  fs.writeFileSync(file, text);
  const manifest = path.join(dir, 'skill.yaml');
  if (fs.existsSync(manifest)) {
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace(/^version:.*$/m, `version: ${version}`));
  }
  return dir;
}

/** Bring the installed copy of the state probe into one fixture state. */
export function applyState(sb, state, target = STATES.target) {
  const dir = sb.installed(target, STATES.skill);
  const m = state.mutate;
  if (!m) return dir;
  if (m.installed_version) rewriteVersion(dir, m.installed_version);
  if (m.append) fs.appendFileSync(path.join(dir, 'SKILL.md'), m.append);
  if (m.delete) removeTree(dir);
  if (m.replace_skill_md) fs.writeFileSync(path.join(dir, 'SKILL.md'), m.replace_skill_md);
  return dir;
}

/** Raise the workspace version of a Skill and change its body, so validation accepts the edit (no Pitbox command). */
export function bumpWorkspace(sb, name, line) {
  for (const file of ['SKILL.md', 'skill.yaml']) {
    const f = path.join(sb.skillDir(name), file);
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/(version:\s*"?)0\.1\.0/, '$10.1.1') + (file === 'SKILL.md' ? line : ''));
  }
}

export const acId = title => title.match(/^(AC-[A-Z]\d+|J-\d)\b/)?.[1] || null;
