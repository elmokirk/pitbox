import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';

const record=(scenario,start)=>{
  const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
  fs.appendFileSync(new URL(`${new Date().toISOString().slice(0,10)}.jsonl`,results),
    JSON.stringify({scenario,duration_ms:Math.ceil(performance.now()-start),budget_ms:null,status:'pass'})+'\n');
};
const names=Array.from({length:50},(_,i)=>`generated-${String(i).padStart(4,'0')}`);

it('restore-20 removes 20 Skills with installed copies and restores all 40 folders from their printed backups',()=>{
  const f=stressFixture({count:20}),start=performance.now(),picked=names.slice(0,20);
  try{
    const dir=name=>path.join(f.root,'skills/active/meta',name);
    const claude=f.targets.find(target=>target.id==='claude-code').destination;
    for(const name of picked)fs.cpSync(dir(name),path.join(claude,name),{recursive:true});
    f.run(['registry','build','--yes']);
    const entry=(d,rel)=>fs.statSync(path.join(d,rel)).isFile()?rel+fs.readFileSync(path.join(d,rel)).toString('hex'):rel;
    const snapshot=d=>fs.readdirSync(d,{recursive:true}).sort().map(rel=>entry(d,rel)).join();
    const before=new Map(picked.flatMap(name=>[[dir(name),snapshot(dir(name))],[path.join(claude,name),snapshot(path.join(claude,name))]]));
    const preview=f.run(['remove',...picked]);
    const applied=f.run(['remove',...picked,'--yes','--expect',preview.data.plan_ref]);
    const steps=applied.data.items.flatMap(item=>item.restore);
    expect(steps).toHaveLength(40);
    for(const step of steps){
      const backup=step.command.match(/"(.+)"/)[1];
      const p=f.run(['restore',backup]);
      f.run(['restore',backup,'--yes','--expect',p.data.plan_ref]);
    }
    for(const [folder,bytes] of before)expect(snapshot(folder)).toBe(bytes);
    record('restore-20',start);
  }finally{f.cleanup();}
},600000);

it('remove-keep-installed-50 removes 50 workspace Skills and leaves all 50 agent copies',()=>{
  const f=stressFixture({count:50}),start=performance.now();
  try{
    const claude=f.targets.find(target=>target.id==='claude-code').destination;
    for(const name of names)fs.cpSync(path.join(f.root,'skills/active/meta',name),path.join(claude,name),{recursive:true});
    f.run(['registry','build','--yes']);
    const preview=f.run(['remove',...names,'--keep-installed']);
    expect(preview.plan.filter(step=>step.type==='uninstall')).toHaveLength(0);
    f.run(['remove',...names,'--keep-installed','--yes','--expect',preview.data.plan_ref]);
    for(const name of names){
      expect(fs.existsSync(path.join(f.root,'skills/active/meta',name))).toBe(false);
      expect(fs.existsSync(path.join(claude,name,'SKILL.md'))).toBe(true);
    }
    record('remove-keep-installed-50',start);
  }finally{f.cleanup();}
},300000);
