import fs from 'node:fs';
import {removePath} from './fs-safe.mjs';
import os from 'node:os';
import path from 'node:path';
import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';
import {redact} from './redact.mjs';
import {SOURCE_ID_PATTERN} from './source-id.mjs';
import {ACTION_LOCK_STALE_MS,alive,acquireLock,atomicWriteFile,reusedPid} from './concurrency.mjs';

const directory=root=>path.join(root,'private','local','operations');
const lockFile=root=>path.join(root,'private','local','ui-actions.lock');
const host=os.hostname();
const version=1;
const idPattern=/^[a-f0-9-]{36}$/;
const maxAge=24*60*60*1000;
const recoveryCommands={
  'update --all':'pitbox update --all --check',
  activate:null,
  'sync-all':'pitbox sync-all',
  'adopt --all':'pitbox adopt --all',
  'deactivate-selected':null // no safe generic command without the saved preview
};
const recoveryHints={
  'update --all':'Completed updates are kept. Check upstream changes again before applying the rest.',
  activate:'Completed activations are kept. Review the saved results or preview the selection again.',
  'sync-all':'Completed installations are kept. Review the remaining installations before resuming.',
  'adopt --all':'Completed imports are kept in Inbox. Preview the remaining installed Skills before importing them.',
  'deactivate-selected':'Completed removals are kept. Review the remaining Skills and their targets before resuming.'
};
const stateWarning={type:'operation-state-invalid',message:'Operation history is unreadable or uses an unsupported format. Move the operations directory aside when no batch is running, or start a new batch to rebuild the index.'};
const operationScope=new AsyncLocalStorage();

