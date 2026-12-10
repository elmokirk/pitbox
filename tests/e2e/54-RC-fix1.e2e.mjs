import {renameSync, rmdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect, it} from 'vitest';
import {cli, isolatedCli} from '../fixtures/isolated-cli.mjs';
import {createLegacyLayout} from '../fixtures/legacy-layout.mjs';

it('validates and rebuilds after following the legacy layout recovery steps', () => {
  const fixture = isolatedCli();
  try {
    fixture.apply(['init', fixture.root, '--adopt', 'none']);
    createLegacyLayout(fixture.root);
    const source = path.join(fixture.root, 'skills/in-progress/inbox/example.zip');
    writeFileSync(source, 'Synthetic raw drop');
    const refusal = spawnSync(process.execPath, [cli, 'validate', '--json'], {cwd: fixture.root, env: fixture.env, encoding: 'utf8'});
    expect(refusal.status).toBe(1);
    expect(JSON.parse(refusal.stdout).errors).toContainEqual(expect.objectContaining({
      code: 'legacy-layout', hint: expect.stringMatching(/Move raw drops.*ingest\/raw.*pitbox validate/),
    }));
    renameSync(source, path.join(fixture.root, 'ingest/raw/example.zip'));
    rmdirSync(path.dirname(source));
    rmdirSync(path.dirname(path.dirname(source)));
    expect(fixture.run(['validate']).ok).toBe(true);
    expect(fixture.apply(['registry', 'build']).ok).toBe(true);
    expect(fixture.run(['registry', 'check']).ok).toBe(true);
  } finally {
    fixture.cleanup();
  }
});
