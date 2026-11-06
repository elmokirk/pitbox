import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CLI = path.resolve(__dirname, '..', 'scripts', 'skillctl.mjs');

function runUpdateAll(workspaceRoot) {
  return spawnSync(process.execPath, [CLI, 'update', '--all', '--json'], { encoding: 'utf8', shell: false, timeout: 18000, env: {...process.env, PITBOX_ROOT: workspaceRoot} });
}
function parseLastJson(stdout) {
  return JSON.parse(stdout || '{}');
}

describe('update --all (batch flow)', () => {
  let dryRun,workspaceRoot;
  beforeAll(() => { workspaceRoot=createWorkspaceFixture();dryRun = runUpdateAll(workspaceRoot);expect(dryRun.status).toBe(0); }, 20000);
  afterAll(() => {if(workspaceRoot)fs.rmSync(workspaceRoot,{recursive:true,force:true});});
  it('dry-run: plan-only envelope with no mutation', () => {
    const env = parseLastJson(dryRun.stdout);
    expect(env.ok).toBe(true);
    expect(env.command).toBe('update --all');
    expect(env.plan.length).toBeGreaterThan(0);
    expect(env.actions).toEqual([]);
    expect(env.errors).toEqual([]);
  });

  it('dry-run: all plan entries are check-update type', () => {
    const env = parseLastJson(dryRun.stdout);
    for (const p of env.plan || []) {
      expect(p.type).toBe('check-update');
      expect(p.target).toBeTruthy();
    }
  });

  it('help text mentions update --all', () => {
    const r = spawnSync(process.execPath, [CLI, '--help'], { encoding: 'utf8', shell: false, timeout: 30000 });
    expect((r.stdout || '') + (r.stderr || '')).toContain('update <name>|--all');
  });
});
