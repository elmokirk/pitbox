import fs from 'node:fs';
import path from 'node:path';
import {afterEach, expect, it} from 'vitest';
import {scanSkillBundle} from '../scripts/lib/skill-scan.mjs';
import {hashTree} from '../scripts/lib/hashing.mjs';
import {createScaleFixture} from './fixtures/scale.mjs';

let fixture;
afterEach(() => fixture?.cleanup());

it('builds the owner-scale lifecycle, findings, library and installation cases', () => {
  fixture = createScaleFixture();
  fixture.run(['registry', 'report']);
  const report = JSON.parse(fs.readFileSync(path.join(fixture.root, 'registry', 'install-status.json'), 'utf8'));
  const counts = Object.groupBy(report.skills, skill => skill.enabled === false ? 'off' : skill.lifecycle);
  expect(Object.fromEntries(Object.entries(counts).map(([state, skills]) => [state, skills.length])))
    .toEqual({active: 200, inbox: 320, off: 80});
  const libraries = Object.groupBy(report.skills, skill => skill.library);
  expect(Object.keys(libraries)).toHaveLength(6);
  expect(Object.values(libraries).some(skills => skills.length >= 40)).toBe(true);
  expect(report.skills.filter(skill => scanSkillBundle(path.join(fixture.root, skill.path)).summary.high > 0))
    .toHaveLength(10);

  const audit = fixture.run(['harness', 'audit', '--all']).data.skills;
  expect(audit.filter(skill => skill.targets?.agents?.state === 'older_copy')).toHaveLength(10);
  expect(audit.filter(skill => skill.targets?.agents?.state === 'differs')).toHaveLength(10);
  const freshAudit = fixture.runFresh(['harness', 'audit', '--all']).data.skills;
  expect(freshAudit.filter(skill => skill.status === 'ungoverned')).toHaveLength(300);
  expect(freshAudit.some(skill => skill.targets?.agents?.state === 'differs')).toBe(false);
});

it('generates identical workspace and agent home contents in different temporary directories', () => {
  fixture = createScaleFixture();
  const second = createScaleFixture();
  try {
    expect(second.base).not.toBe(fixture.base);
    for (const tree of ['root', 'home', 'freshHome']) {
      expect(hashTree(second[tree]), tree).toBe(hashTree(fixture[tree]));
    }
  } finally { second.cleanup(); }
});
