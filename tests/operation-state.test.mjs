import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {expect,it,vi} from 'vitest';
import {operationStep,readOperations,recoverOperationLock,startOperation,trackOperation} from '../scripts/lib/operations.mjs';
import {acquireLock,reusedPid} from '../scripts/lib/concurrency.mjs';
import {newBatchReceipt,publicBatchReceipt} from '../scripts/lib/batch-receipt.mjs';
import {cli,isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';

it.each(['index','record','version'])('ignores corrupt operation %s and reports a warning',kind=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-op-state-'));
  try{
    const dir=path.join(root,'private/local/operations'),id=randomUUID();
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'index.json'),kind==='index'?'{':JSON.stringify({version:1,latest:id}));
    fs.writeFileSync(path.join(dir,id+'.json'),kind==='record'?'{':JSON.stringify({version:2,id}));
    expect(readOperations(root)).toMatchObject({current_operation:null,last_operation:null,warnings:[{type:'operation-state-invalid'}]});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

it.each(['missing','different-owner','expired','foreign-host'])('does not trust a live PID with a %s lock',kind=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-op-owner-'));
  try{
    const dir=path.join(root,'private/local/operations'),id=randomUUID(),host=os.hostname();
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({version:1,latest:id}));
    fs.writeFileSync(path.join(dir,id+'.json'),JSON.stringify({version:1,id,pid:process.pid,host,lock_token:'operation-owner',
      started_at:new Date(Date.now()-(kind==='expired'?90000000:0)).toISOString(),kind:'update --all',label:'Update Skills',
      done:1,total:2,done_items:['sample-skill'],status:'running'}));
    if(kind!=='missing')fs.writeFileSync(path.join(dir,'../ui-actions.lock'),JSON.stringify({pid:process.pid,
      token:kind==='different-owner'?'other-owner':'operation-owner',host:kind==='foreign-host'?'other-host':host}));
    expect(readOperations(root)).toMatchObject({current_operation:null,last_operation:{id,status:'interrupted',done_items:['sample-skill']}});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

it('recovers a stale local lock whose PID now belongs to a newer process',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-op-recycled-'));
  try{
    const dir=path.join(root,'private/local/operations'),id=randomUUID(),host=os.hostname();
    const lock=path.join(dir,'../ui-actions.lock');
    const old=new Date(Date.now()-3600000).toISOString();
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({version:1,latest:id}));
    fs.writeFileSync(path.join(dir,id+'.json'),JSON.stringify({version:1,id,pid:process.pid,host,lock_token:'operation-owner',
      started_at:old,kind:'update --all',label:'Update Skills',done:1,total:2,done_items:['sample-skill'],status:'running'}));
    fs.writeFileSync(lock,JSON.stringify({pid:process.pid,token:'operation-owner',host,acquired_at:old}));
    recoverOperationLock(root);
    expect(fs.existsSync(lock)).toBe(false);
    expect(readOperations(root)).toMatchObject({current_operation:null,last_operation:{id,status:'interrupted'}});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

it.each([
  ['adopt --all',['adopt','--all'],'foreign-tool'],
  ['sync-all',['sync-all','--skills','pitbox','--target','pi'],'pitbox'],
  ['deactivate-selected',['deactivate-selected','--skills','pitbox','--harness','pi'],'pitbox']
])('tracks %s independently',(kind,args,name)=>{
  const f=isolatedCli();
  try{
    writeSkill(path.join(f.home,'.claude','skills','foreign-tool'),'foreign-tool');
    f.apply(['init',f.root,'--adopt','none']);
    fs.mkdirSync(path.join(f.home,'.pi','agent'),{recursive:true});
    if(kind==='deactivate-selected')f.apply(['sync-all','--skills','pitbox','--target','pi']);
    const history=path.join(f.root,'private/local/operations');
    if(kind==='adopt --all'){
      fs.mkdirSync(history,{recursive:true});
      for(let index=0;index<12;index++)fs.writeFileSync(path.join(history,randomUUID()+'.json'),'{}');
    }
    f.apply(args);
    if(kind==='adopt --all')expect(fs.readdirSync(history).filter(file=>file!=='index.json')).toHaveLength(10);
    const {last_operation}=f.run(['status']).data;
    expect(last_operation).toMatchObject({version:1,kind,status:'succeeded',done:1,total:1,done_items:[name]});
    expect(fs.existsSync(path.join(f.root,'private/local/operations',last_operation.id+'.json'))).toBe(true);
  }finally{f.cleanup();}
},60000);

it('uses process start time, never elapsed lock age, to identify a reused PID',()=>{
  const acquired=Date.now()-48*60*60*1000;
  const owner={pid:12345,host:os.hostname(),acquired_at:new Date(acquired).toISOString()};
  const lookup=vi.fn(()=>acquired+2000);
  expect(reusedPid(owner,lookup)).toBe(true);
  expect(lookup).toHaveBeenCalledWith(owner.pid);
  expect(reusedPid(owner,()=>acquired-2000)).toBe(false);
  expect(reusedPid(owner,()=>{throw new Error('process information unavailable');})).toBe(false);
  expect(reusedPid({...owner,host:'remote-host'},lookup)).toBe(false);
  expect(lookup).toHaveBeenCalledTimes(1);
});

it.each(['ENOSPC','EACCES'])('continues a batch after %s saving progress and warns once',async code=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-op-checkpoint-'));
  const stderr=vi.spyOn(process.stderr,'write').mockImplementation(()=>true);
  try{
    const lock=acquireLock(path.join(root,'private/local/ui-actions.lock'));
    await trackOperation(()=>{
      startOperation(root,'activate','Activate Skills',2,{progress:'jsonl'},lock);
      const write=fs.writeFileSync;
      const fault=vi.spyOn(fs,'writeFileSync').mockImplementation((...args)=>{
        if(String(args[0]).endsWith('.tmp'))throw Object.assign(new Error('checkpoint unavailable'),{code});
        return write(...args);
      });
      try{
        operationStep('first-skill',1,['first-skill']);
        operationStep('second-skill',1,['second-skill']);
      }finally{fault.mockRestore();}
    })();
    const events=stderr.mock.calls.map(([line])=>JSON.parse(line));
    expect(events.flatMap(event=>event.warnings||[])).toMatchObject([{type:'operation-checkpoint-failed'}]);
    expect(readOperations(root).last_operation).toMatchObject({status:'succeeded',done:2,done_items:['first-skill','second-skill']});
  }finally{stderr.mockRestore();fs.rmSync(root,{recursive:true,force:true});}
});

it('keeps current progress when the previous operation file is corrupt',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-op-previous-'));
  const run=trackOperation(fn=>{
    const lock=acquireLock(path.join(root,'private/local/ui-actions.lock'));
    startOperation(root,'activate','Activate Skills',2,{},lock);
    fn();
  });
  try{
    await run(()=>{});
    const {id}=readOperations(root).last_operation;
    await run(()=>{
      fs.writeFileSync(path.join(root,'private/local/operations',id+'.json'),'{');
      expect(readOperations(root)).toMatchObject({current_operation:{status:'running'},last_operation:null,
        warnings:[{type:'operation-state-invalid'}]});
    });
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

it('keeps JSONL stderr parseable when a human-mode sync batch fails',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    fs.mkdirSync(path.join(f.env.CLAUDE_CONFIG_DIR,'skills'),{recursive:true});
    const args=['sync-all','--skills','pitbox','--target','claude-code'];
    const preview=f.run(args);
    fs.writeFileSync(path.join(f.env.PITBOX_NPM_CLI_DIR,'npx-cli.js'),"console.error('Fixture installer failed');process.exit(1);");
    const result=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref,'--progress','jsonl'],{
      cwd:f.root,env:f.env,encoding:'utf8',timeout:30000
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('FAIL');
    const events=result.stderr.trim().split('\n').map(line=>JSON.parse(line));
    expect(events.at(-1)).toMatchObject({last_operation:{kind:'sync-all',status:'failed'}});
  }finally{f.cleanup();}
});

it('rejects JSONL progress on a single Skill activation',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    const result=spawnSync(process.execPath,[cli,'activate','pitbox','--progress','jsonl','--json'],{
      cwd:f.root,env:f.env,encoding:'utf8'
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout).errors[0]).toMatchObject({code:'invalid-arguments',message:expect.stringContaining('batch apply')});
  }finally{f.cleanup();}
});

