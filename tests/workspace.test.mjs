import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import {recordForDir,bundleHash,normalizedSkill,parseSkill,loadWorkspace} from '../scripts/lib/workspace.mjs';
import {bumpSemVer,normalizeVersion} from '../scripts/lib/naming.mjs';
import YAML from 'yaml';

let tmp;
beforeEach(()=>{tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ws-test-'));});
afterEach(()=>{fs.rmSync(tmp,{recursive:true,force:true});});

function makeSkillDir(dir,{name='my-skill',version='1.0.0',body='# My Skill',members=[]}={}){
  fs.mkdirSync(dir,{recursive:true});
  const fm={name,description:'test skill',metadata:{author:'external',version,pitbox_schema_version:'1'}};
  fs.writeFileSync(path.join(dir,'SKILL.md'),`---\n${YAML.stringify(fm)}---\n${body}\n`,'utf8');
  fs.writeFileSync(path.join(dir,'skill.yaml'),YAML.stringify({schema_version:1,name,version,author:'external',category:'meta',library:'meta',lifecycle:'inbox',publication:'private',artifact_type:'skill',runtime_scope:'portable',privacy:{personal_context:false,personal_workflow:false,personal_dependencies:false},customization:{supported:false},dependencies:[],targets:['codex','claude-code']},{sortMapEntries:true,lineWidth:0}),'utf8');
  for(const m of members){
    const mDir=path.join(dir,'skills',m.name);
    fs.mkdirSync(mDir,{recursive:true});
    const mFm={name:m.name,description:'member',metadata:{author:'external',version:m.version||version,pitbox_schema_version:'1'}};
    fs.writeFileSync(path.join(mDir,'SKILL.md'),`---\n${YAML.stringify(mFm)}---\n${m.body||'# Member'}\n`,'utf8');
    fs.writeFileSync(path.join(mDir,'skill.yaml'),YAML.stringify({schema_version:1,name:m.name,version:m.version||version,author:'external',category:'meta',library:'meta',lifecycle:'inbox',publication:'private',artifact_type:'skill',runtime_scope:'portable',privacy:{personal_context:false,personal_workflow:false,personal_dependencies:false},customization:{supported:false},dependencies:[],targets:['codex','claude-code']},{sortMapEntries:true,lineWidth:0}),'utf8');
  }
}

describe('parseSkill',()=>{
  it('parses frontmatter and body',()=>{
    const d=parseSkill('---\nname: a\n---\nBody text');
    expect(d.frontmatter.name).toBe('a');
    expect(d.body).toBe('Body text');
  });
  it('tolerates BOM (RT2-15)',()=>{
    const d=parseSkill('\uFEFF---\nname: bom\n---\nb');
    expect(d.frontmatter.name).toBe('bom');
  });
  it('returns null on malformed input',()=>{
    expect(parseSkill('plain')).toBeNull();
    expect(parseSkill('---\nx: [\n---\n')).toBeNull();
  });
});

describe('normalizedSkill (metadata stripping)',()=>{
  it('strips author/version/schema mirrors so behavior hash ignores them',()=>{
    const a=normalizedSkill('---\nname: x\nmetadata:\n  author: external\n  version: 1.0.0\n  pitbox_schema_version: "1"\n---\nSame body');
    const b=normalizedSkill('---\nname: x\nmetadata:\n  author: other\n  version: 9.9.9\n  pitbox_schema_version: "1"\n---\nSame body');
    expect(a).toBe(b);
  });
  it('keeps behavior-relevant metadata (description etc.)',()=>{
    const a=normalizedSkill('---\nname: x\ndescription: A\nmetadata:\n  version: 1.0.0\n---\nb');
    const b=normalizedSkill('---\nname: x\nmetadata:\n  version: 1.0.0\n---\nb');
    expect(a).not.toBe(b);
  });
});

describe('bundleHash + recordForDir (fingerprint)',()=>{
  it('contentSha256 changes when a member file changes',()=>{
    const dir=path.join(tmp,'bundle');
    makeSkillDir(dir,{name:'bundle-root',version:'1.0.0',members:[{name:'m1'}]});
    const r1=recordForDir(tmp,dir);
    const r2=recordForDir(tmp,dir);
    expect(r1.contentSha256).toBe(r2.contentSha256);
    fs.writeFileSync(path.join(dir,'skills','m1','SKILL.md'),'---\nname: m1\nmetadata:\n  version: 1.0.0\n---\n# changed\n');
    const r3=recordForDir(tmp,dir);
    expect(r3.contentSha256).not.toBe(r1.contentSha256);
  });
  it('behaviorSha256 ignores mirror-only metadata edits (patch-bump safe)',()=>{
    const dir=path.join(tmp,'skill');
    makeSkillDir(dir,{name:'solo',version:'1.0.0'});
    const before=recordForDir(tmp,dir).behaviorSha256;
    fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nname: solo\ndescription: test skill\nmetadata:\n  author: external\n  version: 1.0.1\n  pitbox_schema_version: "1"\n---\n# My Skill\n');
    const after=recordForDir(tmp,dir).behaviorSha256;
    expect(after).toBe(before);
  });
  it('behaviorSha256 changes on body edit (minor class)',()=>{
    const dir=path.join(tmp,'skill2');
    makeSkillDir(dir,{name:'solo2',version:'1.0.0'});
    const before=recordForDir(tmp,dir).behaviorSha256;
    fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nname: solo2\nmetadata:\n  version: 1.0.0\n---\n# CHANGED body\n');
    const after=recordForDir(tmp,dir).behaviorSha256;
    expect(after).not.toBe(before);
  });
  it('bundleHash is deterministic and excludes skill.yaml',()=>{
    const dir=path.join(tmp,'skill3');
    makeSkillDir(dir,{name:'solo3',version:'1.0.0'});
    const h1=bundleHash(dir);
    const y=YAML.parse(fs.readFileSync(path.join(dir,'skill.yaml'),'utf8'));
    y.version='9.9.9';
    fs.writeFileSync(path.join(dir,'skill.yaml'),YAML.stringify(y,{sortMapEntries:true,lineWidth:0}),'utf8');
    expect(bundleHash(dir)).toBe(h1);
  });
});

describe('version strategy helpers (B1 diff classes)',()=>{
  it('bump classes line up with normalization',()=>{
    expect(bumpSemVer(normalizeVersion('2.17'),'patch')).toBe('2.17.1');
    expect(bumpSemVer(normalizeVersion('2.17'),'major')).toBe('3.0.0');
  });
});

describe('loadWorkspace on a synthetic root',()=>{
  it('discovers the staged skill',()=>{
    makeSkillDir(path.join(tmp,'skills','inbox','meta','solo'),{name:'solo',version:'1.0.0'});
    const rs=loadWorkspace(tmp);
    expect(rs).toHaveLength(1);
    expect(rs[0].manifest.name).toBe('solo');
  });
});