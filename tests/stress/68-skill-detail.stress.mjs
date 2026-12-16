// Stress row skill-detail-full-200 (plan 0.1.1 E5, E1): one MCP session reads 200 reviewed Skills whole (`full`) and one
// reference file each (`file`), and `pitbox help all` lists every command. Report only; budgets warn.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {afterAll, expect, it} from 'vitest';
import YAML from 'yaml';
import {createSandbox} from '../helpers/sandbox.mjs';
import {recordReviewed} from '../fixtures/reviewed.mjs';

const COUNT = 200;
const sb = createSandbox({name: 'stress-detail'});
afterAll(() => sb.cleanup());

it('skill-detail-full-200 reads 200 reviewed Skills with full and file in one MCP session', () => {
  const template = YAML.parse(fs.readFileSync(path.join(sb.root, 'skills/active/meta/pitbox/skill.yaml'), 'utf8'));
  for (let i = 0; i < COUNT; i++) {
    const name = `detail-skill-${i}`, dir = path.join(sb.root, 'skills/active/meta', name);
    fs.mkdirSync(path.join(dir, 'references'), {recursive: true});
    fs.writeFileSync(path.join(dir, 'skill.yaml'), YAML.stringify({...template, name, version: '1.0.0'}));
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Detail stress Skill ${i}.\nmetadata:\n  author: ${template.author}\n`
      + `  version: 1.0.0\n  pitbox_schema_version: "1"\n---\n# ${name}\n\n${'Body line.\n'.repeat(40)}`);
    fs.writeFileSync(path.join(dir, 'references/guide.md'), `Guide ${i}.\n`.repeat(50));
  }
  expect(sb.exec(['registry', 'build', '--yes']).status).toBe(0);
  recordReviewed(sb.root);
  const calls = Array.from({length: COUNT}, (_, i) => [
    {name: 'skill_detail', arguments: {name: `detail-skill-${i}`, full: true}},
    {name: 'skill_detail', arguments: {name: `detail-skill-${i}`, file: 'references/guide.md'}}
  ]).flat();
  const lines = [{method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'stress', version: '1'}}},
    ...calls.map(params => ({method: 'tools/call', params}))].map((m, i) => JSON.stringify({jsonrpc: '2.0', id: i + 1, ...m})).join('\n') + '\n';
  const started = performance.now();
  const run = spawnSync(process.execPath, [sb.product.mcp], {cwd: sb.base, env: sb.env, input: lines, encoding: 'utf8', timeout: 600000,
    maxBuffer: 256 * 1024 * 1024});
  const ms = Math.round(performance.now() - started);
  const replies = run.stdout.trim().split('\n').slice(1).map(line => JSON.parse(JSON.parse(line).result.content[0].text));
  expect(replies).toHaveLength(calls.length);
  replies.forEach((reply, index) => {
    if (index % 2 === 0) expect(reply.skill_md, calls[index].arguments.name).toContain('Body line.');
    else expect(reply.content, calls[index].arguments.name).toContain('Guide');
  });
  const help = sb.exec(['help', 'all'], {json: false}).stdout;
  for (const command of ['restore', 'harness audit', 'metadata-sync', 'ops log']) expect(help).toContain(command);
  console.info(`skill-detail-full-200: ${calls.length} calls in ${ms} ms (${Math.round(ms / calls.length)} ms per call)`);
  if (process.env.PITBOX_STRESS_ENFORCE === '1') expect(ms).toBeLessThan(120000);
}, 900000);
