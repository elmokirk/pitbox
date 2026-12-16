import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {startUi} from '../../scripts/lib/ui-launcher.mjs';
import {buildZip} from '../fixtures/zip.mjs';
import {deepIntakePath, unsafeIntakeNames} from '../fixtures/54-03-intake.mjs';
import {addDirectory, golden, workspace} from './fixture.mjs';

const built = fs.existsSync(new URL('../../ui/.output/server/index.mjs', import.meta.url));
const packageDir = fileURLToPath(new URL('../../', import.meta.url));
if (!built && process.env.PITBOX_REQUIRE_BUILT_UI === '1') throw new Error('Build the UI before running the HTTP route contracts.');

describe.skipIf(!built)('built UI deep links and action routes', () => {
  let fixture, running;
  beforeAll(async () => {
    fixture = workspace({shared: true});
    addDirectory(fixture, 'fixture-review-root');
    running = await startUi({
      workspace: fixture.root, packageDir, noOpen: true, print: () => {}
    });
  });
  afterAll(async () => {
    await running?.stop();
    fixture?.cleanup();
  });

  it.each(unsafeIntakeNames.map((name, index) => ({name, index})))('returns a safe HTTP 422 for unsafe intake name $index', async ({name, index}) => {
    const raw = path.join(fixture.root, 'ingest', 'raw');
    const source = 'unsafe-intake-' + index + '.zip';
    fs.mkdirSync(raw, {recursive: true});
    fs.writeFileSync(path.join(raw, source), buildZip([
      {name: 'SKILL.md', data: '---\nname: ' + JSON.stringify(name) + '\ndescription: Synthetic intake fixture.\n---\n'},
      {name: deepIntakePath, data: 'Synthetic notes.'}
    ]));
    const response = await fetch(new URL('/api/actions/preview', running.url), {
      method: 'POST', headers: {Origin: new URL(running.url).origin, 'Content-Type': 'application/json'},
      body: JSON.stringify({intent: {kind: 'ingest', source}})
    });
    const text = await response.text();
    expect.soft(response.status, text).toBe(422);
    expect.soft(JSON.parse(text).data).toMatchObject({code: 'scan-limit', items: [{source: 'Intake source', status: 'failed',
      error: {code: 'scan-limit', message: expect.stringMatching(/depth/i), hint: expect.stringMatching(/\S/)}
    }]});
    for (const value of [name, 'hidden-intake', deepIntakePath.split('/')[0]]) expect.soft(text).not.toContain(value);
  });

  it('previews and applies healthy intake beside both refusal types', async () => {
    const intakeFixture = workspace();
    const raw = path.join(intakeFixture.root, 'ingest', 'raw');
    const inbox = path.join(intakeFixture.root, 'skills', 'inbox');
    const source = 'mixed-intake.zip';
    const skill = name => '---\nname: ' + name + '\ndescription: Synthetic intake fixture.\n---\n';
    fs.mkdirSync(raw, {recursive: true});
    fs.writeFileSync(path.join(raw, source), buildZip([
      {name: 'healthy/SKILL.md', data: skill('healthy-tool')},
      {name: 'invalid/SKILL.md', data: skill('Bad_Name')},
      {name: 'deep/SKILL.md', data: skill('deep-tool')},
      {name: 'deep/' + deepIntakePath, data: 'Synthetic notes.'}
    ]));
    const app = await startUi({workspace: intakeFixture.root, packageDir, noOpen: true, print: () => {}});
    try {
      const intent = {kind: 'ingest', source};
      const post = (route, fields = {}) => fetch(new URL('/api/actions/' + route, app.url), {
        method: 'POST', headers: {Origin: new URL(app.url).origin, 'Content-Type': 'application/json'},
        body: JSON.stringify({intent, ...fields})
      });
      const preview = await post('preview');
      const text = await preview.text();
      expect(preview.status, text).toBe(200);
      const review = JSON.parse(text);
      expect(review.plan.filter(step => step.type === 'stage').map(step => step.target)).toEqual(['healthy-tool']);
      expect(review.items.map(({error}) => error.code).sort()).toEqual(['invalid-name', 'scan-limit']);
      expect(fs.readdirSync(inbox, {recursive: true}).filter(entry => path.basename(entry) === 'SKILL.md')).toEqual([]);
      const applied = await post('execute', {plan_ref: review.plan_ref});
      const receipt = await applied.text();
      expect(applied.status, receipt).toBe(200);
      expect(JSON.parse(receipt).data.items).toEqual([{skill: 'healthy-tool', status: 'succeeded'}, ...review.items]);
      expect(text + receipt).not.toMatch(/Bad_Name|synthetic-subpath/);
      expect(fs.existsSync(path.join(inbox, 'knowledge', 'healthy-tool', 'SKILL.md'))).toBe(true);
    } finally {
      await app.stop();
    }
  });

  it.each(golden('ui-routes'))('renders $url', async ({url, markers}) => {
    const response = await fetch(new URL(url, running.url));
    expect(response.status).toBe(200);
    const html = await response.text();
    for (const marker of markers) expect(html.includes(marker), marker).toBe(true);
  });

  it('keeps the old review deep link and groups the Inbox by Source', async () => {
    const response = await fetch(new URL('/?lifecycle=inbox&group=library&review=1', running.url));
    expect(response.status).toBe(200);
    const html = await response.text();
    const inventory = html.split('<script type="application/json"')[0];
    expect(inventory).toMatch(/<button[^>]*aria-expanded="false"[^>]*data-inbox-group="[^"]+"|<button[^>]*data-inbox-group="[^"]+"[^>]*aria-expanded="false"/);
    expect(inventory).not.toContain('Standalone');
    expect(inventory).toContain('>1 Skill<');
    // The collapsed group may be titled by its folder Source; its Skill rows stay unrendered.
    expect(inventory).not.toMatch(/data-skill-name="fixture-review-root"|href="\/skills\/fixture-review-root"/);
    expect(inventory).toContain('aria-label="Search skills"');
    expect(inventory).toContain('Filters');
  });

  it('returns both successful items and a failed item in the execution receipt', async () => {
    const f = workspace();
    fs.mkdirSync(path.join(f.home, '.cursor'), {recursive: true});
    fs.writeFileSync(path.join(f.env.PITBOX_NPM_CLI_DIR, 'npx-cli.js'), 'process.exit(1);');
    for (const key of ['HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'PITBOX_DEBUG', 'PITBOX_NPM_CLI_DIR', 'PATH']) vi.stubEnv(key, f.env[key]);
    let app;
    try {
      app = await startUi({workspace: f.root, packageDir, noOpen: true, print: () => {}});
      const intent = {kind: 'manageInstall', names: ['pitbox'], targets: ['pi', 'cursor', 'claude-code']};
      const post = (route, request) => fetch(new URL('/api/actions/' + route, app.url), {
        method: 'POST',
        headers: {Origin: new URL(app.url).origin, 'Content-Type': 'application/json'},
        body: JSON.stringify(request)
      });
      const preview = await post('preview', {intent});
      expect(preview.status).toBe(200);
      const {plan_ref} = await preview.json();
      const applied = await post('execute', {intent, plan_ref});
      expect(applied.status).toBe(200);
      const {data, errors} = await applied.json();
      expect(data.items).toHaveLength(3);
      expect(data.items.filter(item => item.status === 'succeeded')).toHaveLength(2);
      expect(data.items.find(item => item.status === 'failed')).toMatchObject({
        skill: 'pitbox', error: {code: 'sync-batch-failed', message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/)}
      });
      expect(errors).toHaveLength(1);
    } finally {
      await app?.stop();
      vi.unstubAllEnvs();
    }
  });


  it.each(['deep-tool', 'v'.repeat(128)])('keeps the valid identity for a scan-limit refusal: %s', async name => {
    const raw = path.join(fixture.root, 'ingest', 'raw');
    const source = 'depth-limit-' + name.length + '.zip';
    const deep = Array(9).fill('d').join('/');
    fs.mkdirSync(raw, {recursive: true});
    fs.writeFileSync(path.join(raw, source), buildZip([
      {name: 'deep-tool/SKILL.md', data: '---\nname: ' + name + '\ndescription: Synthetic intake fixture.\n---\n'},
      {name: `deep-tool/${deep}/notes.txt`, data: 'Synthetic notes.'}
    ]));
    const response = await fetch(new URL('/api/actions/preview', running.url), {
      method: 'POST', headers: {Origin: new URL(running.url).origin, 'Content-Type': 'application/json'},
      body: JSON.stringify({intent: {kind: 'ingest', source, skill: name}})
    });
    const body = await response.json();
    expect(response.status).toBe(422);
    expect(body.data).toMatchObject({code: 'scan-limit', items: [{
      skill: name, status: 'failed', error: {
        code: 'scan-limit', message: expect.stringMatching(/depth/i), hint: expect.stringMatching(/Reduce/)
      }
    }]});
    for (const key of ['plan', 'plan_ref', 'actions']) {
      expect(body).not.toHaveProperty(key);
      expect(body.data).not.toHaveProperty(key);
    }
  });

  const unsafeNames = ['C:/Users/Example/private/notes.txt', 'ghp_' + 'a'.repeat(36)];
  it.each(['missing-skill', ...unsafeNames, ...unsafeNames.map(value => encodeURIComponent(value).replaceAll('_', '%5F'))])(
    'returns a safe and actionable UI selection result for %s', async name => {
      const response = await fetch(new URL('/api/actions/preview', running.url), {
        method: 'POST',
        headers: {Origin: new URL(running.url).origin, 'Content-Type': 'application/json'},
        body: JSON.stringify({intent: {kind: 'sync', names: [name], targets: ['pi']}})
      });
      expect(response.status).toBe(422);
      const body = await response.json();
      const identity = name === 'missing-skill' ? {skill: name} : {source: 'Selected Skill'};
      expect(body.data?.items).toEqual([expect.objectContaining({
        ...identity, status: 'failed', error: expect.objectContaining({
          code: expect.stringMatching(/\S/), message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/)
        })
      })]);
      if (name !== 'missing-skill') expect(JSON.stringify(body)).not.toContain(name);
    }
  );
  it('keeps valid work reviewable beside malformed selection names', async () => {
    const unsafe = ['C:/Users/Example/private/notes.txt', 'ghp_' + 'b'.repeat(36)];
    const intent = {kind: 'sync', names: ['pitbox', ...unsafe], targets: ['agents']};
    const response = await fetch(new URL('/api/actions/preview', running.url), {
      method: 'POST', headers: {Origin: new URL(running.url).origin, 'Content-Type': 'application/json'},
      body: JSON.stringify({intent})
    });
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    expect(body.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    expect(body.plan).toHaveLength(1);
    expect(body.items).toEqual(unsafe.map(() => expect.objectContaining({status: 'failed', source: 'Selected Skill'})));
    for (const name of unsafe) expect(JSON.stringify(body)).not.toContain(name);
  });

  it('keeps activation results together when one Skill could not be activated', async () => {
    addDirectory(fixture, 'batch-candidate');
    const intent = {kind: 'activateBatch', names: ['batch-candidate', 'pitbox']};
    const post = (route, request) => fetch(new URL('/api/actions/' + route, running.url), {
      method: 'POST',
      headers: {Origin: new URL(running.url).origin, 'Content-Type': 'application/json'},
      body: JSON.stringify(request)
    });
    const preview = await post('preview', {intent});
    expect(preview.status).toBe(200);
    const {plan_ref, items} = await preview.json();
    expect(items).toEqual([expect.objectContaining({skill: 'pitbox', status: 'failed'})]);
    const applied = await post('execute', {intent, plan_ref});
    expect([200, 202]).toContain(applied.status);
    let {data} = await applied.json();
    if (applied.status === 202) {
      expect(data.pending).toBe(true);
      const status = new URL('/api/actions/activation-status', running.url);
      status.searchParams.set('id', data.run_id);
      await expect.poll(async () => {
        const receipt = await fetch(status);
        expect(receipt.status).toBe(200);
        ({data} = await receipt.json());
        return Boolean(data.pending);
      }, {timeout: 10000}).toBe(false);
    }
    expect(data.items).toEqual([
      {skill: 'batch-candidate', status: 'succeeded'},
      expect.objectContaining({skill: 'pitbox', status: 'failed', error: expect.objectContaining({
        code: 'failed', message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/)
      })})
    ]);
  });
});
