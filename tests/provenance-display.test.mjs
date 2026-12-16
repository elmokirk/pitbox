import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {expect, it} from 'vitest';
import {addDirectory, callCli, json, tool, workspace, yaml} from './contracts/fixture.mjs';
import {recordReviewed} from './fixtures/reviewed.mjs';

const privatePath = '/opt/provenance-path-canary/private';
const token = 'pitbox-provenance-token-canary';

function sample(meta) {
  const f = workspace();
  addDirectory(f);
  const entry = yaml(f, 'ingest/ledger.yaml').entries.find(item => item.candidate_name === 'sample-skill');
  const file = entry.promoted_to + '/skill.yaml';
  const manifest = yaml(f, file);
  Object.assign(manifest.provenance_meta, meta);
  fs.writeFileSync(path.join(f.root, file), YAML.stringify(manifest));
  // MCP serves Skill metadata only for an Active, reviewed Skill (plan 0.1.1 E5).
  f.apply(['activate', 'sample-skill']);
  recordReviewed(f.root, ['sample-skill']);
  return f;
}

it.each([
  ['relative folder', 'tools/example'],
  ['repository root', '.'],
  ['absolute path', privatePath],
  ['encoded path', encodeURIComponent(encodeURIComponent(privatePath))],
  ['credential assignment', 'access_token = "' + token + '"'],
])('keeps the %s locator out of both live MCP responses and the registry projection', (_case, upstream_path) => {
  const f = sample({
    declared_author: 'Example <b>Author ACCESS_TOKEN = "' + token + '"',
    source_owner: 'Example owner ' + privatePath,
    upstream_path,
    prefix: 'example',
    changed_at: '2025-02-03T00:00:00.000Z',
  });

  const report = callCli(f, ['registry', 'report']);
  const projection = json(f, report.data.wrote).skills.find(skill => skill.name === 'sample-skill');
  const detail = tool(f, 'skill_detail', {name: 'sample-skill'});
  const registry = tool(f, 'registry_status', {name: 'sample-skill'}).skills[0];
  for (const [surface, result] of Object.entries({report, projection, detail, registry})) {
    expect.soft(JSON.stringify(result), surface).not.toMatch(/provenance-(?:path|token)-canary/);
    expect.soft(result, surface).not.toHaveProperty('upstream_path');
  }
  for (const result of [projection, detail, registry]) {
    expect(result).toMatchObject({
      declared_author: expect.stringContaining('Example <b>Author'),
      source_owner: expect.stringContaining('Example owner'),
      prefix: 'example',
      changed_at: '2025-02-03T00:00:00.000Z',
    });
  }
});

it('omits an impossible change date and retains the import date across both MCP reads', () => {
  const ingested_at = '2026-04-05T00:00:00.000Z';
  const f = sample({changed_at: '2025-02-30T00:00:00.000Z', ingested_at});
  const detail = tool(f, 'skill_detail', {name: 'sample-skill'});
  const registry = tool(f, 'registry_status', {name: 'sample-skill'}).skills[0];
  for (const result of [detail, registry]) {
    expect(result).toHaveProperty('ingested_at', ingested_at);
    expect.soft(result).not.toHaveProperty('changed_at');
  }
});
