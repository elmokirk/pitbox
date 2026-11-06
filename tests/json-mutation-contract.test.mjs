import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));

function isolatedWorkspace(){
  const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-json-workspace-'));
  const source=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-json-source-'));
  fs.mkdirSync(path.join(workspace,'registry'),{recursive:true});
  fs.writeFileSync(path.join(workspace,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
  fs.writeFileSync(path.join(workspace,'registry','harnesses.yaml'),'harnesses:\n  opencode: {enabled: true}\n');
  fs.writeFileSync(path.join(workspace,'registry','libraries.yaml'),'libraries: {}\n');
  fs.mkdirSync(path.join(source,'sample-skill'));
  fs.writeFileSync(path.join(source,'sample-skill','SKILL.md'),'---\nname: sample-skill\ndescription: A test skill.\nmetadata:\n  author: example\n---\n# Sample\n');
  return {workspace,source};
}

function run(workspace,...args){
  return spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:20000,env:{...process.env,PITBOX_ROOT:workspace}});
}

describe('approved JSON mutation output',()=>{
  it('refuses to preview a named in-progress skill as installable',()=>{
    const {workspace,source}=isolatedWorkspace();
    try{
      const draft=path.join(workspace,'skills','in-progress','meta','draft-skill');
      fs.mkdirSync(draft,{recursive:true});
      fs.writeFileSync(path.join(draft,'skill.yaml'),'schema_version: 1\nname: draft-skill\nversion: 0.1.0\nauthor: example\ncategory: meta\nlibrary: null\nlifecycle: in-progress\npublication: private\nrepository: null\nartifact_type: skill\nruntime_scope: portable\nprivacy:\n  personal_context: false\n  personal_workflow: false\n  personal_dependencies: false\ncustomization:\n  supported: false\ndependencies: []\ntargets: [opencode]\nmodule: null\n');
      fs.writeFileSync(path.join(draft,'SKILL.md'),'---\nname: draft-skill\nmetadata:\n  author: example\n  version: 0.1.0\n  schema_version: 1\n---\n# Draft\n');
      const result=run(workspace,'sync','draft-skill','--target','opencode','--json');
      expect(result.status).not.toBe(0);
      const message=JSON.parse(result.stdout).errors[0].message;
      expect(message).toContain('draft-skill is in-progress, and only active Skills can be installed.');
      expect(message).toContain('pitbox activate draft-skill');
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
  });
  it('adopts a folder with exactly one parseable envelope',()=>{
    const {workspace,source}=isolatedWorkspace();
    try{
      const result=run(workspace,'adopt','--path',source,'--yes','--json');
      expect(result.status).toBe(0);
      const output=JSON.parse(result.stdout);
      expect(output.actions).toHaveLength(1);
      expect(output.actions[0].target).toBe('sample-skill');
      expect(fs.existsSync(path.join(source,'sample-skill','SKILL.md'))).toBe(true);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
  });
  it('ingests an external folder without moving its original into processed',()=>{
    const {workspace,source}=isolatedWorkspace();
    try{
      const result=run(workspace,'ingest-from',source,'--yes','--json');
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout).actions).toHaveLength(1);
      expect(fs.existsSync(path.join(source,'sample-skill','SKILL.md'))).toBe(true);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
  });
});
