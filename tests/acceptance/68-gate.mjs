#!/usr/bin/env node
// Plan 0.1.1 gate in one command: node tests/acceptance/68-gate.mjs [--wave N] [--json-out file]
// A test file named in 68-expected.json that does not exist fails the gate.
// Runs the acceptance folder, prints the passed ids and compares them with 68-expected.json.
// Wave N (default 0): ids of waves <= N and ids green at baseline must pass; later ids must fail.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const argv = process.argv.slice(2);
const wave = argv.includes('--wave') ? Number(argv[argv.indexOf('--wave') + 1]) : 0;
if (!Number.isInteger(wave) || wave < 0) {
  console.error('--wave needs a whole number');
  process.exit(2);
}
const expected = JSON.parse(fs.readFileSync(path.join(repo, 'tests', 'acceptance', '68-expected.json'), 'utf8'));
const report = argv.includes('--json-out')
  ? path.resolve(argv[argv.indexOf('--json-out') + 1])
  : path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pitbox68-gate-')), 'report.json');
const vitest = path.join(repo, 'node_modules', 'vitest', 'vitest.mjs');
const run = spawnSync(
  process.execPath,
  [vitest, 'run', '--config', 'tests/acceptance/68-vitest.config.mjs', '--reporter=json', `--outputFile=${report}`],
  { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'], env: process.env }
);
if (!fs.existsSync(report)) {
  console.error(`vitest produced no report (exit ${run.status})`);
  process.exit(2);
}
const read = file =>
  JSON.parse(fs.readFileSync(file, 'utf8')).testResults.flatMap(f =>
    f.assertionResults.map(a => ({ title: a.title, status: a.status, file: path.relative(repo, f.name) }))
  );
const results = read(report);

// AC-R* and AC-P* come from jobs R and P in their own files under tests/; they run with the root config once merged.
const rootFiles = [...new Set(Object.values(expected.ids).map(meta => meta.file))].filter(
  file => !file.startsWith('ui/') && !file.startsWith('tests/acceptance/')
);
const notMerged = new Set(rootFiles.filter(file => !fs.existsSync(path.join(repo, file))));
const present = rootFiles.filter(file => !notMerged.has(file));
if (present.length) {
  const rootReport = report.replace(/\.json$/, '') + '-root.json';
  spawnSync(process.execPath, [vitest, 'run', ...present, '--reporter=json', `--outputFile=${rootReport}`], {
    cwd: repo,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: process.env
  });
  if (fs.existsSync(rootReport)) results.push(...read(rootReport));
}
// AC-I1 lives under ui/ and runs with the UI's own Vitest (component and helper level, no server).
const uiFiles = Object.values(expected.ids)
  .map(meta => meta.file)
  .filter(file => file.startsWith('ui/'));
if (uiFiles.length) {
  const uiVitest = path.join(repo, 'ui', 'node_modules', 'vitest', 'vitest.mjs');
  const uiReport = report.replace(/\.json$/, '') + '-ui.json';
  if (!fs.existsSync(uiVitest)) console.error('WARN ui/node_modules missing: run npm ci in ui/ once; UI ids count as missing');
  else {
    spawnSync(
      process.execPath,
      [
        uiVitest,
        'run',
        ...uiFiles.map(f => path.relative('ui', f).split(path.sep).join('/')),
        '--reporter=json',
        `--outputFile=${uiReport}`
      ],
      { cwd: path.join(repo, 'ui'), stdio: ['ignore', 'ignore', 'inherit'], env: process.env }
    );
    if (fs.existsSync(uiReport)) results.push(...read(uiReport));
  }
}
const idOf = title => title.match(/^(AC-[A-Z]\d+|J-\d)\b/)?.[1] || null;
const byId = new Map();
for (const r of results) {
  const id = idOf(r.title);
  if (id) byId.set(id, [...(byId.get(id) || []), r]);
}
const problems = [],
  warnings = [];
for (const [id, list] of byId) {
  if (!expected.ids[id]) problems.push(`${id}: test exists but the id is not in 68-expected.json`);
  if (list.length !== 1) problems.push(`${id}: ${list.length} tests carry this id, exactly one expected`);
}
const passed = [...byId]
  .filter(([, list]) => list.every(r => r.status === 'passed'))
  .map(([id]) => id)
  .sort();
for (const [id, meta] of Object.entries(expected.ids)) {
  if (notMerged.has(meta.file)) {
    problems.push(`${id}: file not merged yet (${meta.file})`);
    continue;
  }
  if (expected.missing?.[id]) {
    (meta.wave <= wave ? problems : warnings).push(`${id}: no test (${expected.missing[id]})`);
    continue;
  }
  if (!byId.has(id)) {
    problems.push(`${id}: no test found`);
    continue;
  }
  const mustPass = meta.wave <= wave || id in (expected.green_at_baseline || {});
  const did = passed.includes(id);
  if (mustPass && !did) problems.push(`${id}: expected green at wave ${wave}, failed`);
  if (!mustPass && did) problems.push(`${id}: passed before its wave ${meta.wave}; record it as green at baseline or fix the test`);
}
for (const r of results) if (!idOf(r.title) && r.status !== 'passed') problems.push(`helper test failed: ${r.title}`);
console.log(`PASSED IDS (${passed.length}): ${passed.join(' ') || 'none'}`);
console.log(
  `FAILED IDS: ${
    [...byId.keys()]
      .filter(id => !passed.includes(id))
      .sort()
      .join(' ') || 'none'
  }`
);
for (const w of warnings) console.log(`WARN ${w}`);
console.log(problems.length ? `GATE wave ${wave}: FAIL\n- ${problems.join('\n- ')}` : `GATE wave ${wave}: PASS`);
process.exit(problems.length ? 1 : 0);
