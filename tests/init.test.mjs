import {afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadWorkspace} from '../scripts/lib/workspace.mjs';
import {discardFailedInit} from '../scripts/commands/init.mjs';
import {fileURLToPath} from 'node:url';
import {tempDir as makeTemp,removeTemps,runCli} from './fixtures/stranger.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
afterEach(removeTemps);
const tempDir=(prefix='pitbox-init-')=>makeTemp(prefix);
const run=(cwd,args,home)=>runCli(cli,cwd,args,home);
const json=result=>JSON.parse(result.stdout);
const listing=dir=>fs.readdirSync(dir,{recursive:true}).map(String).sort();

describe('pitbox init',()=>{
  it('records the example scan so init then strict sync passes',()=>{
    const base=tempDir(),home=tempDir('pitbox-home-'),target=path.join(base,'ws');
    expect(run(base,['init','ws','--yes','--json'],home).status).toBe(0);
    expect(loadWorkspace(target)[0].manifest.provenance_meta).toMatchObject({updated_by:'cli',updated_at:expect.any(String)});
    const result=run(target,['sync','pitbox','--target','claude-code','--strict','--json'],home);
    expect(result.status,result.stdout+result.stderr).toBe(0);
    expect(json(result).warnings.filter(w=>w.type==='scan-missing'||w.type==='scan-stale')).toEqual([]);
    expect(JSON.parse(fs.readFileSync(path.join(target,'registry','scan-state.json'),'utf8')).skills.pitbox).toMatch(/^[a-f0-9]{64}$/);
  });

  it('creates a workspace that validate, registry check and status accept, and touches no harness',()=>{
    const base=tempDir(),home=tempDir('pitbox-home-');
    const target=path.join(base,'my-skills');
    const preview=run(base,['init','my-skills','--json'],home);
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    expect(json(preview).plan.length).toBeGreaterThan(0);
    expect(fs.existsSync(target)).toBe(false);

    const result=run(base,['init','my-skills','--yes','--json'],home);
    expect(result.status,result.stdout+result.stderr).toBe(0);
    const response=json(result);
    expect(response).toMatchObject({ok:true,command:'init'});
    expect(response.data.path).toBe(target);
    expect(response.data.next_steps.at(1)).toBe('pitbox add anthropics/skills/frontend-design --install claude-code');
    for(const file of ['registry/skills.yaml','REPO_MAP.md','.gitignore','registry/pitbox.settings.json',
      'skills/active/meta/pitbox/SKILL.md','skills/active/meta/pitbox/skill.yaml']){
      expect(fs.existsSync(path.join(target,file)),file).toBe(true);
    }
    expect(fs.readFileSync(path.join(target,'.gitignore'),'utf8')).toContain('private/');
    if(spawnSync('git',['--version']).status===0)expect(fs.existsSync(path.join(target,'.git'))).toBe(true);

    const validate=run(target,['validate','--json'],home);
    expect(validate.status,validate.stdout).toBe(0);
    expect(json(validate).data.skill_count).toBe(1);
    expect(run(target,['registry','check','--json'],home).status).toBe(0);
    const status=run(path.join(target,'skills'),['status','--json'],home);
    expect(status.status,status.stdout).toBe(0);
    expect(json(status).data.skills.map(skill=>skill.name)).toEqual(['pitbox']);
    const doctor=run(target,['doctor','--json'],home);
    expect(doctor.status,doctor.stdout).toBe(0);
    const sync=run(target,['sync','pitbox','--target','claude-code','--json'],home);
    expect(sync.status,sync.stdout).toBe(0);
    expect(json(sync).plan.length).toBeGreaterThan(0);
    // The only home write is the default-workspace pointer; no agent folder is touched.
    expect(fs.readdirSync(home)).toEqual(['.config']);
    expect(fs.readdirSync(path.join(home,'.config'))).toEqual(['pitbox']);
    expect(JSON.parse(fs.readFileSync(path.join(home,'.config','pitbox','workspace.json'),'utf8'))).toEqual({workspace:target});
  },120000);

  it('defaults to ~/pitbox under --json and without a terminal, preserving preview-first writes',()=>{
    const base=tempDir(),home=tempDir('pitbox-home-');
    const viaJson=run(base,['init','--json'],home);
    expect(viaJson.status).toBe(0);
    expect(json(viaJson).data.path).toBe(path.join(home,'pitbox'));
    expect(fs.readdirSync(home)).toEqual([]);
    const noTty=run(base,['init','--yes'],home);
    expect(noTty.status,noTty.stdout+noTty.stderr).toBe(0);
    expect(fs.existsSync(path.join(home,'pitbox','registry','skills.yaml'))).toBe(true);
    expect(json(run(base,['status','--json'],home)).data.skills[0]).toMatchObject({name:'pitbox',version:'0.2.0'});
    expect(fs.readdirSync(base)).toEqual([]);
  },60000);

  it('refuses a non-empty directory that is not a workspace',()=>{
    const base=tempDir(),home=tempDir('pitbox-home-');
    fs.writeFileSync(path.join(base,'notes.txt'),'keep me\n');
    const result=run(base,['init','.','--yes','--json'],home);
    expect(result.status).toBe(1);
    expect(json(result).errors[0].message).toMatch(/not empty/i);
    expect(fs.readdirSync(base)).toEqual(['notes.txt']);
  },60000);

  it('a failed init removes only the names it writes and keeps a file that appeared meanwhile',()=>{
    const base=tempDir(),kept=path.join(base,'kept'),fresh=path.join(base,'fresh');
    for(const dir of [kept,fresh]){
      for(const name of ['skills/active/meta','registry','ingest/raw','.git'])fs.mkdirSync(path.join(dir,name),{recursive:true});
      fs.writeFileSync(path.join(dir,'.gitignore'),'x\n');
    }
    fs.writeFileSync(path.join(kept,'notes.txt'),'keep me\n');
    discardFailedInit(kept,true);
    discardFailedInit(fresh,false);
    expect(fs.readdirSync(kept)).toEqual(['notes.txt']);
    expect(fs.existsSync(fresh)).toBe(false);
  });

  it('reports an existing workspace and changes nothing',()=>{
    const base=tempDir(),home=tempDir('pitbox-home-');
    expect(run(base,['init','ws','--yes','--json'],home).status).toBe(0);
    const target=path.join(base,'ws');
    fs.appendFileSync(path.join(target,'.gitignore'),'# owner edit\n');
    const before=listing(target),gitignore=fs.readFileSync(path.join(target,'.gitignore'),'utf8');
    const result=run(base,['init','ws','--yes','--json'],home);
    expect(result.status,result.stdout).toBe(0);
    expect(json(result).data.already_workspace).toBe(true);
    expect(json(result).actions).toEqual([]);
    const text=run(target,['init','.','--yes'],home);
    expect(text.status).toBe(0);
    expect(text.stdout).toContain('already a workspace');
    expect(listing(target)).toEqual(before);
    expect(fs.readFileSync(path.join(target,'.gitignore'),'utf8')).toBe(gitignore);
  },60000);
});

 it.each(process.platform==='win32'?['~','~/nested','~\\nested']:['~','~/nested'])('expands a quoted home prefix %s',given=>{
   const base=tempDir(),home=tempDir();
   const preview=run(base,['init',given,'--json'],home);
   expect(json(preview).data.path).toBe(path.join(home,given.slice(2)));
   expect(fs.readdirSync(base)).toEqual([]);
   expect(fs.readdirSync(home)).toEqual([]);
 });