function readJson(file){
  try{return JSON.parse(fs.readFileSync(file,'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw error;return undefined;}
}

function validId(id){return typeof id==='string'&&idPattern.test(id);}

function readRecord(root,id){
  if(!validId(id))throw new Error('Invalid operation ID');
  const record=readJson(path.join(directory(root),id+'.json'));
  if(record?.version!==version||record.id!==id||!Object.hasOwn(recoveryCommands,record.kind)||
    typeof record.label!=='string'||!Number.isFinite(Date.parse(record.started_at))||
    !Number.isSafeInteger(record.done)||!Number.isSafeInteger(record.total)||!Array.isArray(record.done_items)||
    !['running','succeeded','partial','failed','interrupted','cancelled'].includes(record.status))throw new Error('Invalid operation record');
  if(record.status==='interrupted')return interruptedRecord(record);
  return ['partial','failed','cancelled'].includes(record.status)?{...record,recovery_command:recoveryCommand(record),recovery_hint:recoveryHints[record.kind]}:record;
}



function matchesLock(record,lock){
  return record.host===host&&lock?.host===host&&record.pid===lock.pid&&
    typeof record.lock_token==='string'&&record.lock_token===lock.token;
}

function recoveryCommand(record){
  if(record.kind==='activate'&&record.recovery_preview==='pitbox activate --clean-inbox')return record.recovery_preview;
  if(validId(record.receipt)){
    if(record.kind==='activate')return 'pitbox activate --status '+record.receipt;
    if(['sync-all','deactivate-selected'].includes(record.kind))return 'pitbox '+record.kind+' --resume '+record.receipt;
  }
  const name='[a-z0-9][a-z0-9-]*';
  const previews={
    activate:new RegExp('^pitbox activate (?:--clean-inbox|--source '+SOURCE_ID_PATTERN+'|'+name+'(?: '+name+')*)$'),
    'deactivate-selected':new RegExp('^pitbox deactivate-selected --skills '+name+'(?:,'+name+')*(?: --harness '+name+'(?:,'+name+')*)?$')
  };
  return previews[record.kind]?.test(record.recovery_preview)?record.recovery_preview:recoveryCommands[record.kind]??null;
}

function interruptedRecord(record){
  return {...record,status:'interrupted',phase:'finished',eta_seconds:null,
    recovery_command:recoveryCommand(record),recovery_hint:recoveryHints[record.kind]};
}

function loadOperations(root){
  const empty={current_operation:null,last_operation:null};
  try{
    const index=root?readJson(path.join(directory(root),'index.json')):undefined;
    if(index===undefined)return empty;
    if(index?.version!==version)throw new Error('Invalid operation index');
    const latest=readRecord(root,index.latest);
    if(latest.status!=='running')return {...empty,last_operation:latest};
    const lock=readJson(lockFile(root));
    if(matchesLock(latest,lock)&&Date.now()-Date.parse(latest.started_at)<maxAge&&alive(latest.pid)){
      try{return {current_operation:{...latest,cancel_requested:fs.existsSync(cancellationFile(root,latest.id))},last_operation:index.previous?readRecord(root,index.previous):null};}
      catch{return {current_operation:{...latest,cancel_requested:fs.existsSync(cancellationFile(root,latest.id))},last_operation:null,warnings:[stateWarning]};}
    }
    return {...empty,last_operation:interruptedRecord(latest)};
  }catch{
    return {...empty,warnings:[stateWarning]};
  }
}

function publicRecord(record){
  if(!record)return null;
  const fields={...record};
  for(const key of ['pid','host','lock_token','recovery_preview'])delete fields[key];
  return fields;
}

export function readOperations(root){
  const {current_operation,last_operation,...details}=loadOperations(root);
  return {...details,current_operation:publicRecord(current_operation),last_operation:publicRecord(last_operation)};
}

export function readOperationState(root){
  const {current_operation}=readOperations(root);
  return current_operation?{operation_running:true,current_operation}:{};
}

export function interruptedLockOwner(root,{checkReused=false}={}){
  const {current_operation:current,last_operation:last}=loadOperations(root);
  const record=current||(last?.status==='interrupted'?last:null);
  if(record)return owner=>matchesLock(record,owner)&&(!alive(owner.pid)||(checkReused&&Date.now()-Date.parse(owner.acquired_at)>=ACTION_LOCK_STALE_MS&&reusedPid(owner)));
}

function persistInterrupted(root,operation){
  if(operation?.status==='interrupted')atomicWriteFile(path.join(directory(root),operation.id+'.json'),JSON.stringify(operation));
}

export function recoverOperationLock(root){
  const recoverOwner=interruptedLockOwner(root,{checkReused:true});
  const file=lockFile(root);
  if(recoverOwner&&fs.existsSync(file))acquireLock(file,{staleMs:Infinity,recoverOwner}).release?.();
  persistInterrupted(root,loadOperations(root).last_operation);
}

function duration(seconds){
  if(seconds<60)return seconds+' sec';
  return Math.round(seconds/60)+' min';
}

function operationTiming(record){
  const source=record.source==='ui'?'the web UI':record.source==='cli'?'the CLI':'an unknown client';
  const seconds=Math.max(0,Math.floor((Date.now()-Date.parse(record.started_at))/1000));
  return {
    source,
    seconds,
    elapsed:Number.isFinite(seconds)?duration(seconds)+' ago':null,
    eta:record.eta_seconds==null?'time left unknown':'about '+duration(record.eta_seconds)+' left'
  };
}

export function operationSummary(record){
  const {source,elapsed,eta}=operationTiming(record);
  return record.label+', '+record.done+'/'+record.total+', '+eta+', '+(elapsed?'started '+elapsed+' from '+source:'elapsed unknown');
}

export const busyHints={
  cli:'Run pitbox status to follow it.',
  ui:'Follow it in Operations.',
  mcp:'Call registry_status to follow it.'
};

export function currentOperationDetails(record){
  if(!record||typeof record.id!=='string'||typeof record.label!=='string'||
    !Number.isSafeInteger(record.done)||!Number.isSafeInteger(record.total)||
    (record.eta_seconds!=null&&!Number.isFinite(record.eta_seconds))||
    !['ui','cli'].includes(record.source)||typeof record.started_at!=='string')return null;
  const {id,label,done,total,eta_seconds,source,started_at,current_item}=record;
  return {id,label,done,total,eta_seconds:eta_seconds??null,source,started_at,...(typeof current_item==='string'?{current_item}:{})};
}

export function operationBusy(current,{command,started_at}={}){
  const {source,seconds,elapsed,eta}=operationTiming(current||{started_at});
  const waitSeconds=Math.max(0,Math.ceil(ACTION_LOCK_STALE_MS/1000-seconds));
  const label=current?.label||(command?"A Pitbox command ('"+command+"')":'Another Pitbox action');
  const progress=current?current.done+'/'+current.total+', '+eta:'progress unknown';
  const started=current
    ?(elapsed?'Started from '+source+' '+elapsed+'.':'Started from '+source+'. Elapsed unknown.')
    :(elapsed?'Started '+elapsed+'.':'Elapsed unknown.');
  const recovery=current?'':Number.isFinite(waitSeconds)&&waitSeconds>0
    ?' If the local owner is gone, the stale lock clears in about '+duration(waitSeconds)+'; retry then.'
    :' If the local owner is gone, the stale lock clears on the next retry.';
  const message=label+' is running ('+progress+'). '+started+
    ' Pitbox runs one write at a time.'+recovery+' (workspace-busy)';
  return Object.assign(new Error(message),{code:'workspace-busy',hint:busyHints.cli,current_operation:currentOperationDetails(current)});
}

function progress(active){
  if(!active.progress)return;
  writeProgress(JSON.stringify(readOperations(active.root)));
}

function writeProgress(line){
  try{
    if(!process.stderr.listeners('error').includes(ignoreProgressError))process.stderr.on('error',ignoreProgressError);
    process.stderr.write(line+'\n');
  }
  catch{ /* A closed progress consumer must not stop the write. */ }
}

function save(active,final=false){
  const {root,record}=active;
  try{atomicWriteFile(path.join(directory(root),record.id+'.json'),JSON.stringify(record));}
  catch(error){
    if(final)throw error;
    if(!active.checkpointWarned){
      active.checkpointWarned=true;
      const warning={type:'operation-checkpoint-failed',message:'Pitbox could not save a progress checkpoint. The batch is still running.'};
      if(active.progress){
        const view=readOperations(root);
        writeProgress(JSON.stringify({...view,warnings:[...(view.warnings||[]),warning]}));
      }else writeProgress('WARN '+warning.message);
    }
    return;
  }
  progress(active);
}

function pruneOperations(root,keep){
  try{
    const dir=directory(root);
    const entries=fs.readdirSync(dir).filter(file=>file.endsWith('.json')&&validId(file.slice(0,-5)))
      .map(file=>({id:file.slice(0,-5),mtime:fs.statSync(path.join(dir,file)).mtimeMs}))
      .sort((a,b)=>b.mtime-a.mtime);
    const recent=new Set([...keep.filter(Boolean)]);
    for(const entry of entries){
      if(recent.has(entry.id))continue;
      if(recent.size<10)recent.add(entry.id);
      else{
        removePath(path.join(dir,entry.id+'.json'),{force:true});
        removePath(cancellationFile(root,entry.id),{force:true});
      }
    }
  }catch{ /* History cleanup must not prevent a new batch. */ }
}

export function ownsOperationLock(root){return operationScope.getStore()?.active?.root===root;}

export function startOperation(root,kind,label,total,opts,lock){
  const {last_operation:last}=loadOperations(root);
  persistInterrupted(root,last);
  const record={version,id:randomUUID(),kind,label,started_at:new Date().toISOString(),pid:process.pid,
    host,lock_token:lock.token,source:process.env.PITBOX_UI_BRIDGE==='1'?'ui':'cli',phase:'applying',
    recovery_preview:opts.recoveryPreview,planned_items:opts.operationItems,remaining_items:opts.operationItems,planned_targets:opts.operationTargets,done:0,total,done_items:[],eta_seconds:null,current_item:null,status:'running',receipt:null};
  if(opts.operationInstallations){
    record.completed_installations=[];
    record.remaining_installations=opts.operationInstallations;
  }
  atomicWriteFile(path.join(directory(root),record.id+'.json'),JSON.stringify(record));
  atomicWriteFile(path.join(directory(root),'index.json'),JSON.stringify({version,latest:record.id,previous:last?.id}));
  const active={root,record,progress:opts.progress==='jsonl',release:lock.release};
  operationScope.getStore().active=active;
  lock.release=()=>{};
  pruneOperations(root,[record.id,last?.id]);
  progress(active);
}

function ignoreProgressError(){ /* The operation is persisted even if stderr is closed. */ }

function cancellationFile(root,id){
  return path.join(directory(root),id+'.cancel');
}

export function requestOperationCancel(root,id){
  if(!validId(id)||loadOperations(root).current_operation?.id!==id)return false;
  const file=cancellationFile(root,id);
  atomicWriteFile(file,'cancel');
  if(loadOperations(root).current_operation?.id!==id)removePath(file,{force:true});
  return true;
}

export function operationShouldStop(){
  const active=operationScope.getStore()?.active;
  if(!active||active.record.done>=active.record.total||!fs.existsSync(cancellationFile(active.root,active.record.id)))return false;
  active.cancelConsumed=true;
  return true;
}

export function operationCancelConsumed(){return Boolean(operationScope.getStore()?.active?.cancelConsumed);}

export function operationCancelledExit(){
  const active=operationScope.getStore()?.active;
  if(active)active.cancelExit=true;
  process.exitCode=1;
}

export function operationStageProgress(name,processed){
  const active=operationScope.getStore()?.active;
  if(!active)return;
  const {record}=active;
  const now=Date.now();
  active.stagingStartedAt??=now;
  record.current_item=name;
  record.processed=processed;
  if(processed)record.eta_seconds=Math.max(1,Math.ceil((now-active.stagingStartedAt)/1000*(record.total-processed)/processed));
  save(active);
}

export function operationStep(current_item,done=0,completed=[],remaining,installations){
  const active=operationScope.getStore()?.active;
  if(!active)return;
  const {record}=active;
  record.current_item=current_item;
  record.done+=done;
  if(installations){
    record.completed_installations.push(...installations.completed);
    record.remaining_installations=installations.remaining;
  }
  if(remaining)record.remaining_items=remaining;
  else if(done&&record.remaining_items)record.remaining_items=record.remaining_items.filter(name=>name!==current_item);
  for(const name of completed)if(!active.completed?.has(name)){
    (active.completed??=new Set()).add(name);
    record.done_items.push(name);
  }
  if(record.done)record.eta_seconds=Math.max(0,Math.ceil((Date.now()-Date.parse(record.started_at))/1000*(record.total-record.done)/record.done));
  save(active);
}

export function operationReceipt(receipt,status){
  const active=operationScope.getStore()?.active;
  if(!active)return;
  active.record.receipt=receipt;
  active.status=status;
  save(active);
}

export function operationSkipped(items){
  const active=operationScope.getStore()?.active;
  if(active&&items.length)active.record.skipped_items=[...new Set([...(active.record.skipped_items||[]),...items])];
}

export function operationErrors(errors){
  const active=operationScope.getStore()?.active;
  if(!active||!errors?.length)return;
  active.record.errors=redact(errors.filter(Boolean).map(({skill,source,code,message,hint})=>({
    skill,source,code:code||'operation-failed',message:message||'Pitbox could not finish this action.',hint:hint||'Review the affected item before retrying.'
  })),{root:active.root,hideUrls:true});
}

function finishOperation(active,failed){
  if(!active)return;
  const {record,status,release}=active;
  try{
    delete record.processed;
    const didFail=record.errors?.length||(failed&&status!=='cancelled'&&!active.cancelExit);
    const outcome=didFail?(record.done_items.length?'partial':'failed')
      :active.cancelConsumed?'cancelled':status||'succeeded';
    Object.assign(record,{status:outcome,
      phase:'finished',finished_at:new Date().toISOString(),current_item:null,eta_seconds:null});
    save(active,true);
  }finally{
    try{removePath(cancellationFile(active.root,record.id),{force:true});}
    finally{release();}
  }
}

export function trackOperation(command){
  return (...args)=>operationScope.run({},async()=>{
    let failed=true;
    try{
      const result=await command(...args);
      failed=Boolean(process.exitCode);
      return result;
    }catch(error){
      operationErrors([{code:error?.code,message:'Pitbox could not finish this action.',hint:error?.hint}]);
      throw error;
    }finally{
      const scope=operationScope.getStore();
      const {active}=scope;
      delete scope.active;
      finishOperation(active,failed);
    }
  });
}
