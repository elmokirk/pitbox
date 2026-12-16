import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {addDirectory,callCli,json,workspace} from '../contracts/fixture.mjs';
import {cli} from '../fixtures/isolated-cli.mjs';
import {batchError,batchItem,newBatchReceipt,saveBatchReceipt} from '../../scripts/lib/batch-receipt.mjs';

function instrumentedCli(f,args,checkpoint){
  const program=`
    import fs from 'node:fs';
    import path from 'node:path';
    ${checkpoint}
    process.argv.splice(1,0,${JSON.stringify(cli)});
    await import(${JSON.stringify(new URL('../../scripts/skillctl.mjs',import.meta.url).href)});
  `;
  const result=spawnSync(process.execPath,['--input-type=module','-e',program,'--',...args,'--json'],{
    cwd:f.base,env:f.env,encoding:'utf8',timeout:20000
  });
  expect(result.error).toBeUndefined();
  return result;
}

it.each([
  ['EIO','Pitbox could not activate this Skill.', 'Choose an Inbox or Off Skill and preview its activation.'],
  ['ENOSPC','There is not enough disk space to activate this Skill.', 'Free disk space and retry'],
  ['ENOSPC with an unwritable receipt','There is not enough disk space to activate this Skill.', 'Free disk space and retry',true]
])('records completed, failed and not-run items and releases the lock after a mid-batch %s write exception',(scenario,message,hint,blockFinalSave=false)=>{
  const code=scenario.split(' ')[0];
  const f=workspace();
  for(const name of ['sample-one','sample-two','sample-three'])addDirectory(f,name);
  const args=['activate','invalid.name','sample-one','sample-two','sample-three'];
  const preview=callCli(f,args);
  const applied=instrumentedCli(f,[...args,'--yes','--expect',preview.data.plan_ref],`
    const rename=fs.renameSync;
    let injected=false;
    fs.renameSync=function(from,to){
      if(injected&&${blockFinalSave}&&path.basename(path.dirname(to))==='sync-runs'){
        throw Object.assign(new Error('Cannot save receipt'),{code:'ENOSPC'});
      }
      if(!injected&&path.basename(path.dirname(to))==='sample-two'&&path.basename(to)==='skill.yaml'&&
          path.basename(from).startsWith('.skill.yaml.')){
        injected=true;
        throw Object.assign(new Error('C:/Users/Example/private/notes.txt ghp_${'a'.repeat(36)} C%3A%2FUsers%2FExample%2Fprivate%2Fnotes.txt'),{code:${JSON.stringify(code)}});
      }
      return rename.call(fs,from,to);
    };
  `);
  expect(applied.status,applied.stdout+applied.stderr).toBe(1);
  const result=JSON.parse(applied.stdout);
  expect(result.data,applied.stdout+applied.stderr).not.toBeNull();
  expect(result.data.items).toEqual([
    expect.objectContaining({source:'Selected Skill',status:'failed',error:expect.objectContaining({code:'invalid-name'})}),
    {skill:'sample-one',status:'succeeded'},
    expect.objectContaining({skill:'sample-two',status:'failed',error:expect.objectContaining({code:'failed',message,hint})}),
    expect.objectContaining({skill:'sample-three',status:'skipped',error:expect.objectContaining({code:'not-run'})})
  ]);
  const saved=json(f,`private/local/sync-runs/${result.data.run_id}.json`);
  if(blockFinalSave){
    expect(saved.outcomes).toEqual([result.data.items[0],result.data.items[1],null,null]);
    expect(result.warnings).toContainEqual(expect.objectContaining({type:'receipt-save-failed'}));
  }else{
    expect(saved.outcomes).toEqual(result.data.items);
    expect(callCli(f,['activate','--status',result.data.run_id]).data.items).toEqual(result.data.items);
  }
  for(const output of [applied.stdout,applied.stderr])expect(output).not.toMatch(/Example|ghp_|%2Fprivate/i);
  expect(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(false);
  callCli(f,['registry','check']);
  expect(callCli(f,args).plan.filter(item=>item.type==='activate').map(item=>item.target)).toEqual(['sample-two','sample-three']);
});


it('reads the final receipt when the writer completes between the receipt and lock reads',()=>{
  const f=workspace();
  const names=['sample-one','sample-two','sample-three'];
  for(const name of names)addDirectory(f,name);
  const {plan,data}=callCli(f,['activate',...names]);
  const receipt={...newBatchReceipt(plan.filter(step=>step.type==='activate'),data.plan_ref,[],names),
    kind:'activate',pid:process.pid};
  receipt.outcomes[0]=batchItem({skill:names[0]},'succeeded');
  saveBatchReceipt(f.root,receipt);
  const lock=path.join(f.root,'private/local/ui-actions.lock');
  fs.writeFileSync(lock,JSON.stringify({pid:receipt.pid}));
  expect(callCli(f,['activate','--status',receipt.id]).data).toMatchObject({
    pending:true,items:[receipt.outcomes[0]]
  });

  delete receipt.pid;
  receipt.outcomes[1]=batchItem({skill:names[1]},'failed',
    batchError('plan-stale','The activation plan changed.','Preview activation again.'));
  receipt.outcomes[2]=batchItem({skill:names[2]},'failed',
    batchError('scan-high','High findings block activation.','Review the findings.'));
  const receiptFile=path.join(f.root,'private/local/sync-runs',receipt.id+'.json');
  const result=instrumentedCli(f,['activate','--status',receipt.id],`
    const read=fs.readFileSync;
    const lock=${JSON.stringify(lock)};
    const file=${JSON.stringify(receiptFile)};
    fs.readFileSync=function(target,...args){
      if(target===lock&&fs.existsSync(lock)){
        fs.writeFileSync(file+'.next',${JSON.stringify(JSON.stringify(receipt))});
        fs.renameSync(file+'.next',file);
        fs.unlinkSync(lock);
      }
      return read.call(fs,target,...args);
    };
  `);
  expect(result.status,result.stdout+result.stderr).toBe(0);
  const final=JSON.parse(result.stdout).data;
  expect(final.pending).toBeUndefined();
  expect(final.items.map(item=>item.error?.code||item.status)).toEqual(['succeeded','plan-stale','scan-high']);
});

it('honors cancellation before writing a single named Inbox Skill and returns its receipt',()=>{
  const f=workspace();
  addDirectory(f,'sample-one');
  const args=['activate','sample-one'];
  const preview=callCli(f,args);
  const applied=instrumentedCli(f,[...args,'--yes','--expect',preview.data.plan_ref],`
    const open=fs.openSync;
    const lock=${JSON.stringify(path.join(f.root,'private/local/ui-actions.lock'))};
    process.connected=true;
    process.send=(_message,done)=>done();
    fs.openSync=function(file,flags,...args){
      const fd=open.call(fs,file,flags,...args);
      if(file===lock&&flags==='wx')process.emit('message','cancel-activation');
      return fd;
    };
  `);
  const result=JSON.parse(applied.stdout);
  expect(result.data?.items.map(item=>item.error?.code||item.status)).toEqual(['not-run']);
  expect(applied.status,applied.stdout+applied.stderr).toBe(1);
  expect(result.data.run_id).toEqual(expect.any(String));
  expect(callCli(f,['activate','--status',result.data.run_id]).data.items).toEqual(result.data.items);
  expect(fs.existsSync(path.join(f.root,'skills/inbox/meta/sample-one/SKILL.md'))).toBe(true);
  expect(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(false);

  const retry=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref],{
    cwd:f.base,env:f.env,encoding:'utf8',timeout:20000
  });
  expect(retry.status,retry.stdout+retry.stderr).toBe(0);
  const [workspaceLine,success,receiptLine]=retry.stdout.trim().split(/\r?\n/);
  expect(workspaceLine).toBe('Workspace: '+f.root);
  expect(success).toBe('PASS activated sample-one.');
  expect(retry.stdout).toMatch(/^ {2}pitbox sync sample-one --target agents$/m);
  expect(receiptLine).toMatch(/^Activation receipt [0-9a-f-]{36}$/);
});
