import {afterEach,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {readOperations,requestOperationCancel} from '../scripts/lib/operations.mjs';
import {workspace,addDirectory} from './contracts/fixture.mjs';
import {cli,isolatedCli} from './fixtures/isolated-cli.mjs';
import {killTree,pausedPid,start} from './fixtures/paused-update.mjs';

let fixture;
afterEach(()=>fixture?.cleanup());
it.each(['sync-all','activate'])('returns exit 1 and not-run items when cancelling %s',async command=>{
  const sync=command==='sync-all';
  fixture=sync?isolatedCli():workspace({shared:true});
  if(sync)fixture.apply(['init',fixture.root]);
  else for(const skill of ['sample-one','sample-two'])addDirectory(fixture,skill);
  const args=sync?['sync-all','--skills','pitbox','--target','agents,claude-code']:['activate','sample-one','sample-two'];
  const preview=fixture.run(args);
  const pause=path.join(fixture.base,'paused-cancel');
  const preload=new URL('./repro/pause-update.mjs',import.meta.url).href;
  const env={...fixture.env,NODE_OPTIONS:[fixture.env.NODE_OPTIONS,'--import='+preload].filter(Boolean).join(' '),
    PITBOX_REPRO_PAUSE:pause,PITBOX_REPRO_PAUSE_AT_CHECKPOINT:'1',PITBOX_REPRO_PAUSE_COMMAND:command};
  const running=start(fixture,cli,[...args,'--yes','--expect',preview.data.plan_ref,'--json'],env);
  try{
    await pausedPid(pause,running);
    const {id}=readOperations(fixture.root).current_operation;
    expect(requestOperationCancel(fixture.root,id)).toBe(true);
    fs.writeFileSync(pause+'.resume','');
    await running.closed;
    const result=JSON.parse(running.stdout());
    expect(running.child.exitCode,running.stderr()).toBe(1);
    expect(result).toMatchObject({ok:false,errors:[],data:{cancelled:true,items:expect.arrayContaining([
      expect.objectContaining({status:'succeeded'}),expect.objectContaining({status:'not-run'})
    ])}});
    const operation=readOperations(fixture.root).last_operation;
    expect(operation).toMatchObject({id,status:'cancelled',done:1,total:2});
    if(sync){
      expect(operation.completed_installations).toHaveLength(1);
      expect(operation.remaining_installations).toHaveLength(1);
      expect(operation.completed_installations[0]).not.toEqual(operation.remaining_installations[0]);
    }else{
      const saved=fixture.run(['activate','--status',result.data.run_id]);
      expect(saved.data).toMatchObject({cancelled:true,items:result.data.items});
    }
  }finally{killTree(running);await running.closed;}
},120000);
