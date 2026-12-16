import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

const codes = JSON.parse(readFileSync(new URL('./contracts/error-codes.json', import.meta.url), 'utf8'));
const guide = readFileSync(new URL('../docs/site/reference/troubleshooting.md', import.meta.url), 'utf8');
const entries = [...guide.matchAll(/^\| `([^\n`]+)` \| ([^|\n]+) \| ([^|\n]+) \|$/gm)];
const bareFailure = /^\s*(?:error|failed|something\s+went\s+wrong|unknown\s+error)\s*[.!?:]*\s*$/i;

// The README stays under its word budget (plan 0.1.1 AC-H3); the docs index carries the troubleshooting link.
it.each([
  ['docs/site/index.md', 'reference/troubleshooting.md']
])('links from %s to the partial batch troubleshooting section', (file, target) => {
  const text = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  expect(text).toContain('](' + target + '#partial-batch-results)');
  expect(guide).toMatch(/^## Partial batch results$/m);
});

it.each(codes)('documents the message and next step for %s', code => {
  const matches = entries.filter(([, documentedCode]) => documentedCode === code);
  expect(matches).toHaveLength(1);
  const [[, , message, hint]] = matches;
  expect(message).toMatch(/\S/);
  expect(message).not.toMatch(bareFailure);
  expect(hint).toMatch(/^(?:Ask|Check|Preview|Restore|Choose|Close|Compare|Confirm|Create|Exclude|Fix|Inspect|Install|Move|Open|Refresh|Remove|Rename|Replace|Retry|Review|Run|Select|Split|Start|Use|Verify|Wait)\b.+[.!]$/);
});

it.each(['  ERROR!  ', 'Unknown  error.', ' Failed : ', ' Something went wrong?'])('rejects generic copy with case, punctuation or whitespace changes: %j', message => {
  expect(message).toMatch(bareFailure);
});
