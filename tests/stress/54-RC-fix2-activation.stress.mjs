import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {cli} from '../fixtures/isolated-cli.mjs';
import {stressFixture} from './fixture.mjs';

it.each([[20,10000],[100,30000],[320,120000]])('activates %i of 500 Skills within %i ms',(count,budget)=>{
  const f=stressFixture({count:500});
  try{
    fs.writeFileSync(path.join(f.root,'registry/libraries.yaml'),'schema_version: 1\nlibraries:\n  fixture-library: {description: Synthetic}\n');
    const inbox=path.join(f.root,'skills/inbox/meta');
    fs.mkdirSync(inbox,{recursive:true});
    for(let index=0;index<count;index++){
      const name=`generated-${String(index).padStart(4,'0')}`;
      const dir=path.join(inbox,name);
      fs.renameSync(path.join(f.root,'skills/active/meta',name),dir);
      const manifest=path.join(dir,'skill.yaml');
      fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace(/^library:.*$/m,'library: fixture-library').replace('lifecycle: active','lifecycle: inbox'));
    }
    const args=count===320?['activate','--clean-inbox']:['activate','--library','fixture-library'];
    const preview=f.run(args);
    // W7: the whole-Inbox preview names every Source it touches; the counts cover every selected Skill.
    if(count===320)expect(preview.data.sources.reduce((sum,row)=>sum+row.eligible+row.blocked,0)).toBe(preview.data.eligible+preview.data.blocked);
    const start=performance.now();
    const run=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref,'--json'],{
      cwd:f.base,env:f.env,encoding:'utf8',timeout:120000
    });
    const elapsed=Math.round(performance.now()-start);
    console.log(`activation 500/${count}: ${elapsed} ms`);
    expect(run.status,run.stdout).toBe(0);
    expect(JSON.parse(run.stdout).data.items).toEqual(Array.from({length:count},(_,index)=>({
      skill:`generated-${String(index).padStart(4,'0')}`,status:'succeeded'
    })));
    expect(f.run(['status']).data).toMatchObject({current_operation:null,last_operation:{kind:'activate',status:'succeeded',done:count,total:count,receipt:JSON.parse(run.stdout).data.run_id}});
    expect(fs.readdirSync(inbox)).toEqual([]);
    if(count!==320||process.env.PITBOX_STRESS_ENFORCE==='1')expect(elapsed).toBeLessThan(budget);
    else if(elapsed>=budget)console.warn(`Whole Inbox activation took ${elapsed} ms, over the ${budget} ms budget.`);
    expect(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(false);
    expect(f.run(['registry','check']).ok).toBe(true);
  }finally{f.cleanup();}
},150000);
