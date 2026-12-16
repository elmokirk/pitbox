import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {expect, it} from 'vitest';
import {cli, writeSkill} from '../fixtures/isolated-cli.mjs';
import {buildZip} from '../fixtures/zip.mjs';
import {addDirectory, callCli, golden, hex, json, read, tool, workspace, yaml} from './fixture.mjs';
import {normalizeInput} from '../../scripts/lib/input-normalizer.mjs';
import {recordReviewed} from '../fixtures/reviewed.mjs';

const provenance = golden('provenance');

function intakeProvenance(f, name = 'sample-skill') {
  const entry = yaml(f, 'ingest/ledger.yaml').entries.find(item => item.candidate_name === name);
  const promoted = entry.promoted_to + '/skill.yaml';
  return yaml(f, fs.existsSync(path.join(f.root, promoted)) ? promoted : promoted.replace('skills/inbox/', 'skills/active/')).provenance_meta;
}

it('preserves the local intake origin and existing provenance names', () => {
  const f = workspace();
  addDirectory(f);
  const meta = intakeProvenance(f);
  expect(meta).toMatchObject({origin: 'directory', layer: 'external', origin_ref: '', ingested_at: expect.any(String)});
  expect(Object.keys(provenance.origin)).toContain(meta.origin);
  const fields = ['origin', 'layer', 'origin_ref', 'ingested_at'];
  expect(fields.every(key => provenance.existingKeys.includes(key))).toBe(true);
});

