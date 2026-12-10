import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';

it('remove-source-50 removes one Source of 50 Skills with installed copies and keeps 50 neighbors',()=>{
  const f=stressFixture({count:100}),start=performance.now();
  try{
    const names=Array.from({length:100},(_,i)=>`generated-${String(i).padStart(4,'0')}`);
    const dir=name=>path.join(f.root,'skills/active/meta',name);
    for(const name of names.slice(0,50)){
      const file=path.join(dir(name),'skill.yaml');
      fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('github.com/example/skills','github.com/acme/tools'));
    }
    const claude=f.targets.find(target=>target.id==='claude-code').destination;
    for(const name of names.slice(0,10))fs.cpSync(dir(name),path.join(claude,name),{recursive:true});
    f.run(['registry','build','--yes']);
    const preview=f.run(['remove','--source','acme/tools']);
    expect(preview.data.selection).toHaveLength(50);
    expect(preview.plan.filter(step=>step.type==='uninstall')).toHaveLength(10);
    const applied=f.run(['remove','--source','acme/tools','--yes','--expect',preview.data.plan_ref]);
    expect(applied.data.items.filter(item=>item.status==='succeeded')).toHaveLength(50);
    for(const name of names.slice(0,50))expect(fs.existsSync(dir(name))||fs.existsSync(path.join(claude,name))).toBe(false);
    for(const name of names.slice(50))expect(fs.existsSync(path.join(dir(name),'SKILL.md'))).toBe(true);
    const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
    fs.appendFileSync(new URL(`${new Date().toISOString().slice(0,10)}.jsonl`,results),JSON.stringify({scenario:'remove-source-50',duration_ms:Math.ceil(performance.now()-start),budget_ms:null,status:'pass'})+'\n');
  }finally{f.cleanup();}
});
