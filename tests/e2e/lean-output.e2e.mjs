import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {isolatedCli} from '../fixtures/isolated-cli.mjs';
import {invoke,remoteSkill} from '../fixtures/lean-output.mjs';

it('reconstructs the plan and rejects a tampered cached source',()=>{
  const f=isolatedCli();
  try{
    f.run(['init',f.root,'--yes']);
    const {args,trace}=remoteSkill(f);
    const preview=JSON.parse(invoke(f,[...args,'--brief']).stdout);
    const cache=path.join(f.root,'private','local','add-cache');
    const [entry]=fs.readdirSync(cache);
    fs.appendFileSync(path.join(cache,entry,'SKILL.md'),'\nChanged after review.');
    const before=fs.readFileSync(trace,'utf8');
    const result=invoke(f,[...args,'--brief','--yes','--expect',preview.plan_ref]);
    expect(result.status).toBe(1);
    expect(fs.readFileSync(trace,'utf8').slice(before.length)).not.toMatch(/built-in: git clone/);
    const {op}=JSON.parse(result.stdout);
    const detail=f.run(['ops','show',op]);
    expect(detail.errors[0].code).toBe('plan-stale');
    expect(fs.existsSync(path.join(f.home,'.claude','skills','lean-fixture'))).toBe(false);
  }finally{f.cleanup();}
},60000);

it('refetches an expired snapshot and still checks the original plan',()=>{
  const f=isolatedCli();
  try{
    f.run(['init',f.root,'--yes']);
    const {args,trace}=remoteSkill(f);
    const preview=JSON.parse(invoke(f,[...args,'--brief']).stdout);
    const cache=path.join(f.root,'private','local','add-cache');
    const [entry]=fs.readdirSync(cache);
    const expired=new Date(Date.now()-11*60*1000);
    fs.utimesSync(path.join(cache,entry),expired,expired);
    const before=fs.readFileSync(trace,'utf8');
    const result=invoke(f,[...args,'--brief','--yes','--expect',preview.plan_ref]);
    expect(result.status,result.stdout+result.stderr).toBe(0);
    expect(fs.readFileSync(trace,'utf8').slice(before.length)).toMatch(/built-in: git clone/);
  }finally{f.cleanup();}
},60000);
