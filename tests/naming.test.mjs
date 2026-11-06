import {describe,it,expect} from 'vitest';
import {parseFrontmatterLoose,normalizeVersion,compareSemVer,bumpSemVer,nearCollision} from '../scripts/lib/naming.mjs';

describe('parseFrontmatterLoose',()=>{
  it('extracts name and version from a standard SKILL.md',()=>{
    const fm=parseFrontmatterLoose('---\nname: my-skill\ndescription: test\nmetadata:\n  version: 1.2.3\n---\n\n# Body\n');
    expect(fm.name).toBe('my-skill');
    expect(fm.metadata.version).toBe('1.2.3');
  });
  it('tolerates a UTF-8 BOM prefix (RT2-15 class)',()=>{
    const fm=parseFrontmatterLoose('\uFEFF---\nname: bom-skill\n---\nbody');
    expect(fm.name).toBe('bom-skill');
  });
  it('normalizes CRLF line endings',()=>{
    const fm=parseFrontmatterLoose('---\r\nname: crlf-skill\r\n---\r\nbody\r\n');
    expect(fm.name).toBe('crlf-skill');
  });
  it('returns empty object for missing/invalid frontmatter',()=>{
    expect(parseFrontmatterLoose('no frontmatter here')).toEqual({});
    expect(parseFrontmatterLoose('---\nbroken: [\n---\n')).toEqual({});
    expect(parseFrontmatterLoose('---\nname: unterminated\n')).toEqual({});
  });
});

describe('normalizeVersion',()=>{
  it('passes full SemVer through and strips v prefix',()=>{
    expect(normalizeVersion('1.2.3')).toBe('1.2.3');
    expect(normalizeVersion('v2.0.1')).toBe('2.0.1');
  });
  it('pads 2-part versions (archify 2.17 -> 2.17.0)',()=>{
    expect(normalizeVersion('2.17')).toBe('2.17.0');
    expect(normalizeVersion('0.8')).toBe('0.8.0');
  });
  it('pads single-part versions',()=>{
    expect(normalizeVersion('v3')).toBe('3.0.0');
  });
  it('strips prerelease/build suffix',()=>{
    expect(normalizeVersion('1.2.3-beta.1')).toBe('1.2.3');
    expect(normalizeVersion('2.0.0+build.5')).toBe('2.0.0');
  });
  it('falls back to 0.1.0 for garbage',()=>{
    expect(normalizeVersion('')).toBe('0.1.0');
    expect(normalizeVersion('abc')).toBe('0.1.0');
    expect(normalizeVersion(null)).toBe('0.1.0');
  });
});

describe('SemVer compare + bump',()=>{
  it('compares correctly',()=>{
    expect(compareSemVer('1.2.3','1.2.4')).toBeLessThan(0);
    expect(compareSemVer('2.0.0','1.9.9')).toBeGreaterThan(0);
    expect(compareSemVer('1.0.0','1.0.0')).toBe(0);
    expect(compareSemVer('2.17.0','2.2.0')).toBeGreaterThan(0);
  });
  it('bumps patch/minor/major',()=>{
    expect(bumpSemVer('1.2.3','patch')).toBe('1.2.4');
    expect(bumpSemVer('1.2.3','minor')).toBe('1.3.0');
    expect(bumpSemVer('1.2.3','major')).toBe('2.0.0');
    expect(bumpSemVer('2.17.0','minor')).toBe('2.18.0');
  });
  it('rejects invalid versions and classes',()=>{
    expect(()=>bumpSemVer('not-a-version','patch')).toThrow();
    expect(()=>bumpSemVer('1.0.0','beta')).toThrow();
  });
});

describe('nearCollision (nuxt-ui vs nuxt-library class)',()=>{
  it('detects shared prefix + token overlap',()=>{
    expect(nearCollision('nuxt-ui-whitelabel-kickstart','nuxt-library')).toBe(true);
    expect(nearCollision('nuxt-ui','nuxt-ui-system')).toBe(true);
  });
  it('rejects unrelated names',()=>{
    expect(nearCollision('archify','skill-lab')).toBe(false);
    expect(nearCollision('postgresql-upgrades','brand-voice')).toBe(false);
  });
  it('handles identical names as collision',()=>{
    expect(nearCollision('archify','archify')).toBe(true);
  });
});