it('keeps the active writer PID private in activation receipts',()=>{
  const receipt={...newBatchReceipt([],'a'.repeat(64),[],[]),kind:'activate',pid:process.pid};
  expect(publicBatchReceipt(receipt)).not.toHaveProperty('pid');
});

it('shows bounded done items and terminal outcomes in human status',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    const dir=path.join(f.root,'private/local/operations'),id=randomUUID(),names=['first','second','third','fourth','fifth','sixth','seventh'];
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({version:1,latest:id}));
    for(const status of ['interrupted','partial','failed']){
      fs.writeFileSync(path.join(dir,id+'.json'),JSON.stringify({version:1,id,status,kind:'activate',label:'Activate Skills',
        started_at:new Date().toISOString(),done:7,total:9,done_items:names,recovery_preview:'pitbox activate eighth ninth'}));
      const result=spawnSync(process.execPath,[cli,'status'],{cwd:f.root,env:f.env,encoding:'utf8'});
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('Last run '+status+': Activate Skills stopped at 7/9.');
      expect(result.stdout).toContain('Done: first, second, third, fourth, fifth +2 more.');
      expect(result.stdout).toMatch(/Next: pitbox activate eighth ninth$/m);
    }
    fs.writeFileSync(path.join(dir,id+'.json'),JSON.stringify({version:1,id,status:'partial',kind:'deactivate-selected',label:'Remove Skills',
      started_at:new Date().toISOString(),done:1,total:2,done_items:['first'],recovery_preview:'rm -rf /'}));
    const unsafe=spawnSync(process.execPath,[cli,'status'],{cwd:f.root,env:f.env,encoding:'utf8'});
    expect(unsafe.stdout).toMatch(/Next: preview your selection again.$/m);
    expect(unsafe.stdout).not.toContain('rm -rf');
  }finally{f.cleanup();}
});
