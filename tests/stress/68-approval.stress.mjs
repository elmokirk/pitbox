// Plan 0.1.1 D3 and D4 at volume: requests approve applies a queued lifecycle request in one step, and
// add <source> --install <target> --yes applies a clean single Skill in one command.
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {writeSkill} from '../fixtures/isolated-cli.mjs';
import {stressFixture} from './fixture.mjs';

const record=(scenario,start)=>{
  const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
  fs.appendFileSync(new URL(`${new Date().toISOString().slice(0,10)}.jsonl`,results),
    JSON.stringify({scenario,duration_ms:Math.ceil(performance.now()-start),budget_ms:null,status:'pass'})+'\n');
};
const tool=(f,name,args)=>JSON.parse(f.mcp([{method:'tools/call',params:{name,arguments:args}}])[0].result.content[0].text);

// 20 is the default global request limit per day.
it('requests-approve-20 applies 20 queued sync requests, each in one approve step, and reports them applied',()=>{
  const f=stressFixture({count:20}),start=performance.now();
  try{
    f.run(['registry','build','--yes']);
    f.run(['scan','--all']);
    const claude=f.targets.find(target=>target.id==='claude-code').destination;
    const names=Array.from({length:20},(_,i)=>`generated-${String(i).padStart(4,'0')}`);
    const ids=names.map((skill,i)=>tool(f,'lifecycle_request',{skill,action:'sync',targets:['claude-code'],agent:`stress-${i}`,reason:'stress'}).request_id);
    for(const id of ids){
      const preview=f.run(['requests','approve',id]);
      f.run(['requests','approve',id,'--yes','--expect',preview.data.plan_ref]);
    }
    for(const name of names)expect(fs.existsSync(path.join(claude,name,'SKILL.md'))).toBe(true);
    for(const id of ids)expect(tool(f,'request_status',{id})).toMatchObject({completed:true,result:'applied'});
    record('requests-approve-20',start);
  }finally{f.cleanup();}
},600000);

it('add-one-command-25 installs 25 clean single-Skill sources, each with one add --install --yes',()=>{
  const f=stressFixture(),start=performance.now();
  try{
    const claude=f.targets.find(target=>target.id==='claude-code').destination;
    const names=Array.from({length:25},(_,i)=>`one-step-${String(i).padStart(2,'0')}`);
    for(const name of names){
      const source=path.join(f.base,'sources',name);
      writeSkill(source,name);
      f.run(['add',source,'--install','claude-code','--yes']);
    }
    for(const name of names)expect(fs.existsSync(path.join(claude,name,'SKILL.md'))).toBe(true);
    record('add-one-command-25',start);
  }finally{f.cleanup();}
},600000);