// Linux Node 24 with four workers on one CPU took 101.4 s. Double the rounded-up measurement.
it('records GitHub and npx GitHub intake using the same origin and pre-prefix coordinates', () => {
  const f = workspace();
  const upstream = path.join(f.base, 'upstream');
  const url = 'https://github.com/example/skills';
  writeSkill(path.join(upstream, 'sample-one'), 'sample-one');
  writeSkill(path.join(upstream, 'sample-two'), 'sample-two');
  const readme = path.join(upstream, 'README.md');
  fs.writeFileSync(readme, 'Synthetic source');
  const git = args => {
    const result = spawnSync('git', args, {cwd: upstream, env: f.env, encoding: 'utf8', timeout: 10000});
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  const commit = (message, flags = []) => git(['-c', 'user.name=Example', '-c', 'user.email=fixture@example.org', 'commit', ...flags, '-m', message]);
  git(['init']);
  const changedAt = '2025-01-01T12:00:00.000Z';
  f.env.GIT_COMMITTER_DATE = changedAt;
  git(['add', '.']);
  commit('Synthetic source');
  f.env.GIT_COMMITTER_DATE = '2025-02-01T12:00:00Z';
  fs.writeFileSync(readme, 'Unrelated change');
  commit('Unrelated', ['-a']);
  const head = git(['rev-parse', 'HEAD']);
  Object.assign(f.env, {
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'url.' + pathToFileURL(upstream).href + '.insteadOf',
    GIT_CONFIG_VALUE_0: url, GIT_ALLOW_PROTOCOL: 'file'
  });
  f.apply(['add', url, '--skill', 'sample-one', '--rename', 'local-one']);
  f.apply(['add', 'npx skills add example/skills -s sample-two']);
  for (const name of ['sample-one', 'sample-two']) {
    const meta = intakeProvenance(f, name === 'sample-one' ? 'local-one' : name);
    expectCapture(meta, {origin: 'github', name, upstreamPath: name, ref: head, changedAt, owner: 'example'});
  }
  const before = intakeProvenance(f, 'local-one');
  f.apply(['activate', 'local-one']);
  const updatedAt = '2025-03-01T12:00:00.000Z';
  f.env.GIT_COMMITTER_DATE = updatedAt;
  fs.appendFileSync(path.join(upstream, 'sample-one/SKILL.md'), '\nReviewed change.\n');
  commit('Update Skill', ['-a']);
  const args = ['update', '--all', '--no-sync', '--force'];
  const preview = f.run([...args, '--check']);
  f.run([...args, '--yes', '--expect', preview.data.plan_ref]);
  const updated = intakeProvenance(f, 'local-one');
  expectCapture(updated, {origin: 'github', name: 'sample-one', upstreamPath: 'sample-one', ref: git(['rev-parse', 'HEAD']),
    changedAt: updatedAt, owner: 'example'});
  expect(updated.ingested_at).toBe(before.ingested_at);
  expect(updated.source_digest).not.toEqual(before.source_digest);
  expect(updated.reviewed.scan_fingerprint).not.toBe(before.reviewed.scan_fingerprint);
  expect(updated.origin_url).toBe(url);

  for (const [index, [, padding]] of urlPadding.entries()) {
    const source = padUrl(url + '?access_token=SYNTHETIC#fragment', padding);
    const name = 'sanitized-' + index;
    expect(normalizeInput(source).url).toBe(url);
    const intake = index === 1
      ? ['ingest-from', '-s', 'sample-one', source, '--rename', name]
      : ['add', '--skill=sample-one', source, '--rename', name];
    applyCleanPreview(f, intake, url, {checkRetry:true});
    expect(intakeProvenance(f, name).origin_url).toBe(url);
    fs.appendFileSync(path.join(upstream, 'sample-two/SKILL.md'), '\nSource edit ' + index + '.\n');
    commit('Source edit', ['-a']);
    const from = index === 0 ? ['--from=' + source] : ['--from', source];
    applyCleanPreview(f, ['update', 'sample-two', ...from, '--force', '--no-sync'], url, {checkRetry:true});
    expect(intakeProvenance(f, 'sample-two')).toMatchObject({origin_url: url, origin_ref: git(['rev-parse', 'HEAD'])});
  }
}, 2 * 102_000);

const urlPadding = [['space', ' '], ['tab', '\t'], ['newline', '\n'], ['non-breaking space', '\u00a0']];
const padUrl = (url, padding) => padding + url + padding;

function cleanCliOutput(f, args, status) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: f.base, env: f.env, encoding: 'utf8', timeout: 20000
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(status);
  const output = result.stdout + result.stderr;
  expect.soft(/SYNTHETIC|#fragment/.test(output)).toBe(false);
  return result;
}

function applyCleanPreview(f, args, url, {checkRetry = false} = {}) {
  const preview = checkRetry ? JSON.parse(cleanCliOutput(f, [...args, '--json'], 0).stdout) : callCli(f, args);
  if (args[0] === 'provenance') expect.soft(preview.plan[0].fields.url).toBe(url);
  else if (args[0] === 'update') expect.soft(preview.plan[0].source).toBe(url);
  else expect.soft(preview.plan[0].type).toBe('stage');
  expect.soft(JSON.stringify(preview)).not.toMatch(/SYNTHETIC|#fragment/);
  if (checkRetry) {
    const text = cleanCliOutput(f, args, 0);
    const next = text.stdout.split(/\r?\n/).find(line => line.startsWith('Next: '));
    expect.soft(next).toContain(url);
    expect.soft(next).toContain('--yes --expect ' + preview.data.plan_ref);
    const stale = [...args, '--yes', '--expect', '0'.repeat(64)];
    expect.soft(cleanCliOutput(f, stale, 1).stderr).toContain('request a fresh preview');
    const failure = JSON.parse(cleanCliOutput(f, [...stale, '--json'], 1).stdout);
    expect.soft(failure.errors[0].message).toContain('request a fresh preview');
    if (['add', 'ingest-from'].includes(args[0])) expect.soft(failure.command).toBe(args[0] + ' ' + url);
  }
  callCli(f, [...args, '--yes', '--expect', preview.data.plan_ref]);
}

it.each(urlPadding)(
  'sanitizes preview and saved manual provenance with surrounding %s', (_label, padding) => {
    const f = workspace();
    addDirectory(f);
    const url = 'https://github.com/example/skills/tree/main/sample-skill';
    const input = padUrl(url + ' ?token=SYNTHETIC#fragment', padding);
    const option = padding === ' ' ? ['--url=' + input] : ['--url', input];
    applyCleanPreview(f, ['provenance', 'set', 'sample-skill', ...option], url, {checkRetry:true});
    expect.soft(intakeProvenance(f).origin_url).toBe(url);
  }
);

it.each(urlPadding)('refuses unsafe origins with surrounding %s on intake, update and manual edits', (_label, padding) => {
  const f = workspace();
  addDirectory(f);
  const original = intakeProvenance(f);
  const ledger = yaml(f, 'ingest/ledger.yaml');
  const url = new URL('https://github.com/example/skills');
  url.username = 'user';
  url.password = 'SYNTHETIC';
  const inputs = [
    [url.href + '?token=SYNTHETIC#fragment', 'url-credentials'],
    ['https://github.com/exa' + (padding === ' ' || padding === '\u00a0' ? '\u007f' : padding) + 'mple/skills?token=SYNTHETIC', 'url-other'],
    ['ssh://github.com/example/skills?token=SYNTHETIC#fragment', 'url-credentials']
  ];
  for (const [input, code] of inputs) {
    const source = padUrl(input, padding);
    for (const args of [
      ['add', source], ['update', 'sample-skill', '--from', source], ['provenance', 'set', 'sample-skill', '--url', source]
    ]) {
      for (const apply of [[], ['--yes']]) {
        const run = spawnSync(process.execPath, [cli, ...args, ...apply, '--json'], {
          cwd: f.base, env: f.env, encoding: 'utf8', timeout: 20000
        });
        expect.soft(run.status).toBe(1);
        expect.soft(run.stdout + run.stderr).not.toMatch(/SYNTHETIC|#fragment/);
        expect.soft(JSON.parse(run.stdout).errors[0]).toMatchObject({
          code, message: expect.any(String), hint: expect.any(String)
        });
      }
    }
  }
  if (padding === ' ') {
    const npx = callCli(f, ['add', 'npx skills add ' + url.href], 1);
    expect(npx.errors[0].code).toBe('url-credentials');
    expect(JSON.stringify(npx)).not.toContain('SYNTHETIC');
  }
  expect(intakeProvenance(f)).toEqual(original);
  expect(yaml(f, 'ingest/ledger.yaml')).toEqual(ledger);
  expect(golden('error-codes')).toContain('url-credentials');
}, 60000);

it('preserves local intake and ledger updates for paths with literal URL delimiters', () => {
  const f = workspace();
  const source = path.join(f.base, 'local#source');
  writeSkill(source, 'sample-skill');
  f.apply(['add', source]);
  const originUrl = pathToFileURL(source).href;
  expect(intakeProvenance(f).origin_url).toBe(originUrl);
  fs.appendFileSync(path.join(source, 'SKILL.md'), '\nLocal update.\n');
  f.apply(['update', 'sample-skill', '--no-sync', '--force']);
  const entry = yaml(f, 'ingest/ledger.yaml').entries.find(item => item.candidate_name === 'sample-skill');
  expect(fs.readFileSync(path.join(f.root, entry.promoted_to, 'SKILL.md'), 'utf8')).toContain('Local update.');
});

it('checks the existing origin before rewriting provenance without a new URL', () => {
  const f = workspace();
  addDirectory(f);
  const entry = yaml(f, 'ingest/ledger.yaml').entries.find(item => item.candidate_name === 'sample-skill');
  const manifestPath = path.join(f.root, entry.promoted_to, 'skill.yaml');
  const url = new URL('https://github.com/example/skills');
  url.username = 'user';
  url.password = 'SYNTHETIC';
  const manifest = fs.readFileSync(manifestPath, 'utf8').replace(
    /^ {2}origin_url: .*$/m, '  origin_url: ' + JSON.stringify(padUrl(url.href, '\u00a0'))
  );
  fs.writeFileSync(manifestPath, manifest);
  const args = ['provenance', 'set', 'sample-skill', '--ref', 'main'];
  const rejected = callCli(f, args, 1);
  expect(rejected.errors[0].code).toBe('url-credentials');
  expect(JSON.stringify(rejected)).not.toContain('SYNTHETIC');
  expect(fs.readFileSync(manifestPath, 'utf8')).toBe(manifest);
  url.username = '';
  url.password = '';
  applyCleanPreview(f, [...args, '--url', url.href], url.href);
  expect(intakeProvenance(f)).toMatchObject({origin_url: url.href, origin_ref: 'main'});
});

it('stores an existing local provenance source containing a hash as an encoded file URL', () => {
  const f = workspace();
  addDirectory(f);
  const source = path.join(f.base, 'local#source');
  writeSkill(source, 'sample-skill');
  const args = ['provenance', 'set', 'sample-skill', '--url'];
  const url = pathToFileURL(source).href;
  applyCleanPreview(f, [...args, ' ' + source + ' '], url);
  expect(intakeProvenance(f).origin_url).toBe(url);
  expect(callCli(f, [...args, source + '-missing'], 1).errors[0].code).toBe('url-credentials');
  expect(intakeProvenance(f).origin_url).toBe(url);
});

it('preserves the origin values emitted by archive, adoption and proposal intake', () => {
  const f = workspace();
  const archive = path.join(f.base, 'archive-skill.zip');
  fs.writeFileSync(archive, buildZip([{name: 'SKILL.md', data: '---\nname: archive-skill\ndescription: Synthetic archive\n---\n'}]));
  f.apply(['add', archive]);
  const installed = path.join(f.home, '.agents/skills/adopted-skill');
  writeSkill(installed, 'adopted-skill');
  f.apply(['adopt', '--path', installed]);
  const proposal = tool(f, 'propose_skill', {
    agent: 'example', name: 'draft-skill', description: 'Synthetic proposal',
    files: [{path: 'SKILL.md', content: '---\nname: draft-skill\ndescription: Synthetic proposal\n---\n'}]
  });
  expect(proposal.queued).toBe(true);
  f.apply(['requests', 'approve', proposal.request_id]);
  for (const [name, origin] of [['archive-skill', 'zip'], ['adopted-skill', 'harness-adoption'], ['draft-skill', 'agent-proposal']]) {
    expectCapture(intakeProvenance(f, name), {origin, name});
    expect(Object.keys(provenance.origin)).toContain(origin);
  }
});

it('captures additive provenance from directory intake', () => {
  const f = workspace();
  addDirectory(f);
  const meta = intakeProvenance(f);
  expect(Object.keys(meta)).toEqual(expect.arrayContaining(Object.keys(provenance.intake)));
  expect(meta).toMatchObject({
    origin: 'directory', upstream_name: 'sample-skill', upstream_path: '.',
    declared_author: null, source_owner: null, changed_at: null, prefix: null,
    source_digest: {algorithm: provenance.intake.source_digest.algorithm, value: hex},
    reviewed: {scan_fingerprint: hex}
  });
});

function expectCapture(meta, {origin, name, upstreamPath = '.', ref = '', owner = null, changedAt = null, digest = hex, author = null}) {
  expect(meta).toMatchObject({
    origin, origin_ref: ref, upstream_name: name, upstream_path: upstreamPath,
    declared_author: author, source_owner: owner, changed_at: changedAt, prefix: null,
    source_digest: digest === null ? null : {algorithm: 'sha256', value: digest},
    reviewed: {scan_fingerprint: hex}
  });
  expect(meta.reviewed).not.toHaveProperty('approved_at');
}

it('hashes original bytes and retains the declared author through a rename', () => {
  const f = workspace(), source = path.join(f.base, 'container', 'original');
  writeSkill(source, 'original');
  const body = '---\nname: original\ndescription: Synthetic Skill\nmetadata:\n  author: "  Ada Example  "\n---\nRaw source.\n';
  fs.writeFileSync(path.join(source, 'SKILL.md'), body);
  const digest = createHash('sha256').update(JSON.stringify([['SKILL.md', createHash('sha256').update(body).digest('hex')]])).digest('hex');
  f.apply(['ingest-from', path.dirname(source), '--skill', 'original', '--rename', 'local-copy']);
  expectCapture(intakeProvenance(f, 'local-copy'), {origin: 'directory', name: 'original', upstreamPath: 'original', digest, author: '  Ada Example  '});
  const entry = yaml(f, 'ingest/ledger.yaml').entries.find(item => item.candidate_name === 'local-copy');
  expect(yaml(f, entry.promoted_to + '/skill.yaml').author).toBe('ada-example');
  expect(callCli(f, ['add', path.join(f.base, 'absent')], 1).errors[0].code).toBe('not-found');
  expect(yaml(f, 'ingest/ledger.yaml').entries).toHaveLength(1);
});

it.each(['sha256', 'git-tree', 'modified'])('checks npx adoption evidence (%s)', kind => {
  const f = workspace(), name = 'npx-copy', installed = path.join(f.home, '.agents/skills', name);
  delete f.env.XDG_STATE_HOME;
  writeSkill(installed, name);
  const body = fs.readFileSync(path.join(installed, 'SKILL.md'));
  const matching = kind !== 'modified';
  let evidence = createHash('sha256').update('SKILL.md').update(body).digest('hex');
  const repo = path.join(f.base, 'installer-upstream');
  const skill = path.join(repo, 'tools/npx-copy');
  writeSkill(skill, name);
  const git = (...args) => {
    const run = spawnSync('git', args, {cwd: repo, env: f.env, encoding: 'utf8', timeout: 10000});
    expect(run.status, run.stderr).toBe(0);
    return run.stdout.trim();
  };
  git('init');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', 'commit', '-m', 'Installer source');
  const ref = git('rev-parse', 'HEAD');
  if (kind === 'git-tree') evidence = git('rev-parse', 'HEAD:tools/npx-copy');
  fs.writeFileSync(path.join(f.home, '.agents/.skill-lock.json'), JSON.stringify({version: 3, skills: {
    [name]: {sourceType: 'github', source: 'example/skills', sourceUrl: 'https://github.com/example/skills', ref,
      skillPath: 'tools/npx-copy/SKILL.md', skillFolderHash: evidence}
  }}));
  if (!matching) fs.appendFileSync(path.join(installed, 'SKILL.md'), '\nLocal edit.\n');
  f.apply(['adopt', '--path', installed]);
  expectCapture(intakeProvenance(f, name), {origin: 'harness-adoption', name,
    upstreamPath: matching ? 'tools/npx-copy' : '.', owner: matching ? 'example' : null, ref: matching ? ref : null, digest: matching ? hex : null});
});

it.each([true, false])('uses installer evidence for an entire adopted bundle (matching=%s)', matching => {
  const f = workspace(), name = 'npx-bundle';
  const installed = path.join(f.home, '.agents/skills', name);
  const memberPath = 'members/child';
  delete f.env.XDG_STATE_HOME;
  writeSkill(installed, name);
  writeSkill(path.join(installed, memberPath), 'bundle-child');
  const hash = createHash('sha256');
  for (const file of [memberPath + '/SKILL.md', 'SKILL.md']) {
    hash.update(file).update(fs.readFileSync(path.join(installed, file)));
  }
  const ref = 'a'.repeat(40);
  fs.writeFileSync(path.join(f.home, '.agents/.skill-lock.json'), JSON.stringify({version: 3, skills: {
    [name]: {sourceType: 'github', source: 'example/skills', ref,
      skillPath: 'tools/npx-bundle/SKILL.md', skillFolderHash: hash.digest('hex')}
  }}));
  if (!matching) fs.appendFileSync(path.join(installed, memberPath, 'SKILL.md'), '\nLocal edit.\n');
  f.apply(['adopt', '--path', installed]);
  const root = yaml(f, 'ingest/ledger.yaml').entries.find(item => item.candidate_name === name).promoted_to;
  const policy = {origin: 'harness-adoption', owner: matching ? 'example' : null, ref: matching ? ref : null, digest: matching ? hex : null};
  expectCapture(intakeProvenance(f, name), {...policy, name, upstreamPath: matching ? 'tools/npx-bundle' : '.'});
  expectCapture(yaml(f, root + '/' + memberPath + '/skill.yaml').provenance_meta, {
    ...policy, name: 'bundle-child', upstreamPath: matching ? 'tools/npx-bundle/' + memberPath : memberPath
  });
});

// AC2 + S4 + S5: one Source key per intake origin, computed by Pitbox, never a local path.
it('derives one opaque Source key per intake origin and never rewrites legacy manifests', () => {
  const f = workspace();
  const sourceOf = name => intakeProvenance(f, name).source_id;
  const folder = path.join(f.base, 'dir-a');
  writeSkill(path.join(folder, 'folder-one'), 'folder-one');
  writeSkill(path.join(folder, 'folder-two'), 'folder-two');
  // S5: a source skill.yaml that claims a Source key is overwritten at staging.
  fs.writeFileSync(path.join(folder, 'folder-one', 'skill.yaml'), 'provenance_meta:\n  source_id: github:spoof/claimed\n');
  f.apply(['add', './dir-a', '--skill', 'folder-one']);
  f.apply(['add', folder, '--skill', 'folder-two']);
  expect(sourceOf('folder-one')).toMatch(/^folder:[0-9a-f]{16}$/);
  expect(sourceOf('folder-two')).toBe(sourceOf('folder-one'));
  for (const [dir, name] of [['zip-a', 'zip-one'], ['zip-b', 'zip-two']]) {
    fs.mkdirSync(path.join(f.base, dir));
    fs.writeFileSync(path.join(f.base, dir, 'skills.zip'), buildZip([{name: 'SKILL.md', data: `---\nname: ${name}\ndescription: Synthetic archive\n---\n`}]));
    f.apply(['add', path.join(f.base, dir, 'skills.zip')]);
  }
  expect(sourceOf('zip-one')).toMatch(/^archive:[0-9a-f]{16}$/);
  expect(sourceOf('zip-two')).toMatch(/^archive:[0-9a-f]{16}$/);
  expect(sourceOf('zip-two')).not.toBe(sourceOf('zip-one'));
  // A .skill archive inside an adopted folder belongs to the archive's bytes, not to the folder.
  const archived = path.join(f.base, 'adopt-a', 'bundle.skill');
  fs.mkdirSync(path.dirname(archived));
  fs.writeFileSync(archived, buildZip([{name: 'SKILL.md', data: '---\nname: archived-skill\ndescription: Synthetic archive\n---\n'}]));
  f.apply(['adopt', '--path', path.dirname(archived)]);
  expect(sourceOf('archived-skill')).toBe('archive:' + createHash('sha256').update(fs.readFileSync(archived)).digest('hex').slice(0, 16));
  writeSkill(path.join(f.home, '.claude/skills/adopted-skill'), 'adopted-skill');
  f.apply(['adopt', 'adopted-skill']);
  expect(sourceOf('adopted-skill')).toBe('installed:claude-code');
  const proposal = tool(f, 'propose_skill', {agent: 'example', name: 'draft-skill', description: 'Synthetic proposal',
    files: [{path: 'SKILL.md', content: '---\nname: draft-skill\ndescription: Synthetic proposal\n---\n'}]});
  f.apply(['requests', 'approve', proposal.request_id]);
  expect(sourceOf('draft-skill')).toMatch(/^agent:[a-z0-9-]+$/);
  // Legacy: a manifest without source_id is derived at read time and its bytes stay untouched.
  const entry = yaml(f, 'ingest/ledger.yaml').entries.find(item => item.candidate_name === 'zip-one');
  const legacyFile = path.join(f.root, entry.promoted_to, 'skill.yaml');
  fs.writeFileSync(legacyFile, fs.readFileSync(legacyFile, 'utf8').replace(/^ {2}source_id: .*\n/m, ''));
  const legacyBytes = fs.readFileSync(legacyFile);
  // The registry projection carries the Source of every Skill; MCP shows name and state only for Inbox Skills
  // (plan 0.1.1 E5), so the derivation is read from the projection the MCP server reads.
  const report = callCli(f, ['registry', 'report']);
  const rows = Object.fromEntries(json(f, report.data.wrote).skills.map(row => [row.name, row]));
  expect(fs.readFileSync(legacyFile)).toEqual(legacyBytes);
  expect(rows['zip-one']).toMatchObject({source_id: expect.stringMatching(/^legacy:[0-9a-f]{16}$/), source_label: 'Source not recorded'});
  expect(rows['folder-one'].source_label).toBe('dir-a');
  expect(rows['zip-two'].source_label).toBe('skills.zip');
  expect(rows['adopted-skill'].source_label).toBe('Installed in Claude Code');
  expect(rows['draft-skill'].source_label).toMatch(/^Proposed by [a-z0-9-]+$/);
  f.run(['registry', 'report']);
  const projection = JSON.parse(read(f, 'registry/install-status.json')).skills;
  expect(fs.readFileSync(legacyFile)).toEqual(legacyBytes);
  // MCP serves the Source fields of an Active, reviewed Skill (plan 0.1.1 E5).
  f.apply(['activate', 'folder-one']);
  recordReviewed(f.root, ['folder-one']);
  const detail = tool(f, 'skill_detail', {name: 'folder-one'});
  const search = tool(f, 'registry_search', {query: 'folder-one', k: 1});
  expect(detail.source_id).toBe(sourceOf('folder-one'));
  expect(search.data.results[0]).toMatchObject({source_id: sourceOf('folder-one'), source_label: 'dir-a'});
  // S4: no local path in any Source field of the projection or MCP output.
  const fields = [...Object.values(rows), ...projection, detail, ...search.data.results].flatMap(row => [row.source_id, row.source_label]);
  expect(fields.every(value => typeof value === 'string' && value.length > 0)).toBe(true);
  expect(fields.filter(value => /[\\/]{2}|^[a-z]:|^\/|home|workspace-|pitbox-isolated/i.test(value) || value.includes(f.base))).toEqual([]);
  // S4: brief output names Skills, never a local Source path.
  const brief = ['status', 'search', 'provenance list'].map(command => spawnSync(process.execPath, [cli, ...command.split(' '), ...(command === 'search' ? ['folder-one'] : []), '--brief'], {cwd: f.base, env: f.env, encoding: 'utf8'}).stdout);
  for (const output of brief) {
    expect(output.trim()).not.toBe('');
    expect(output.replaceAll('\\\\', '/').toLowerCase()).not.toContain(f.base.replaceAll('\\', '/').toLowerCase());
  }
}, 120000);
