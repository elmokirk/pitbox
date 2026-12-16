import {describe,expect,it} from 'vitest';
import {detectDrift,installationState} from '../scripts/lib/drift.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {normalizedBundleHash} from '../scripts/lib/workspace.mjs';
import {hashTree} from '../scripts/lib/hashing.mjs';

describe('explicit installation classification',()=>{
  it.each([
    [{kind:'copy',governed:true},'in_sync'],
    [{kind:'copy',governed:true,drift:detectDrift({installedVersion:'1.0',registryVersion:'2.0'})},'older_copy'],
    [{kind:'copy',governed:true,drift:detectDrift({installedSkillSha:'old',registrySkillSha:'new',registryVersion:'2.0'})},'differs'],
    [{kind:'copy',governed:true,drift:detectDrift({
      installedVersion:'2.0',registryVersion:'2.0',installedSkillSha:'old',registrySkillSha:'new'
    })},'diverged'],
    [{kind:'copy',governed:true,drift:detectDrift({installedVersion:'3.0',registryVersion:'2.0'})},'changed'],
    [{kind:'broken'},'broken'],[{kind:'invalid'},'invalid'],
    [{declared:true},'missing'],[{},'not_installed'],[{kind:'copy'},'foreign']
  ])('%j → %s',(input,state)=>expect(installationState(input)).toBe(state));
});

it('cached audit hashing is byte-identical to ordinary hashing and still sees bundled edits',()=>{
  const root=createWorkspaceFixture();
  try{
    const dir=path.join(root,'skills/active/meta/sample-skill'),md=path.join(dir,'SKILL.md');
    const normalizedSkills=new Map();
    const hash=()=>normalizedBundleHash(dir,{skillText:fs.readFileSync(md,'utf8'),normalizedSkills});
    const original=normalizedBundleHash(dir);
    expect(hash()).toBe(original);expect(hash()).toBe(original);
    fs.writeFileSync(md,fs.readFileSync(md,'utf8').replaceAll('\n','\r\n'));
    expect(hash()).toBe(original);
    const skillText=fs.readFileSync(md,'utf8');
    const legacy=skillText.replace('  pitbox_schema_version: "1"', '  schema_version: 1\n  created_at: 2026-12-01\n  updated_at: 2026-12-01');
    const migrated=legacy.replace('schema_version: 1','pitbox_schema_version: "1"')
      .replace('created_at: 2026-12-01','pitbox_created_at: "2026-12-01"')
      .replace('updated_at: 2026-12-01','pitbox_updated_at: "2026-12-02"');
    expect(normalizedBundleHash(dir,{skillText:migrated})).toBe(normalizedBundleHash(dir,{skillText:legacy}));
    fs.writeFileSync(path.join(dir,'bundled.txt'),'Edited outside Pitbox');
    expect(hash()).toBe(normalizedBundleHash(dir));expect(hash()).not.toBe(original);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

it('asks for a new preview when a file disappears during a bundle read',()=>{
  const root=createWorkspaceFixture();
  try{
    const dir=path.join(root,'skills/active/meta/sample-skill');
    expect(()=>hashTree(dir,{readFile:file=>{
      fs.rmSync(file);return fs.readFileSync(file);
    }})).toThrow(/changed meanwhile; preview again/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
