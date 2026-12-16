import {afterAll,beforeAll,describe,it,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const cli=path.join(projectRoot,'scripts','skillctl.mjs');
let workspaceRoot,home;
beforeAll(()=>{workspaceRoot=createWorkspaceFixture();home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-acceptance-home-'));});
afterAll(()=>{for(const dir of [workspaceRoot,home])if(dir)fs.rmSync(dir,{recursive:true,force:true});});
function runWithEnv(env,...args){return spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:60000,env:{...process.env,PITBOX_ROOT:workspaceRoot,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:path.join(home,'.claude'),XDG_CONFIG_HOME:path.join(home,'.config'),...env}});}
function run(...args){return runWithEnv({},...args);}

// One stored ZIP entry; sufficient to prove folder-based .skill discovery.
function skillArchive(){
  const name=Buffer.from('archive-example/SKILL.md');
  const data=Buffer.from('---\nname: archive-example\ndescription: A portable archive test.\n---\n# Example\n');
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(name.length,26);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(name.length,28);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+data.length,16);
  return Buffer.concat([local,name,data,central,name,end]);
}

describe('CLI acceptance',()=>{
  it('exposes the Pitbox command groups and the single pitbox bin',()=>{
    // pitbox --help lists the stable commands (plan 0.1.1 E1); help all lists every command group.
    const result=run('help','all');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: pitbox <command>');
    expect(result.stdout).toContain('update <name>|--all');
    expect(result.stdout).toContain('sync-all');
    const pkg=JSON.parse(fs.readFileSync(path.join(projectRoot,'package.json'),'utf8'));
    expect(pkg.name).toBe('@pitbox/cli');
    expect(pkg.bin).toEqual({pitbox:'scripts/skillctl.mjs'});
  });
  it('keeps grouped help readable in a narrow redirected terminal',()=>{
    const result=runWithEnv({COLUMNS:'50'},'--help');
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split(/\r?\n/).every(line=>line.length<=50)).toBe(true);
  });
  it('keeps incomplete non-interactive sync prompt-free and fail-closed',()=>{
    const missing=run('sync','sample-skill','--json');
    expect(missing.status).not.toBe(0);
    expect(JSON.parse(missing.stdout).errors[0].message).toContain('--target');
    const plan=run('sync','sample-skill','--target','agents','--json');
    expect(plan.status).toBe(0);
    expect(JSON.parse(plan.stdout).plan).toEqual([expect.objectContaining({type:'install',target:'sample-skill -> agents',shared_with:['codex','opencode','pi','cursor']})]);
    const flagFirst=run('sync','--json','sample-skill','--target','agents');
    expect(flagFirst.status).toBe(0);
    expect(JSON.parse(flagFirst.stdout).plan).toEqual(JSON.parse(plan.stdout).plan);
  });
  it('rejects misspelled options before any update can execute',()=>{
    const result=run('update','--all','--chek','--yes','--json');
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('Unknown option --chek');
    expect(result.stderr).toBe('');
  });
  it('rejects recognized flags on the wrong command and conflicting scopes',()=>{
    const wrong=run('pack','list','--target','codex','--yes','--json');
    expect(wrong.status).not.toBe(0);
    expect(JSON.parse(wrong.stdout).errors[0].message).toContain('--target is not supported');
    const conflicting=run('update','sample-skill','--all','--json');
    expect(conflicting.status).not.toBe(0);
    expect(JSON.parse(conflicting.stdout).errors[0].message).toContain('name or --all');
    const adopt=run('adopt','sample-skill','--path','unused','--json');
    expect(adopt.status).not.toBe(0);
    expect(JSON.parse(adopt.stdout).errors[0].message).toContain('not both');
  });
  it('returns a JSON error and nonzero exit for a missing search query',()=>{
    const result=run('search','--json');
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('Search query required');
  });
  it('previews grouped sync without invoking any installer',()=>{
    const result=run('sync-all','--target','agents','--json');
    const output=JSON.parse(result.stdout);
    expect(result.status).toBe(0);
    expect(output.data.skills).toBeGreaterThan(output.data.batches);
    expect(output.plan.every(x=>x.target==='agents'&&path.isAbsolute(x.source))).toBe(true);
    expect(output.actions).toEqual([]);
  });
  it('rejects an unknown resume receipt with structured output',()=>{
    const result=run('sync-all','--status','00000000-0000-4000-8000-000000000000','--json');
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('Unknown batch ID');
  });
  it('discovers a .skill archive within an external folder without staging',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-fixture-'));
    try{
      fs.writeFileSync(path.join(dir,'sample.skill'),skillArchive());
      const result=run('adopt','--path',dir,'--json');
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout).plan).toContainEqual(expect.objectContaining({type:'adopt',target:'archive-example',detail:'skills/inbox (copied; source untouched)',scan:{findings:[],summary:{high:0,medium:0,low:0}}}));
      expect(fs.existsSync(path.join(dir,'sample.skill'))).toBe(true);
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  });
  it('previews an upstream edit as one JSON plan without applying it',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-update-fixture-'));
    const source=path.join(dir,'sample-skill');
    const governed=path.join(workspaceRoot,'skills','active','meta','sample-skill','SKILL.md');
    const original=fs.readFileSync(governed,'utf8');
    try{
      fs.cpSync(path.dirname(governed),source,{recursive:true});
      fs.appendFileSync(path.join(source,'SKILL.md'),'\nA new behavior line for acceptance testing.\n');
      const result=run('update','sample-skill','--from',source,'--json');
      expect(result.status).toBe(0);
      const output=JSON.parse(result.stdout);
      expect(output.plan.filter(item=>item.type==='update')).toHaveLength(1);
      expect(output.plan[0].target).toBe('sample-skill');
      expect(output.actions).toEqual([]);
      const missingApproval=run('update','sample-skill','--from',source);
      expect(missingApproval.status).toBe(0);
      expect(missingApproval.stdout.trim().split('\n').at(-1)).toMatch(/^Next: pitbox update sample-skill .* --yes --expect [a-f0-9]{64}$/);
      expect(fs.readFileSync(governed,'utf8')).toBe(original);
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  });
  it('distinguishes installed ungoverned search hits from registry results',()=>{
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-harness-fixture-'));
    try{
      const installed=path.join(home,'.agents','skills','sample-router-helper');
      fs.mkdirSync(installed,{recursive:true});
      fs.writeFileSync(path.join(installed,'SKILL.md'),'---\nname: sample-router-helper\ndescription: Test installation.\n---\n');
      const result=runWithEnv({HOME:home,USERPROFILE:home},'search','sample-router-helper','--json');
      expect(result.status).toBe(0);
      const output=JSON.parse(result.stdout);
      expect(output.data.installed_ungoverned.some(x=>x.name==='sample-router-helper')).toBe(true);
      expect(output.data.results.every(x=>x.name!=='sample-router-helper')).toBe(true);
    }finally{fs.rmSync(home,{recursive:true,force:true});}
  });
});
