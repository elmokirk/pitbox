import fs from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout,clearTimeout} from 'node:timers';
import {cli,server} from '../fixtures/isolated-cli.mjs';
import {loadWorkspace} from '../../scripts/lib/workspace.mjs';
import {withWorkspaceRead} from '../../scripts/lib/concurrency.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';

export function decodeToolReply(reply,name){
  if(reply.error)throw new Error(`MCP protocol error: ${name}`);
  const value=JSON.parse(reply.result.content[0].text);
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(`MCP invalid tool payload: ${name}`);
  if(reply.result.isError&&!value.error&&!value.errors?.length&&value.ok!==false)throw new Error(`MCP tool error without failure payload: ${name}`);
  return {id:reply.id,value};
}

export function requireCampaignOutcome(event,phase){
  if(event.outcome==='success')return;
  if(phase==='loaded'&&['busy_stale','intentional_conflict'].includes(event.outcome))return;
  throw new Error(`unexpected ${phase} campaign outcome: ${event.outcome}`);
}

export function isLoadedClientRead(event){
  return event.read===true&&event.phase==='loaded'&&event.outcome==='success'
    &&['reader','proposer','owner','installer'].includes(event.client);
}

export function seededPacing(seed,client,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  let state=seed>>>0;
  for(const character of client)state=(Math.imul(state,31)+character.charCodeAt(0))>>>0;
  return async(attempt=0)=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    await wait(1000+state%2001+Math.min(attempt,4)*1000);
  };
}

export async function readPair(method,cold,warm,pause){
  const session=await cold(method);
  try{
    if(pause)await pause();
    await warm(session,method);
  }finally{await session.close();}
}

// Readers keep issuing real requests during bounded writer retries. Sleeping
// intervals are never operation events and therefore cannot prove overlap.
export async function loadedBatch({reader,proposer,owner,installer,readerPause,proposerPause}){
  let writers=2;
  const write=async action=>{try{return await action();}finally{writers--;}};
  const read=async(action,pause)=>{
    for(let i=0;i<24&&(i<3||writers);i++){
      if(i)await pause();
      await action(i);
    }
  };
  return Promise.allSettled([read(reader,readerPause),read(proposer,proposerPause),write(owner),write(installer)]);
}

export async function reviewedOperation(invoke,args,phase,pacing){
  for(let attempt=0;attempt<(pacing?8:1);attempt++){
    if(attempt)await pacing(attempt-1);
    const preview=await invoke(args);
    requireCampaignOutcome(preview,phase);
    if(preview.outcome!=='success')continue;
    const plan=preview.value.data.plan_ref;
    if(!/^[a-f0-9]{64}$/.test(plan))throw new Error('invalid reviewed plan reference');
    const applyArgs=[...args,'--yes','--expect',plan];
    const applied=await invoke(applyArgs,{write:true});
    requireCampaignOutcome(applied,phase);
    if(applied.outcome==='success'||!pacing)return {applied,applyArgs};
  }
  return {applied:null};
}

export async function quiescentChecks(invoke){
  const checks=[];
  for(const args of [['validate'],['registry','check']]){
    try{checks.push({status:'fulfilled',value:await invoke(args)});}
    catch(reason){checks.push({status:'rejected',reason});}
  }
  return checks;
}

export function fourClientOverlap(events){
  const clients=['reader','proposer','owner','installer'];
  // An intersection begins at an operation start. Search all measured intervals,
  // not only the first (possibly very short) request of each logical client.
  for(const start_ms of events.map(e=>e.start_ms).sort((a,b)=>a-b)){
    const active=clients.map(client=>events.find(e=>e.client===client&&e.start_ms<=start_ms&&e.end_ms>start_ms));
    if(active.every(Boolean))return {start_ms,end_ms:Math.min(...active.map(e=>e.end_ms)),operation_ids:active.map(e=>e.operation_id)};
  }
  return null;
}

// Kill the fixture-owned process tree, including MCP's CLI child. Never leave a
// timed-out writer running while the test asserts integrity or removes its HOME.
function terminate(child){
  if(!child.pid)return;
  try{
    if(process.platform==='win32')execFileSync('taskkill',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore',timeout:5000});
    else process.kill(-child.pid,'SIGKILL');
  }catch{child.kill();}
}

export function percentile95(samples){
  if(samples.length<20)throw new Error(`incomplete latency class: ${samples.length}/20 samples`);
  return [...samples].sort((a,b)=>a-b)[Math.ceil(samples.length*.95)-1];
}

export function bundleSnapshot(f){
  return withWorkspaceRead(f.root,()=>{
    const records=loadWorkspace(f.root,{withBundleHashes:false});
    if(new Set(records.map(record=>record.manifest.name)).size!==records.length)throw new Error('duplicate canonical Skill names');
    return Object.fromEntries(records.map(record=>[record.manifest.name,{
      hash:hashTree(record.dir), lifecycle:record.manifest.lifecycle,
      payload_hash:hashTree(record.dir,{include:relative=>!['SKILL.md','skill.yaml'].includes(relative)}),
      manifest:record.manifest,
      version:record.manifest.version, actor:record.manifest.provenance_meta?.updated_by,
      text:fs.readFileSync(record.skillPath||`${record.dir}/SKILL.md`,'utf8')
    }]));
  });
}

export function campaignCli(f,args){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[cli,...args,'--json'],{cwd:f.base,env:f.env,windowsHide:true,shell:false,detached:process.platform!=='win32'});
    let output='',timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;terminate(child);},30000);
    child.stdout.on('data',data=>{output+=data;});child.stderr.resume();
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('close',code=>{
      clearTimeout(timer);
      if(timedOut)return reject(new Error('CLI operation exceeded 30 seconds'));
      try{resolve({...JSON.parse(output),exitCode:code});}
      catch{reject(new Error(`CLI returned invalid JSON (exit ${code})`));}
    });
  });
}

export function campaignSession(f){
  const child=spawn(process.execPath,[server],{cwd:f.base,env:f.env,windowsHide:true,shell:false,detached:process.platform!=='win32'});
  let sequence=0,buffer='',closed=false;
  const pending=new Map();
  const fail=error=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(error);}pending.clear();};
  child.stderr.resume();
  child.on('error',fail);
  const exited=new Promise(resolve=>child.once('close',()=>{closed=true;fail(new Error('MCP process closed'));resolve();}));
  child.stdout.on('data',data=>{
    buffer+=data;
    for(let newline;(newline=buffer.indexOf('\n'))>=0;){
      const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);
      try{
        const reply=JSON.parse(line),p=pending.get(reply.id);
        if(!p)continue;
        pending.delete(reply.id);clearTimeout(p.timer);p.resolve(reply);
      }catch{fail(new Error('MCP returned invalid JSON'));terminate(child);}
    }
  });
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    if(closed)return reject(new Error('MCP session already closed'));
    const id=++sequence;
    const timer=setTimeout(()=>{fail(new Error('MCP operation exceeded 30 seconds'));terminate(child);},30000);
    pending.set(id,{resolve,reject,timer});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  });
  return {
    async initialize(){
      const reply=await call('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'campaign-agent',version:'1'}});
      if(reply.error||!reply.result)throw new Error('MCP initialize failed');
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
      return reply;
    },
    async tool(name,args){
      const reply=await call('tools/call',{name,arguments:args});
      return decodeToolReply(reply,name);
    },
    async close(){if(!closed)terminate(child);await exited;}
  };
}
