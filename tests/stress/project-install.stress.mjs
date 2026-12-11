import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';

const BUDGET_MS=60000;
it('project-install-100 copies one Source of 100 Skills into a project, then reports all current',()=>{
  const f=stressFixture({count:100}),start=performance.now();
  try{
    const project=path.join(f.base,'app');fs.mkdirSync(path.join(project,'.git'),{recursive:true});
    const args=['project','install','--source','example/skills','--target','claude-code','--project-dir',project];
    const preview=f.run(args);
    expect(preview.plan.filter(step=>step.type==='install')).toHaveLength(100);
    const applied=f.run([...args,'--yes','--expect',preview.data.plan_ref]);
    expect(applied.data.items.filter(item=>item.status==='succeeded')).toHaveLength(100);
    const status=f.run(['project','status','--project-dir',project]);
    expect(status.data.counts).toEqual({current:100});
    const duration=Math.ceil(performance.now()-start);
    if(process.env.PITBOX_STRESS_ENFORCE==='1')expect(duration).toBeLessThan(BUDGET_MS);
    else if(duration>=BUDGET_MS)console.warn(`WARN project-install-100 took ${duration} ms (budget ${BUDGET_MS} ms)`);
    const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
    fs.appendFileSync(new URL(`${new Date().toISOString().slice(0,10)}.jsonl`,results),JSON.stringify({scenario:'project-install-100',duration_ms:duration,budget_ms:BUDGET_MS,status:duration<BUDGET_MS?'pass':'warn'})+'\n');
  }finally{f.cleanup();}
});
