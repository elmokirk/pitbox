import fs from 'node:fs';
import path from 'node:path';
import {expect, it} from 'vitest';
import {isolatedCli} from './fixtures/isolated-cli.mjs';
import {invoke,remoteSkill} from './fixtures/lean-output.mjs';

it('selects output levels without changing explicit JSON callers',()=>{
  const f=isolatedCli();
  try{
    f.run(['init',f.root,'--yes']);
    const env={...f.env,PITBOX_OUTPUT:'brief'};
    expect(JSON.parse(invoke(f,['status'],env).stdout)).toMatchObject({ok:true,cmd:'status'});
    expect(JSON.parse(invoke(f,['status','--json'],env).stdout)).toMatchObject({schema_version:1,command:'status'});
    expect(JSON.parse(invoke(f,['status','--verbose'],env).stdout)).toMatchObject({schema_version:1,command:'status'});
    expect(invoke(f,['status'],{...env,PITBOX_OUTPUT:'normal'}).stdout).toContain('Lifecycle');
  }finally{f.cleanup();}
},30000);

it('reuses the fetched bytes and returns full failure details by operation ID',()=>{
  const f=isolatedCli();
  try{
    f.run(['init',f.root,'--yes']);
    const {args,trace}=remoteSkill(f);
    const preview=invoke(f,[...args,'--brief']);
    expect(preview.status,preview.stderr).toBe(0);
    expect(preview.stdout.trim().split('\n')).toHaveLength(1);
    const plan=JSON.parse(preview.stdout);
    expect(plan).toMatchObject({ok:true,cmd:'add',plan_ref:expect.stringMatching(/^[a-f0-9]{64}$/),warn:expect.stringContaining('medium')});
    const stale=invoke(f,[...args,'--brief','--yes','--expect','0'.repeat(64)]);
    expect(stale.status).toBe(1);
    const error=JSON.parse(stale.stdout);
    expect(error).toEqual({ok:false,code:'plan-stale',msg:expect.any(String),hint:expect.any(String),op:expect.any(String)});
    expect(f.run(['ops','show',error.op]).errors[0].code).toBe('plan-stale');
    const before=fs.readFileSync(trace,'utf8');
    const apply=invoke(f,[...args,'--brief','--yes','--expect',plan.plan_ref]);
    expect(apply.status,apply.stdout+apply.stderr).toBe(0);
    expect(JSON.parse(apply.stdout)).toMatchObject({ok:true,cmd:'add',did:expect.stringContaining('lean-fixture')});
    expect(fs.readFileSync(trace,'utf8').slice(before.length)).not.toMatch(/built-in: git clone/);
    expect(fs.readFileSync(path.join(f.home,'.claude','skills','lean-fixture','SKILL.md'),'utf8')).toContain('lean-fixture');
    const receipt=f.run(['ops','log']).data.entries.find(entry=>entry.command==='add'&&entry.result===0);
    expect(receipt).not.toHaveProperty('detail');
    expect(f.run(['ops','show',receipt.op])).toMatchObject({ok:true,actions:expect.arrayContaining([{type:'stage',target:'lean-fixture',result:expect.any(String)}])});
  }finally{f.cleanup();}
},60000);
