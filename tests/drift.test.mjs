import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {detectDrift,installedSkillProbe,renamedAwayCandidate} from '../scripts/lib/drift.mjs';

const sha=s=>createHash('sha256').update(String(s),'utf8').digest('hex');

describe('detectDrift',()=>{
  it('returns null for identical version and content',()=>{
    expect(detectDrift({installedVersion:'1.0.0',registryVersion:'1.0.0',installedSkillSha:sha('a'),registrySkillSha:sha('a')})).toBeNull();
  });
  it('returns null when inputs are missing (junction, ungoverned)',()=>{
    expect(detectDrift()).toBeNull();
    expect(detectDrift({installedVersion:'1.0.0',registryVersion:'1.0.0'})).toBeNull();
    expect(detectDrift({installedSkillSha:sha('a')})).toBeNull();
  });
  it('behind: installed version < registry version',()=>{
    const d=detectDrift({installedVersion:'1.0.0',registryVersion:'1.0.1',installedSkillSha:sha('a'),registrySkillSha:sha('a')});
    expect(d).toEqual({direction:'behind',kind:'version',installed_version:'1.0.0',registry_version:'1.0.1'});
  });
  it('ahead: installed version > registry version (excluded from refresh)',()=>{
    const d=detectDrift({installedVersion:'2.0.0',registryVersion:'1.9.9',installedSkillSha:sha('b'),registrySkillSha:sha('a')});
    expect(d).toEqual({direction:'ahead',kind:'version',installed_version:'2.0.0',registry_version:'1.9.9',content_changed:true});
  });
  it('keeps version direction and records the independent content difference',()=>{
    const d=detectDrift({installedVersion:'1.1.0',registryVersion:'1.0.0',installedSkillSha:sha('x'),registrySkillSha:sha('y')});
    expect(d.direction).toBe('ahead');
    expect(d.kind).toBe('version');
    expect(d.content_changed).toBe(true);
  });
  it('content drift: same version, different SKILL.md sha (edit-without-bump, RT2-01)',()=>{
    // Plan 0.1.1 AC-C1: equal versions with changed content have no version
    // direction, so the direction is diverged; behind and ahead exist only for
    // version differences.
    const d=detectDrift({installedVersion:'1.0.0',registryVersion:'1.0.0',installedSkillSha:sha('old'),registrySkillSha:sha('new')});
    expect(d).toEqual({direction:'diverged',kind:'content',installed_version:'1.0.0',registry_version:'1.0.0'});
  });
  it('does not infer version direction from an absent or malformed version',()=>{
    for(const installedVersion of [null,'','unknown']){
      const input={installedVersion,registryVersion:'2.0.0',installedSkillSha:sha('old'),registrySkillSha:sha('new')};
      expect(detectDrift(input)).toMatchObject({kind:'content',direction:'diverged'});
      expect(detectDrift({...input,installedSkillSha:sha('new')})).toBeNull();
    }
  });
  it('no content drift when shas match',()=>{
    expect(detectDrift({installedVersion:'1.0.0',registryVersion:'1.0.0',installedSkillSha:sha('same'),registrySkillSha:sha('same')})).toBeNull();
  });
  it('normalizes loose versions before compare (2.17 == 2.17.0)',()=>{
    expect(detectDrift({installedVersion:'2.17',registryVersion:'2.17.0',installedSkillSha:sha('a'),registrySkillSha:sha('a')})).toBeNull();
    const d=detectDrift({installedVersion:'2.17',registryVersion:'2.17.1',installedSkillSha:sha('a'),registrySkillSha:sha('a')});
    expect(d.direction).toBe('behind');
  });
});

describe('installedSkillProbe',()=>{
  it('extracts metadata.version and sha from a standard SKILL.md',()=>{
    const p=installedSkillProbe('---\nname: x\ndescription: d\nmetadata:\n  version: 1.2.3\n---\n\nbody\n');
    expect(p.version).toBe('1.2.3');
    expect(p.sha).toBe(sha('---\nname: x\ndescription: d\nmetadata:\n  version: 1.2.3\n---\n\nbody\n'));
  });
  it('falls back to skill_version when metadata.version missing',()=>{
    const p=installedSkillProbe('---\nname: x\nmetadata:\n  skill_version: 0.9.0\n---\nbody');
    expect(p.version).toBe('0.9.0');
  });
  it('tolerates BOM and CRLF (RT2-15)',()=>{
    const p=installedSkillProbe('\uFEFF---\r\nname: x\r\nmetadata:\r\n  version: 1.0.0\r\n---\r\nbody');
    expect(p.version).toBe('1.0.0');
    // Line-ending neutral like the registry skill_sha256 (SB-1).
    expect(p.sha).toBe(sha('\uFEFF---\nname: x\nmetadata:\n  version: 1.0.0\n---\nbody'));
  });
  it('returns nulls for empty/unparseable text but still hashes it',()=>{
    const p=installedSkillProbe('');
    expect(p).toEqual({version:null,sha:null});
    const p2=installedSkillProbe('garbage, no frontmatter');
    expect(p2.version).toBeNull();
    expect(p2.sha).toBe(sha('garbage, no frontmatter'));
  });
});

describe('renamedAwayCandidate',()=>{
  it('flags ungoverned dir that is a strict prefix of a governed name',()=>{
    expect(renamedAwayCandidate('nuxt-library',['nuxt-library-ui','other-skill'])).toBe(true);
  });
  it('never flags exact matches (the governed skill itself is installed)',()=>{
    expect(renamedAwayCandidate('nuxt-ui',['nuxt-ui','other-skill'])).toBe(false);
  });
  it('never flags dir names that merely share the head token',()=>{
    expect(renamedAwayCandidate('nuxt-foo',['nuxt-ui'])).toBe(false);
  });
  it('ignores unrelated names and empty inputs',()=>{
    expect(renamedAwayCandidate('brand-create',['nuxt-ui'])).toBe(false);
    expect(renamedAwayCandidate('',['nuxt-ui'])).toBe(false);
    expect(renamedAwayCandidate('anything',[])).toBe(false);
  });
});