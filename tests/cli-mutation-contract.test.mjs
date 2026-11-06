import {afterEach,beforeEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
let workspace;
beforeEach(()=>{workspace=createWorkspaceFixture();});
afterEach(()=>{if(workspace)fs.rmSync(workspace,{recursive:true,force:true});});
function invokeWithEnv(extraEnv,...args){
  const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:20000,env:{...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace,...extraEnv}});
  if(args.includes('--json')&&result.stdout.trim())expect(JSON.parse(result.stdout).schema_version,args.join(' ')).toBe(1);
  return {status:result.status,stdout:result.stdout,stderr:result.stderr};
}
function invoke(...args){return invokeWithEnv({},...args);}
describe('CLI mutation consent and JSON output',()=>{
  it('previews source-checkout lab setup or reports the unshipped engine without writes',()=>{
    const state=path.join(workspace,'.skill-lab');
    const preview=invoke('lab','setup','--json');
    if(!fs.existsSync(new URL('../scripts/skill-lab/skilllab.py',import.meta.url))){
      expect(preview.status).not.toBe(0);
      expect(JSON.parse(preview.stdout).errors[0].message).toBe('Skill Lab is not part of Pitbox v0.1. See the roadmap.');
      expect(fs.existsSync(state)).toBe(false);return;
    }
    expect(preview.status).toBe(0);
    expect(JSON.parse(preview.stdout).plan[0].type).toBe('activate-lab');
    // Without --yes in a non-interactive shell the mutation is refused.
    expect(invoke('lab','setup').status).not.toBe(0);
    expect(fs.existsSync(state)).toBe(false);
  },20000);
  it('applies validated provenance as YAML without changing other manifest fields',()=>{
    const file=path.join(workspace,'skills','active','meta','sample-skill','skill.yaml');
    const before=fs.readFileSync(file,'utf8');
    const value='note=first line\nmodule: unsafe';
    const args=['provenance','set','--all','--layer','official','--labels','alpha,beta','--custom',value];
    const plan=invoke(...args,'--json');
    expect(plan.status).toBe(0);
    expect(JSON.parse(plan.stdout).plan.filter(item=>item.type==='provenance')).toHaveLength(2);
    expect(fs.readFileSync(file,'utf8')).toBe(before);
    expect(invoke(...args).status).toBe(0);
    const applied=invoke(...args,'--yes','--json');
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(JSON.parse(applied.stdout).actions.filter(item=>item.type!=='projection')).toHaveLength(2);
    const manifest=YAML.parse(fs.readFileSync(file,'utf8'));
    expect(manifest.provenance_meta.layer).toBe('official');
    expect(manifest.module).toBeNull();
    expect(manifest.provenance_meta.labels).toEqual(['alpha','beta']);
    expect(manifest.provenance_meta.custom.note).toBe('first line\nmodule: unsafe');
    const after=fs.readFileSync(file,'utf8');
    expect(invoke('provenance','set','sample-skill','--layer','unknown','--yes','--json').status).not.toBe(0);
    expect(invoke('provenance','set','sample-skill','--all','--layer','official','--json').status).not.toBe(0);
    expect(fs.readFileSync(file,'utf8')).toBe(after);
  },20000);
  it('plans a library install across all declared harnesses without installing',()=>{
    fs.writeFileSync(path.join(workspace,'registry','libraries.yaml'),'libraries:\n  sample-library:\n    description: Synthetic bundle\n');
    for(const name of ['sample-skill','sample-helper']){
      const file=path.join(workspace,'skills','active','meta',name,'skill.yaml');
      fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('library: null','library: sample-library'));
    }
    const preview=invoke('library','install','sample-library','--json');
    expect(preview.status,preview.stdout).toBe(0);
    expect(JSON.parse(preview.stdout).plan).toHaveLength(2);
    expect(invoke('library','install','sample-library').status).not.toBe(0);
    expect(fs.existsSync(path.join(workspace,'.agents','skills'))).toBe(false);
    const bin=path.join(workspace,'fake-installer');fs.mkdirSync(bin);
    const npx=path.join(bin,process.platform==='win32'?'npx-cli.js':'npx');
    fs.writeFileSync(npx,"#!/usr/bin/env node\nconst fs=require('node:fs'),path=require('node:path');const args=process.argv.slice(process.argv[2]==='--prefix'?4:2);if(args[1]!=='add')process.exit(1);const name=args[args.indexOf('--skill')+1];for(const target of args.slice(args.indexOf('-a')+1).filter(x=>!x.startsWith('-'))){const destination=path.join(process.env.USERPROFILE||process.env.HOME,'.agents','skills',name);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.cpSync(args[2],destination,{recursive:true});}\n");
    if(process.platform!=='win32')fs.chmodSync(npx,0o755);
    const runner=process.platform==='win32'?{PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin}:{PATH:`${bin}${path.delimiter}${process.env.PATH}`};
    const applied=invokeWithEnv(runner,'library','install','sample-library','--yes','--json');
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(JSON.parse(applied.stdout).actions).toHaveLength(2);
    const installed=path.join(workspace,'.agents','skills','sample-skill','SKILL.md');
    expect(fs.existsSync(installed)).toBe(true);
    const consistent=invoke('library','install','sample-library','--json');
    expect(JSON.parse(consistent.stdout).plan.every(entry=>entry.type==='already-installed')).toBe(true);
    const localAsset=path.join(path.dirname(installed),'local-reference.md');
    fs.writeFileSync(localAsset,'A local edit outside SKILL.md that must survive library install.');
    const conflict=invokeWithEnv(runner,'library','install','sample-library','--yes','--json');
    expect(conflict.status).not.toBe(0);
    expect(JSON.parse(conflict.stdout).warnings.some(warning=>warning.type==='install-conflict')).toBe(true);
    expect(fs.readFileSync(localAsset,'utf8')).toContain('A local edit outside SKILL.md');
  },20000);
  it('previews and applies registry projections without plain non-TTY writes',()=>{
    const registry=path.join(workspace,'registry','skills.yaml'),before=fs.readFileSync(registry,'utf8');
    expect(JSON.parse(invoke('registry','build','--json').stdout).plan).toHaveLength(2);
    expect(fs.readFileSync(registry,'utf8')).toBe(before);
    expect(invoke('registry','build').status).toBe(0);
    expect(fs.readFileSync(registry,'utf8')).toBe(before);
    const built=invoke('registry','build','--yes','--json');
    expect(built.status).toBe(0);
    expect(JSON.parse(built.stdout).actions).toHaveLength(2);
    expect(JSON.parse(invoke('registry','check','--json').stdout).data.registry_current).toBe(true);
  },20000);
  it('mirrors one skill only after explicit approval',()=>{
    const skill=path.join(workspace,'skills','active','meta','sample-skill','SKILL.md');
    const before=fs.readFileSync(skill,'utf8');
    expect(JSON.parse(invoke('metadata-sync','sample-skill','--json').stdout).plan[0].target).toBe('sample-skill');
    expect(invoke('metadata-sync','sample-skill').status).not.toBe(0);
    expect(fs.readFileSync(skill,'utf8')).toBe(before);
    const result=invoke('metadata-sync','sample-skill','--yes','--json');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).actions[0].result).toBe('updated');
  },20000);
  it('truncates only the requested private operations log after approval',()=>{
    const log=path.join(workspace,'registry','operations.jsonl');
    fs.writeFileSync(log,'{"command":"example"}\n');
    expect(JSON.parse(invoke('ops','clear','--json').stdout).plan[0].detail).toBe('1 entries');
    expect(invoke('ops','clear').status).not.toBe(0);
    expect(fs.readFileSync(log,'utf8')).not.toBe('');
    const result=invoke('ops','clear','--yes','--json');
    expect(JSON.parse(result.stdout).actions[0].result).toContain('1 entries removed');
    expect(fs.readFileSync(log,'utf8')).toBe('');
  },20000);
  it('previews settings, refuses non-TTY mutation, then applies with --yes',()=>{
    const settings=path.join(workspace,'registry','pitbox.settings.json');
    expect(JSON.parse(invoke('settings','set','preferences.ingest.prefix_with_library_name','false','--json').stdout).plan).toHaveLength(1);
    expect(fs.existsSync(settings)).toBe(false);
    expect(invoke('settings','set','preferences.ingest.prefix_with_library_name','false').status).not.toBe(0);
    expect(fs.existsSync(settings)).toBe(false);
    const applied=invoke('settings','set','preferences.ingest.prefix_with_library_name','false','--yes','--json');
    expect(applied.status).toBe(0);
    expect(JSON.parse(applied.stdout).actions).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(settings,'utf8')).preferences.ingest.prefix_with_library_name).toBe(false);
  },20000);
  it('rejects reserved and invalid setting values before writing a file',()=>{
    const settings=path.join(workspace,'registry','pitbox.settings.json');
    for(const [key,value] of [
      ['preferences.sync.skills_base_dir','unused'],
      ['preferences.propose.rate_limit_per_agent','0'],
      ['preferences.requests.rate_limit_per_agent','0'],
      ['preferences.requests.rate_limit_global','1001'],
      ['preferences.propose.rate_limit_global','0'],
      ['preferences.propose.rate_limit_global','1001'],
      ['preferences.propose.rate_limit_global','1.5'],
      ['preferences.sync.link_kind','unknown'],
      ['preferences.ingest.prefix_with_library_name','maybe'],
      ['__proto__.polluted','true']
    ]){
      const result=invoke('settings','set',key,value,'--yes','--json');
      expect(result.status).not.toBe(0);
      expect(JSON.parse(result.stdout).errors.length).toBeGreaterThan(0);
      expect(fs.existsSync(settings)).toBe(false);
    }
  },20000);
  it('updates an isolated Skill from a prepared local source without moving that source',()=>{
    const sourceRoot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-update-source-'));
    const source=path.join(sourceRoot,'sample-skill');
    const live=path.join(workspace,'skills','active','meta','sample-skill');
    try{
      fs.cpSync(live,source,{recursive:true});
      fs.appendFileSync(path.join(source,'SKILL.md'),'\nNew behavior for an isolated fixture.\n');
      const preview=invoke('update','sample-skill','--from',source,'--json');
      expect(JSON.parse(preview.stdout).plan.filter(item=>item.type!=='projection')).toHaveLength(1);
      const updated=invoke('update','sample-skill','--from',source,'--yes','--json');
      expect(updated.status,updated.stdout+updated.stderr).toBe(0);
      expect(JSON.parse(updated.stdout).actions[0].result).toBe('updated');
      expect(fs.readFileSync(path.join(live,'SKILL.md'),'utf8')).toContain('New behavior for an isolated fixture.');
      expect(fs.existsSync(path.join(source,'SKILL.md'))).toBe(true);
      expect(fs.readdirSync(path.join(workspace,'private','local','swaps'))).toEqual([]);
      const restorePlan=JSON.parse(invoke('update','sample-skill','--restore-snapshot','--json').stdout);
      expect(restorePlan.plan.filter(item=>item.type==='restore')).toHaveLength(1);
      const restored=invoke('update','sample-skill','--restore-snapshot','--yes','--expect',restorePlan.data.plan_ref,'--json');
      expect(restored.status,restored.stdout+restored.stderr).toBe(0);
      expect(JSON.parse(restored.stdout).actions[0].result).toBe('restored');
      expect(fs.readFileSync(path.join(live,'SKILL.md'),'utf8')).not.toContain('New behavior for an isolated fixture.');
    }finally{fs.rmSync(sourceRoot,{recursive:true,force:true});}
  },20000);
  it('does not begin an update when its live Skill contains an uncopiable link',()=>{
    const sourceRoot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-linked-source-'));
    try{
      const live=path.join(workspace,'skills','active','meta','sample-skill');
      const source=path.join(sourceRoot,'sample-skill');fs.cpSync(live,source,{recursive:true});
      fs.appendFileSync(path.join(source,'SKILL.md'),'\nNew behavior.\n');
      const linked=path.join(live,'linked.txt');
      try{fs.symlinkSync(path.join(source,'SKILL.md'),linked,'file');}
      catch(error){if(error.code==='EPERM')return;throw error;}
      const before=fs.readFileSync(path.join(live,'SKILL.md'),'utf8');
      const result=invoke('update','sample-skill','--from',source,'--yes','--json');
      expect(result.status).not.toBe(0);
      expect(JSON.parse(result.stdout).errors[0].message).toContain('Cannot safely copy a linked file');
      expect(fs.readFileSync(path.join(live,'SKILL.md'),'utf8')).toBe(before);
      expect(fs.lstatSync(linked).isSymbolicLink()).toBe(true);
    }finally{fs.rmSync(sourceRoot,{recursive:true,force:true});}
  },20000);
});

 it.each(['propose','requests'])('previews and saves the global %s cap',kind=>{
   const preview=invoke('settings','set',`preferences.${kind}.rate_limit_global`,'37','--json');
   expect(JSON.parse(preview.stdout).plan).toHaveLength(1);
   const applied=invoke('settings','set',`preferences.${kind}.rate_limit_global`,'37','--yes','--json');
   expect(applied.status).toBe(0);
   expect(JSON.parse(fs.readFileSync(path.join(workspace,'registry','pitbox.settings.json'),'utf8')).preferences[kind].rate_limit_global).toBe(37);
 });
