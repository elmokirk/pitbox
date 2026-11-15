import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = path.join(root, 'docs/site');

it('keeps staged lifecycle and proposal approval wording aligned with shipped behavior', () => {
  const files = ['README.md', ...fs.readdirSync(site, { recursive: true })
    .filter(file => file.endsWith('.md')).map(file => path.join('docs/site', file))];
  const obsolete = /installed nowhere|NOT in harnesses|separately inspect and stage|not installed anywhere|because there is nothing installed yet/i;
  const decisionOnly = /Owner approval records a decision; execution is a separate|Approval never executes the requested action|does not execute the requested installation|must not install, activate or stage the draft|Approval records a decision, but approved proposal|Confirm approve\/deny as decisions only|Proposal and sync-request approval remain decisions only/i;
  const violations = files.flatMap(file => fs.readFileSync(path.join(root, file), 'utf8')
    .split('\n').filter(line => obsolete.test(line) || line.split(/(?<=[.!?])\s+/)
      .some(sentence => decisionOnly.test(sentence)
        && (!/\b(lifecycle|sync)\b/i.test(sentence) || /\bproposal\b/i.test(sentence))))
    .map(line => `${file}: ${line.trim()}`));
  expect.soft(violations).toEqual([]);

  const commands = fs.readFileSync(path.join(site, 'reference/commands.md'), 'utf8');
  const approveRow = commands.split('\n').find(line => line.startsWith('| `requests approve'));
  expect(approveRow).toBeDefined();
  expect(approveRow).not.toContain('not execution');
});

it('offers --allow-findings for request approval only', () => {
  const commands = fs.readFileSync(path.join(site, 'reference/commands.md'), 'utf8');
  const denyRows = commands.split('\n').filter(line => /^\| `requests (?:approve\\\|)?deny\b/.test(line));
  expect(denyRows.length).toBeGreaterThan(0);
  for (const row of denyRows) expect(row.split(' | ')[0]).not.toContain('--allow-findings');
});
