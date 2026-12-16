// Plan 0.1.1 E6: the `next` of an applicable brief preview is a command line that runs as printed, in the shells the
// hint targets, and applies the plan the preview showed. Each source form is previewed, then `next` is executed through
// the platform shell (PowerShell on Windows, sh elsewhere) and through Git Bash on Windows.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterAll, expect, it} from 'vitest';
import {createSandbox} from './helpers/sandbox.mjs';

const sb = createSandbox({name: 'apply-cmd'});
afterAll(() => sb.cleanup());
const windows = process.platform === 'win32';
const GIT_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';

// `pitbox` on PATH for every shell, as an npm install provides it.
const bin = path.join(sb.base, 'pitbox-bin');
fs.mkdirSync(bin, {recursive: true});
const slash = file => file.replaceAll('\\', '/');
fs.writeFileSync(path.join(bin, 'pitbox'), `#!/bin/sh\nexec "${slash(process.execPath)}" "${slash(sb.product.cli)}" "$@"\n`, {mode: 0o755});
fs.writeFileSync(path.join(bin, 'pitbox.cmd'), `@"${process.execPath}" "${sb.product.cli}" %*\r\n`);
const pathKey = Object.keys(sb.env).find(key => key.toUpperCase() === 'PATH') || 'PATH';
const env = {...sb.env, [pathKey]: bin + path.delimiter + (sb.env[pathKey] || process.env.PATH || '')};

const shells = windows
  ? [['powershell', line => ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', line]]],
    ['git-bash', line => [GIT_BASH, ['-c', line]]]]
  : [['sh', line => ['/bin/sh', ['-c', line]]]];

// Each case: the source as the user types it, and the folder the preview runs in.
function sources(prefix) {
  const plain = sb.source(`${prefix}-plain`);
  const spaced = sb.source(`${prefix}-spaced`, {dir: path.join(sb.base, 'src dir \u00c4 x', `${prefix}-spaced`)});
  const trailing = sb.source(`${prefix}-trailing`);
  sb.source(`${prefix}-relative`, {dir: path.join(sb.base, 'rel', `${prefix}-relative`)});
  sb.githubMirror(`example/${prefix}-repo`, {[`${prefix}-github`]: {}});
  const metachar = sb.source(`${prefix}-metachar`, {dir: path.join(sb.base, 'a&b', `${prefix}-metachar`)});
  return [
    ['cmd.exe metacharacter', `${prefix}-metachar`, metachar],
    ['native path', `${prefix}-plain`, plain],
    ['space and non-ASCII', `${prefix}-spaced`, spaced],
    ['trailing separator', `${prefix}-trailing`, trailing + path.sep],
    ['relative path', `${prefix}-relative`, `.${path.sep}rel${path.sep}${prefix}-relative`],
    ['GitHub source', `${prefix}-github`, `example/${prefix}-repo/${prefix}-github`]
  ];
}

it('RISK-E6 the printed apply command runs as printed in every target shell and applies the previewed plan', () => {
  const problems = [], outcomes = [];
  for (const [shell, command] of shells) {
    for (const [label, skill, source] of sources(shell.replace(/[^a-z]/g, ''))) {
      const preview = sb.exec(['add', source, '--install', 'claude-code', '--brief'], {cwd: sb.base});
      const brief = JSON.parse(preview.stdout);
      let next = String(brief.next || '');
      // A printed preview step (the trailing-backslash case) runs first, as printed; its next is the apply command.
      if (next.startsWith('pitbox ') && !next.includes('--yes')) {
        const [file, args] = command(next);
        const step = spawnSync(file, args, {cwd: sb.base, env, encoding: 'utf8', timeout: 180000});
        try {
          next = String(JSON.parse(step.stdout.trim().split('\n').pop()).next || '');
        } catch {
          problems.push(`${shell} ${label}: the printed preview step failed: ${(step.stdout + step.stderr).slice(0, 300)}`);
          continue;
        }
        outcomes.push(`${shell} ${label}: printed preview step ran`);
      }
      if (!brief.plan_ref) {
        problems.push(`${shell} ${label}: no plan (${preview.stdout.slice(0, 200)})`);
        continue;
      }
      // Through npm's .cmd shim PowerShell drops the quotes of an argument without whitespace; cmd.exe would split it at &.
      if (label === 'cmd.exe metacharacter' && process.platform === 'win32' && next.startsWith('pitbox '))
        problems.push(`${shell} ${label}: a command line is printed although cmd.exe would split it: ${next}`);
      if (!next.startsWith('pitbox ')) {
        // No safe command line: next names the reason and the safe step, and never pretends to be a command.
        if (!/No safe command line|plain source/.test(next)) problems.push(`${shell} ${label}: neither a command nor a reason: ${next}`);
        if (label === 'trailing separator') problems.push(`${shell} ${label}: a printed step must lead to the apply: ${next}`);
        outcomes.push(`${shell} ${label}: no safe command line, reason given`);
        continue;
      }
      if (/\(/.test(next.replace(/"[^"]*"/g, ''))) problems.push(`${shell} ${label}: next carries more than the command: ${next}`);
      const [file, args] = command(next);
      const run = spawnSync(file, args, {cwd: sb.base, env, encoding: 'utf8', timeout: 180000});
      let applied = null;
      try {
        applied = JSON.parse(run.stdout.trim().split('\n').pop());
      } catch {}
      const installed = fs.existsSync(path.join(sb.home, '.claude', 'skills', skill, 'SKILL.md'));
      if (run.status !== 0 || !applied?.ok || !installed)
        problems.push(`${shell} ${label}: ${next} -> exit ${run.status}, ${(run.stdout + run.stderr).slice(0, 300)}`);
      else outcomes.push(`${shell} ${label}: applied as printed`);
    }
  }
  console.info(outcomes.join('\n'));
  expect(problems).toEqual([]);
}, 900000);
