import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createWorkspaceFixture,nestHelperInBundle} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
function harnessRunner(root){
  const bin=path.join(root,'fake-batch-cli');fs.mkdirSync(bin);
  const executable=path.join(bin,'npx-cli.js');
  fs.writeFileSync(executable,String.raw`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');
const args=process.argv.slice(process.argv[2]==='--prefix'?4:2);
const source=args[2],name=args[args.indexOf('--skill')+1],target=args[args.indexOf('-a')+1];
const expected=path.join(process.env.PITBOX_ROOT,'registry','_install-src',name);
if(args[0]!=='skills@1.11.0'||target!=='codex'||path.relative(expected,source))process.exit(4);
fs.appendFileSync(process.env.PITBOX_TEST_INVOCATIONS,name+'\n');
const hold=process.env.PITBOX_TEST_HOLD_INSTALLER;
if(hold&&fs.existsSync(hold)){
  fs.writeFileSync(hold+'.entered','');
  const until=Date.now()+15000;
  while(fs.existsSync(hold)&&Date.now()<until)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20);
  if(fs.existsSync(hold))process.exit(5);
}
if(process.env.PITBOX_TEST_FAIL_TARGET===target)process.exit(2);
const dest=path.join(process.env.USERPROFILE||process.env.HOME,'.agents','skills',name);
fs.mkdirSync(path.dirname(dest),{recursive:true});
fs.cpSync(source,dest,{recursive:true});
if(process.env.PITBOX_TEST_OMIT_ASSET===name)fs.rmSync(path.join(dest,'reference.md'),{force:true});
`);
  return {PITBOX_TEST_INVOCATIONS:path.join(root,'invocations.log'),PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin};
}
function invoke(root,env,...args){return spawnSync(process.execPath,[cli,'sync-all',...args],{encoding:'utf8',timeout:30000,env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root,...env}});}

const siblings=['sample-helper','sample-skill'];
const calls=runner=>fs.readFileSync(runner.PITBOX_TEST_INVOCATIONS,'utf8').trim().split(/\r?\n/);

function startSync(root,env,args){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[cli,'sync-all',...args,'--yes','--json'],{
      env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root,...env},stdio:['ignore','pipe','pipe'],timeout:20000
    });
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>stdout+=chunk);
    child.stderr.on('data',chunk=>stderr+=chunk);
    child.once('error',reject);
    child.once('close',status=>resolve({status,stdout,stderr}));
  });
}

async function raceWithHeldInstaller(root,runner,args){
  const hold=path.join(root,'installer-hold');
  fs.writeFileSync(hold,'');
  const first=startSync(root,{...runner,PITBOX_TEST_HOLD_INSTALLER:hold},args);
  let second;
  try{
    const until=Date.now()+10000;
    while(!fs.existsSync(hold+'.entered')&&Date.now()<until)await delay(20);
    expect(fs.existsSync(hold+'.entered'),'first run entered the installer before starting its competitor').toBe(true);
    second=await startSync(root,runner,args);
  }finally{
    fs.unlinkSync(hold);
    await first;
  }
  return [await first,second];
}

