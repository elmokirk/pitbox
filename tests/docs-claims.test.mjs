// Gate for the class "claims a person or a boundary" (plan 0.1.1, docs truth). Pitbox checks a plan reference and, for
// High findings, a terminal or the session key of the window `pitbox ui` opened; it never checks who a person is.
// Published texts must not say that a person, the owner or "you" is the one who approves, nor promise what an agent
// does. Each pattern comes from a finding of the docs-truth reviews; an exception needs a line in
// tests/docs-claims-allowlist.txt naming the code place that makes the sentence true.
import {expect, it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readAllowlist, selectFiles} from '../scripts/commands/export.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const PATTERNS = [
  ['person or owner as the reviewer', /\b(?:reviewed|approved|accepted|confirmed) by (?:a|the) (?:person|human|owner)\b/i],
  ['a person who decides', /\b(?:a|the) (?:person|human) (?:accepts|approves|reviews|confirms|decides|runs)\b/i],
  ['human review or approval', /\bhuman[- ](?:review|approval|approves|action)\b/i],
  ['by you', /\bby you\b(?!r)/i],
  ['only you', /\bonly you\b/i],
  ['you stay in control', /\byou stay in control\b/i],
  ['with a person', /\bwith a person\b/i],
  ['your approval as the gate', /\byour approval\b/i],
  ['owner review or approval', /\b(?:for|after|needs?) (?:the )?owner(?:'s)? (?:review|approval)\b/i],
  ['the owner approves', /\bthe owner approves\b/i],
  ['agents ask you', /\bask(?:s)? you once\b/i],
  ['yourself as the approver', /\b(?:run the change|accept any High findings) yourself\b/i],
  ['text never reaches an agent', /\bnever (?:reaches|reach) an agent\b|\bnever enters\b/i],
  ['a second review after approval', /\bseparate (?:action )?review\b|\bother kinds return a next command\b|\brecords? (?:a )?decision only\b/i],
  ['never an agent', /\bnever an agent\b|\ban agent never\b/i],
  ['queue-only without request mode', /\bagents? (?:can )?only queue\b/i, sentence => /request mode/i.test(sentence)]
];

function surfaces() {
  const walk = dir => fs.readdirSync(path.join(root, dir), {withFileTypes: true})
    .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(md|json)$/.test(e.name) ? [path.join(dir, e.name).replaceAll('\\', '/')] : []);
  const policy = path.join(root, 'export-allowlist.txt');
  // The product export contract excludes the source allowlist. Check the docs actually shipped there.
  const exported = fs.existsSync(policy) || fs.existsSync(path.join(root, '.git'))
    ? selectFiles(root, readAllowlist(policy)).entries.map(entry => entry.src)
    : walk('docs');
  const pages = exported.filter(src => src.startsWith('docs/') && src.endsWith('.md'));
  const changelog = read('CHANGELOG.md');
  return [
    ['README.md', read('README.md')],
    ['CHANGELOG.md', changelog.slice(changelog.indexOf('## 0.1.1'), changelog.indexOf('## 0.1.0'))],
    ['SECURITY.md', read('SECURITY.md')],
    ['CONTEXT.md', read('CONTEXT.md')],
    ...pages.map(src => [src, read(src)]),
    ...[...walk('examples/skills/pitbox'), ...walk('plugins')].map(rel => [rel, read(rel)])
  ];
}

// Hard-wrapped paragraphs are joined, so a claim split over several lines is read as one sentence.
const sentences = text => text.replace(/```[\s\S]*?```/g, '').split(/\n\s*\n/)
  .flatMap(block => block.replace(/\s*\n\s*/g, ' ').split(/(?<=[.!?])\s+/));

const allowlist = read('tests/docs-claims-allowlist.txt').split(/\r?\n/).filter(line => line.trim() && !line.startsWith('#'))
  .map(line => {
    const [file, quote, reason] = line.split('\t');
    return {file, quote, reason};
  });

it('published texts claim no person and no agent behaviour where the code checks a terminal or a plan', () => {
  const hits = [];
  for (const [file, text] of surfaces())
    for (const sentence of sentences(text))
      for (const [label, pattern, excuse] of PATTERNS)
        if (pattern.test(sentence) && !(excuse && excuse(sentence))
          && !allowlist.some(entry => entry.file === file && sentence.includes(entry.quote)))
          hits.push(`${file}: [${label}] ${sentence.slice(0, 160)}`);
  expect(hits).toEqual([]);
});

it('keeps the allowlist short and gives every exception a code place', () => {
  expect(allowlist.length).toBeLessThan(30);
  for (const entry of allowlist) {
    expect(entry.quote, JSON.stringify(entry)).toBeTruthy();
    expect(entry.reason, JSON.stringify(entry)).toMatch(/\.(?:mjs|js|ts|vue)\b|:\d+/);
  }
});
