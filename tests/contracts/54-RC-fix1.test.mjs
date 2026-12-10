import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {startFixtureUi} from '../../ui/tests/visual/server.mjs';

const built = fs.existsSync(new URL('../../ui/.output/server/index.mjs', import.meta.url));

describe.skipIf(!built)('legacy workspace recovery routes', () => {
  let app;
  beforeAll(async () => { app = await startFixtureUi('legacy-layout'); });
  afterAll(async () => { await app?.dispose(); });

  it.each(['/', '/?lifecycle=inbox&group=library&review=1'])('renders the app and the CLI repair hint on %s', async url => {
    const response = await fetch(new URL(url, app.baseURL));
    expect(response.status).toBe(200);
    const html = (await response.text()).split('<script type="application/json"')[0];
    expect(html).toContain('data-testid="action-error-details"');
    expect(html).toContain('<code>legacy-layout</code>');
    expect(html).toContain('Move raw drops');
    expect(html).toContain('pitbox validate');
    expect(html).toMatch(/>\s*Retry\s*</);
  });

  it.each(['/api/registry', '/api/harness-audit'])('returns the repair hint from %s', async url => {
    const response = await fetch(new URL(url, app.baseURL));
    expect(response.status).toBe(422);
    expect((await response.json()).data.errors).toContainEqual(expect.objectContaining({
      code: 'legacy-layout', message: expect.stringMatching(/legacy|former/i),
      hint: expect.stringMatching(/Move raw drops.*ingest\/raw.*pitbox validate/),
    }));
  });
});

it.skipIf(!built)('reads the import catalog while an installation refresh is already using the workspace', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pitbox-audit-checkpoint-'));
  const hook = path.join(temp, 'audit.mjs');
  const arm = path.join(temp, 'arm');
  const started = path.join(temp, 'started');
  const release = path.join(temp, 'release');
  fs.writeFileSync(hook, `
    import fs from 'node:fs';
    import path from 'node:path';
    if (process.argv[2] === 'harness' && process.argv[3] === 'audit') {
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (path.basename(to) === 'harness-audit.json' && fs.existsSync(${JSON.stringify(arm)})) {
          fs.writeFileSync(${JSON.stringify(started)}, '');
          const wait = new Int32Array(new SharedArrayBuffer(4));
          const deadline = Date.now() + 15000;
          while (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < deadline) Atomics.wait(wait, 0, 0, 10);
        }
        return rename(from, to);
      };
    }
  `);
  vi.stubEnv('NODE_OPTIONS', [process.env.NODE_OPTIONS, '--import=' + pathToFileURL(hook).href].filter(Boolean).join(' '));
  let app;
  try {
    app = await startFixtureUi('large');
    fs.writeFileSync(arm, '');
    const refresh = fetch(new URL('/api/harness-audit?refresh=1', app.baseURL));
    let catalogRequest;
    try {
      await vi.waitFor(() => expect(fs.existsSync(started)).toBe(true), {timeout: 15000});
      expect(fs.existsSync(path.join(app.root, 'private/local/ui-actions.lock'))).toBe(false);
      catalogRequest = fetch(new URL('/api/adoption/catalog', app.baseURL));
    } finally {
      fs.writeFileSync(release, '');
      expect((await refresh).status).toBe(200);
    }
    const catalog = await catalogRequest;
    expect(catalog.status).toBe(200);
    expect((await catalog.json()).complete).toBe(true);
  } finally {
    try { await app?.dispose(); } finally {
      vi.unstubAllEnvs();
      fs.rmSync(temp, {recursive: true, force: true});
    }
  }
}, 60000);