describe('resumable safe sync batches',()=>{
  it.each(['sample-skill','sample-helper'])('refuses a confirmed batch after %s is turned Off',async name=>{
    const root=createWorkspaceFixture();
    try{
      if(name==='sample-helper')nestHelperInBundle(root);
      const runner=harnessRunner(root);
      const env={...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root,...runner};
      const args=['--skills','sample-skill','--target','agents'];
      const preview=invoke(root,runner,...args,'--json');
      expect(preview.status,preview.stdout+preview.stderr).toBe(0);
      const {plan_ref}=JSON.parse(preview.stdout).data;
      const program='Object.defineProperty(process.stdin,"isTTY",{value:true});await import(process.argv[1]);';
      const child=spawn(process.execPath,['--input-type=module','-e',program,pathToFileURL(cli).href,'sync-all',...args],{env,stdio:['pipe','pipe','pipe']});
      const result=await new Promise((resolve,reject)=>{
        let stdout='',stderr='',confirmed=false;
        child.stderr.on('data',chunk=>stderr+=chunk);
        child.stdout.on('data',chunk=>{
          stdout+=chunk;
          if(confirmed||!stdout.includes('[y/N]'))return;
          confirmed=true;
          const off=spawnSync(process.execPath,[cli,'deactivate',name,'--yes','--json'],{env,encoding:'utf8',timeout:10000});
          if(off.status!==0){child.kill();reject(new Error(off.stdout+off.stderr));return;}
          child.stdin.end('y\n');
        });
        child.once('error',reject);
        child.once('close',status=>resolve({status,stdout,stderr}));
      });
      expect(result.stdout,result.stderr).toContain('[y/N]');
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/plan-stale.*sample-skill/i);
      expect(result.stderr).toContain(name);
      expect(result.stderr).toMatch(/preview again/i);
      const apply=invoke(root,runner,...args,'--yes','--expect',plan_ref,'--json');
      expect(apply.status,apply.stdout+apply.stderr).toBe(1);
      expect(JSON.parse(apply.stdout).errors[0]).toMatchObject({
        code:'plan-stale',message:expect.stringContaining(name),hint:expect.stringMatching(/preview again/i)
      });
      expect(fs.existsSync(runner.PITBOX_TEST_INVOCATIONS)).toBe(false);
      expect(fs.existsSync(path.join(root,'.agents/skills/sample-skill'))).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  },30000);
  it('pauses after a bounded number of batches and resumes on Windows and POSIX',()=>{
    const root=createWorkspaceFixture();
    try{
      const runner=harnessRunner(root);
      fs.mkdirSync(path.join(root,'skills','active','engineering'));
      fs.renameSync(path.join(root,'skills','active','meta','sample-helper'),path.join(root,'skills','active','engineering','sample-helper'));
      const first=invoke(root,runner,'--max-batches','1','--yes','--json');
      expect(first.status,first.stdout+first.stderr).toBe(0);
      const receipt=JSON.parse(first.stdout);
      expect(receipt.data).toMatchObject({batches:2,pending:1,paused:true});
      expect(JSON.parse(invoke(root,runner,'--status',receipt.data.run_id,'--json').stdout).data.pending).toBe(1);
      const continued=invoke(root,runner,'--resume',receipt.data.run_id,'--yes','--json');
      expect(continued.status,continued.stdout+continued.stderr).toBe(0);
      expect(JSON.parse(continued.stdout).data).toMatchObject({pending:0,paused:false});
      expect(calls(runner)).toEqual(siblings);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  },30000);
  it('uses one pinned source per sibling in a single batch and does not reinstall a completed receipt',()=>{
    const root=createWorkspaceFixture();
    try{
      const runner=harnessRunner(root);
      const first=invoke(root,runner,'--target','agents','--yes','--json');
      expect(first.status,first.stdout+first.stderr).toBe(0);
      const result=JSON.parse(first.stdout);
      expect(result.actions[0].applied).toEqual(['sample-helper','sample-skill']);
      expect(result.data.batches).toBe(1);
      expect(calls(runner)).toEqual(siblings);
      const receipt=invoke(root,runner,'--status',result.data.run_id,'--json');
      expect(JSON.parse(receipt.stdout).data.completed).toBe(1);
      const resumed=invoke(root,runner,'--resume',result.data.run_id,'--yes','--json');
      expect(resumed.status).toBe(0);
      expect(calls(runner)).toEqual(siblings);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  },30000);
  it('skips a modified copy, keeps its bytes, and resumes after deliberate repair',()=>{
    const root=createWorkspaceFixture();
    try{
      const runner=harnessRunner(root);
      expect(invoke(root,runner,'--target','agents','--yes','--json').status).toBe(0);
      const installed=path.join(root,'.agents','skills','sample-skill','local-reference.md');
      fs.writeFileSync(installed,'A local edit that must not be overwritten.');
      const preview=invoke(root,runner,'--target','agents','--json');
      expect(JSON.parse(preview.stdout).plan[0].assessments.find(item=>item.name==='sample-skill').action).toBe('skip');
      const blocked=invoke(root,runner,'--target','agents','--yes','--json');
      expect(blocked.status).not.toBe(0);
      const receipt=JSON.parse(blocked.stdout);
      expect(receipt.warnings.some(warning=>warning.type==='install-conflict')).toBe(true);
      expect(fs.readFileSync(installed,'utf8')).toContain('A local edit');
      fs.rmSync(installed);
      const resumed=invoke(root,runner,'--resume',receipt.data.run_id,'--yes','--json');
      expect(resumed.status).toBe(0);
      expect(JSON.parse(resumed.stdout).actions[0].result).toBe('completed');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  },30000);
  it('does not accept a zero-exit installer that omits a bundled reference',()=>{
    const root=createWorkspaceFixture();
    try{
      const runner=harnessRunner(root);
      fs.writeFileSync(path.join(root,'skills','active','meta','sample-skill','reference.md'),'required reference');
      const result=invoke(root,{...runner,PITBOX_TEST_OMIT_ASSET:'sample-skill'},'--target','agents','--yes','--json');
      expect(result.status).not.toBe(0);
      const response=JSON.parse(result.stdout);
      expect(response.errors[0]).toMatchObject({
        code:'sync-batch-failed',skill:'sample-skill',message:expect.stringContaining('did not copy the reviewed bytes')
      });
      expect(response.actions[0].applied).toEqual(['sample-helper']);
      expect(fs.existsSync(path.join(root,'.agents','skills','sample-helper','SKILL.md'))).toBe(true);
      expect(fs.existsSync(path.join(root,'.agents','skills','sample-skill'))).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  },30000);
  it('ignores obsolete link settings when resuming a copy receipt',()=>{
    const root=createWorkspaceFixture();
    try{
      const runner=harnessRunner(root);
      const first=invoke(root,runner,'--max-batches','1','--yes','--json');
      expect(first.status,first.stdout+first.stderr).toBe(0);
      const id=JSON.parse(first.stdout).data.run_id;
      fs.writeFileSync(path.join(root,'registry','pitbox.settings.json'),JSON.stringify({preferences:{sync:{link_kind:'copy'}}}));
      const resumed=invoke(root,runner,'--resume',id,'--yes','--json');
      expect(resumed.status,resumed.stdout+resumed.stderr).toBe(0);
      expect(calls(runner)).toEqual(siblings);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  },30000);
  it('serializes two fresh receipts targeting the same installation',async()=>{
    const root=createWorkspaceFixture();
    try{
      const runner=harnessRunner(root);
      const [winner,blocked]=await raceWithHeldInstaller(root,runner,['--target','agents']);
      expect(winner.status,winner.stdout+winner.stderr).toBe(0);
      expect(blocked.status).not.toBe(0);
      const refusal=JSON.parse(blocked.stdout).errors[0];
      if(refusal.code==='workspace-busy')expect(refusal.message).toContain('Pitbox runs one write at a time.');
      else expect(refusal.message).toContain('Another sync-all run is active');
      expect(calls(runner)).toEqual(siblings);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  },30000);
  it('retries a failed batch and prevents concurrent resumes from installing it twice',async()=>{
    const root=createWorkspaceFixture();
    try{
      const runner=harnessRunner(root);
      const failed=invoke(root,{...runner,PITBOX_TEST_FAIL_TARGET:'codex'},'--target','agents','--yes','--json');
      expect(failed.status).not.toBe(0);
      const runId=JSON.parse(failed.stdout).data.run_id;
      expect(calls(runner)).toEqual(siblings);
      const [winner,blocked]=await raceWithHeldInstaller(root,runner,['--resume',runId]);
      expect(winner.status,winner.stdout+winner.stderr).toBe(0);
      expect(blocked.status).not.toBe(0);
      const response=JSON.parse(blocked.stdout);
      expect(response.command).toBe('sync-all');
      expect(response.errors[0].message).toMatch(/Another sync-all run is active|Pitbox runs one write at a time/);
      expect(calls(runner)).toEqual([...siblings,...siblings]);
      expect(JSON.parse(invoke(root,runner,'--status',runId,'--json').stdout).data.completed).toBe(1);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  },30000);
});
