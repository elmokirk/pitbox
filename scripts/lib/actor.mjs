import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Attribution is a client-reported label, never an authorization decision.
export function resolveActor({env=process.env,client,ui=false,upstream}={}){
  if(client!==undefined){
    const name=typeof client==='string'?client.toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64):'';
    return `mcp:${name||'agent'}`;
  }
  if(upstream!==undefined)return `upstream:${String(upstream).replace(/[^a-z0-9-]/gi,'-').slice(0,64)||'source'}`;
  if(ui||env.PITBOX_UI_BRIDGE==='1'&&env.PITBOX_ACTOR==='pitbox-ui')return 'pitbox-ui';
  const actor=env.PITBOX_ACTOR;
  if(actor===undefined)return 'cli';
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(actor)||actor.length>64||['cli','pitbox-ui'].includes(actor))throw new Error('PITBOX_ACTOR must be non-reserved kebab-case, at most 64 characters');
  return actor;
}

// How a change was confirmed ("via"): terminal, ui, non-interactive or request-approval. Like the actor, it records the
// channel; it never proves who sat at it.
//   terminal          a prompt in this run was answered yes on an interactive terminal (isInteractive)
//   ui, terminal with inherited: true
//                     a parent (the local UI or a confirmed Pitbox run) handed its confirmation to this child
//   request-approval  this child applies an agent request the owner approved in the parent run (request_id names it)
//   non-interactive   everything else, including a terminal run with --yes that asked nothing
// A parent hands its channel to a child with a one-time token: issueConfirmation() writes a random-named file under
// <workspace>/private/local/confirmations/ holding {via, plan_ref, request_id, parent pid, expires}, and passes only the name
// in PITBOX_CONFIRMATION. The child reads and deletes the file at first use and honours it only when plan_ref equals its
// own --expect, the token has not expired and its parent is still running; a request_id counts only while that
// request file is still pending. Each new token sweeps expired ones and those whose parent is gone.
// A guessed or copied environment value names no file. A process with the user's rights can still write such a file:
// this guards the normal path and naive injected instructions, not a deliberate imitation (see the trust model).
export const CONFIRMATION_ENV='PITBOX_CONFIRMATION';
const PLAN_REF=/^[0-9a-f]{64}$/;
const TOKEN=/^[0-9a-f]{48}$/;
const TOKEN_TTL_MS=15*60*1000;
const CHANNELS=['terminal','ui','non-interactive'];
const tokenFile=(root,token)=>path.join(root,'private','local','confirmations',token+'.json');

// One answer to "can Pitbox ask the person at this terminal": stdin, where the answer comes from, is a terminal.
// A pipe, a closed stdin or a CI job is not.
export function isInteractive(){return Boolean(process.stdin.isTTY);}

export function expectedPlan(argv=process.argv.slice(2)){
  const index=argv.lastIndexOf('--expect');
  const inline=argv.findLast(token=>token.startsWith('--expect='));
  const value=index>=0?argv[index+1]:inline?.slice('--expect='.length);
  return PLAN_REF.test(String(value))?value:null;
}

// issueConfirmation(root, {via, planRef, requestId}) -> {env, dispose}. Call it right before starting the child that
// applies planRef with --yes --expect planRef; call dispose() after the child exits (the child normally consumed it).
export function issueConfirmation(root,{via,planRef,requestId=null}){
  if(!CHANNELS.includes(via)||!PLAN_REF.test(String(planRef)))throw new Error('invalid confirmation');
  const token=crypto.randomBytes(24).toString('hex'),file=tokenFile(root,token);
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  sweepConfirmations(path.dirname(file));
  const data={via,plan_ref:planRef,request_id:requestId,parent:process.pid,expires:Date.now()+TOKEN_TTL_MS};
  fs.writeFileSync(file,JSON.stringify(data),{flag:'wx',mode:0o600});
  return {env:{[CONFIRMATION_ENV]:token},dispose(){try{fs.unlinkSync(file);}catch{}}};
}

const alive=pid=>{
  try{process.kill(pid,0);return true;}catch(error){return error.code==='EPERM';}
};
// Removes tokens that expired or whose issuing process is gone (a killed parent leaves its token behind).
function sweepConfirmations(dir){
  for(const name of fs.readdirSync(dir)){
    if(!/^[0-9a-f]{48}\.json$/.test(name))continue;
    const file=path.join(dir,name);
    try{
      const data=JSON.parse(fs.readFileSync(file,'utf8'));
      if(!(Date.now()<data.expires)||!Number.isInteger(data.parent)||!alive(data.parent))fs.unlinkSync(file);
    }catch{try{fs.unlinkSync(file);}catch{}}
  }
}

function pendingRequest(root,id){
  if(!/^[a-z0-9-]{1,200}$/.test(String(id)))return false;
  try{return JSON.parse(fs.readFileSync(path.join(root,'registry','_requests',id+'.json'),'utf8'))?.status==='pending';}
  catch{return false;}
}

let inherited;
function readInherited({env=process.env,argv}={}){
  if(inherited!==undefined)return inherited;
  inherited=null;
  const token=env[CONFIRMATION_ENV],root=env.PITBOX_ROOT;
  if(!TOKEN.test(String(token))||!root)return null;
  let data;
  try{data=JSON.parse(fs.readFileSync(tokenFile(root,token),'utf8'));}catch{return null;}
  finally{try{fs.unlinkSync(tokenFile(root,token));}catch{}}
  if(!data||data.plan_ref!==expectedPlan(argv)||!(Date.now()<data.expires)||!CHANNELS.includes(data.via))return null;
  if(Number.isInteger(data.parent)&&!alive(data.parent))return null;
  inherited={via:data.via,request_id:data.request_id&&pendingRequest(root,data.request_id)?data.request_id:null};
  return inherited;
}

let prompted=null;
export function recordConfirmation(via){prompted=via;}

// The channel of a High-findings confirmation this run holds: its own prompt, or a terminal or UI parent's token.
export function confirmationChannel(context){
  if(prompted)return prompted;
  const parent=readInherited(context);
  return parent&&['terminal','ui'].includes(parent.via)?parent.via:null;
}

export function requestApproval(context){
  const parent=readInherited(context);
  return parent?.request_id?{request_id:parent.request_id}:null;
}

// The channel came from a parent's token (logged as inherited: true next to via).
export function inheritedChannel(context){
  return !prompted&&readInherited(context)?.via||null;
}

export function resolveVia(context){
  const parent=readInherited(context);
  if(parent?.request_id)return 'request-approval';
  if(prompted)return prompted;
  return parent?.via||'non-interactive';
}
