import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractTriggerTokens, bm25Overlap, pollutionScore, findabilityScore, auditTriggers, recordsToAuditInput } from '../scripts/lib/trigger-audit.mjs';

const generic = 'Use this skill for all your needs when the user wants help with design and code review and testing and writing and building and planning and management and everything';
const distinctive = 'Routes PostgreSQL extension requests to the matching specialist for pgvector and pg_cron index design';
const short = 'QA test skill. Invoke only via /pitbox-qa.';

describe('extractTriggerTokens', () => {
  it('strips stopwords and punctuation, dedupes with tf', () => {
    const tokens = extractTriggerTokens('The user wants design, design and code!');
    const names = tokens.map(t => t.token);
    expect(names).toContain('design');
    expect(names).not.toContain('the');
    expect(names).not.toContain('user');
    expect(names).not.toContain('wants');
    expect(names).not.toContain('and');
    expect(tokens.find(t => t.token === 'design').tf).toBe(2);
  });
  it('handles German stopwords', () => {
    const names = extractTriggerTokens('Der Agent kann mit der Datenbank und dem Netzwerk').map(t => t.token);
    expect(names).not.toContain('der');
    expect(names).not.toContain('und');
    expect(names).toContain('datenbank');
  });
  it('returns empty for empty input', () => {
    expect(extractTriggerTokens('')).toEqual([]);
    expect(extractTriggerTokens(null)).toEqual([]);
  });
});

describe('bm25Overlap', () => {
  it('finds an artificial high-conflict pair', () => {
    const skills = [
      { name: 'a', description: 'design review for websites and landing pages with feedback' },
      { name: 'b', description: 'design review for websites and landing pages with critique' },
      { name: 'c1', description: distinctive },
      { name: 'c2', description: 'QA smoke test fixture for registry validation runs' }
    ];
    const pairs = bm25Overlap(skills, { top: 10, minScore: 0.01 });
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs[0].a === 'a' && pairs[0].b === 'b').toBe(true);
    expect(pairs[0].sharedTokens.length).toBeGreaterThan(0);
    expect(pairs[0].score).toBeGreaterThan(0);
  });
  it('respects minScore threshold', () => {
    const skills = [
      { name: 'a', description: 'alpha beta gamma delta epsilon zeta' },
      { name: 'b', description: distinctive },
      { name: 'c', description: short }
    ];
    expect(bm25Overlap(skills, { minScore: 999 })).toEqual([]);
  });
  it('caps at top N', () => {
    const skills = [];
    for (let i = 0; i < 30; i++) skills.push({ name: 's' + i, description: 'design review copy ' + i });
    expect(bm25Overlap(skills, { top: 5, minScore: 0 }).length).toBe(5);
  });
});

describe('pollutionScore', () => {
  it('ranks bloated descriptions higher', () => {
    const corpus = [
      { name: 'bloated', description: generic },
      { name: 'lean', description: short },
      { name: 'mid', description: distinctive },
      { name: 'fill1', description: 'copywriting for landing pages and pricing pages' },
      { name: 'fill2', description: 'seo audits and keyword research for content teams' },
      { name: 'fill3', description: 'analytics dashboards and event tracking setup' }
    ];
    const bloated = pollutionScore(corpus[0], corpus);
    const lean = pollutionScore(corpus[1], corpus);
    expect(bloated.bloatScore).toBeGreaterThan(lean.bloatScore);
    expect(bloated.descriptionLength).toBeGreaterThan(lean.descriptionLength);
    expect(lean.tokenCount).toBeLessThan(bloated.tokenCount);
  });
});

describe('findabilityScore', () => {
  it('distinctive beats generic', () => {
    const corpus = [
      { name: 'distinct', description: distinctive },
      { name: 'generic', description: generic }
    ];
    for (let i = 0; i < 6; i++) corpus.push({ name: 'f' + i, description: 'use this for help with design and code review and building and planning ' + i });
    expect(findabilityScore(corpus[0], corpus)).toBeGreaterThan(findabilityScore(corpus[1], corpus));
  });
  it('returns 0-100 bounded', () => {
    const corpus = [{ name: 'x', description: generic }, { name: 'y', description: 'pgvector hnsw index tuning' }];
    const s = findabilityScore(corpus[1], corpus);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThanOrEqual(100);
  });
});

describe('auditTriggers', () => {
  it('returns the full report with structured suggestions', () => {
    const skills = [
      { name: 'a', description: 'design review for websites and landing pages with feedback' },
      { name: 'b', description: 'design review for websites and landing pages with critique' },
      { name: 'c', description: distinctive }
    ];
    const report = auditTriggers(skills, { top: 10, minScore: 0.01 });
    expect(report.conflicts.length).toBeGreaterThan(0);
    expect(report.polluted.length).toBeGreaterThan(0);
    expect(report.findability.length).toBeGreaterThan(0);
    expect(report.suggestions.length).toBeGreaterThan(0);
    const s = report.suggestions[0];
    expect(s.type).toBe('description-rewrite');
    expect(typeof s.target).toBe('string');
    expect(s.payload.topConflicts[0]).toHaveProperty('with');
    expect(Array.isArray(s.payload.suggestedTrimTokens)).toBe(true);
  });
});

describe('recordsToAuditInput', () => {
  it('reads SKILL.md descriptions via adapter', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-'));
    const mk = (dir, name, desc) => {
      fs.mkdirSync(path.join(tmp, dir), { recursive: true });
      fs.writeFileSync(path.join(tmp, dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\nbody`);
    };
    mk('s1', 'one', 'alpha beta gamma');
    mk('s2', 'two', 'design review websites');
    fs.writeFileSync(path.join(tmp, 's1', 'skill.yaml'), 'name: one\ncategory: meta\n');
    const records = [
      { dir: path.join(tmp, 's1'), manifest: { name: 'one', library: null, category: 'meta' } },
      { dir: path.join(tmp, 's2'), manifest: { name: 'two', library: null, category: 'meta' } }
    ];
    const input = recordsToAuditInput(records);
    expect(input.length).toBe(2);
    expect(input[0].description).toBe('alpha beta gamma');
    expect(input[1].name).toBe('two');
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});