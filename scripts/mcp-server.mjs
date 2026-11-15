#!/usr/bin/env node
import module from 'node:module';
if(!process.env.NODE_DISABLE_COMPILE_CACHE)module.enableCompileCache?.();
// Pitbox MCP server (stdio JSON-RPC 2.0, protocol 2024-11-05 style).
// Thin wrapper over pitbox read-only commands + a request-gate for mutations.
// Reads use current caches, live data or the deterministic CLI; mutations only queue requests.
import fs from 'node:fs';
import {resolveActor} from './lib/actor.mjs';
let initializedClient='',requestActor='mcp:agent';
import path from 'node:path';
import os from 'node:os';
import {acquireLock,atomicWriteFile} from './lib/concurrency.mjs';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {validateProposal} from './lib/proposal-paths.mjs';
import {parseRequest,staleness,isRequestId,requestCompleted} from './lib/requests.mjs';
import {readBoundedFile} from './lib/hashing.mjs';
import {tagVocabulary} from './lib/labels.mjs';
import {assertExternalWorkspace} from './lib/workspace-boundary.mjs';
import {root as ROOT,NO_WORKSPACE_MESSAGE,PACKAGE_DIR} from './lib/cli/core.mjs';
import {skillDetail,readInstallStatus} from './lib/skill-detail.mjs';

// Shared resolver (PITBOX_ROOT or upward search from cwd); null = no workspace, tool calls fail below.
const REQUESTS_DIR=ROOT&&path.join(ROOT,'registry','_requests');
const PROTOCOL='2024-11-05';
const KEBAB=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKILLCTL_TIMEOUT_MS=60000;
const MAX_REQUEST_BYTES=1024*1024;
const MAX_PROPOSAL_FILE_BYTES=256*1024;
const MAX_PROPOSAL_FILES=30;
const MAX_PROPOSAL_QUESTIONS=20;
const MAX_TEXT_CHARS=1024;

function run(args,{timeoutMs=SKILLCTL_TIMEOUT_MS}={}){
  const r=spawnSync(process.execPath,[path.join(PACKAGE_DIR,'scripts','skillctl.mjs'),...args],{
    encoding:'utf8',timeout:timeoutMs,env:{...process.env,PITBOX_ROOT:ROOT},shell:false,cwd:ROOT
  });
  return {code:r.status??1,out:(r.stdout||''),err:(r.stderr||'')};
}

const MAX_SEARCH_K=50;

function search(query,requestedK=5){
  const k=Math.min(MAX_SEARCH_K,Math.max(1,Math.trunc(Number(requestedK))||5));
  // Tokens starting with '-' would be parsed as pitbox options.
  const words=String(query).split(/\s+/).filter(word=>word&&!word.startsWith('-'));
  const r=run(['search',...words,'--k',String(k),'--json']);
  try{
    const env=JSON.parse(r.out);
    if(env&&env.schema_version===1&&env.command==='search')return env;
    return {errors:[{code:'unexpected-envelope',message:'search --json returned a non-envelope payload'}]};
  }catch{
    return {errors:[{code:'search-json-parse-failed',message:'search --json output was not valid JSON'}]};
  }
}

function lifecycleRequest({skill,action,reason='',targets=[],agent='mcp-agent'}={}){
  if(!skill||!['activate','deactivate','sync','unsync'].includes(action))return {error:'invalid request: need skill + action in [activate,deactivate,sync,unsync]'};
  if(typeof skill!=='string'||skill.length>100||!KEBAB.test(skill))return {error:'skill must be a bounded kebab-case name'};
  if(typeof reason!=='string'||reason.length>MAX_TEXT_CHARS)return {error:'reason must be a string (max 1024 chars)'};
  if(!Array.isArray(targets)||targets.length>16||targets.some(t=>typeof t!=='string'||!KEBAB.test(t)))return {error:'targets must be up to 16 harness IDs'};
  if(action==='unsync'&&!targets.length)return {error:'unsync requires explicit targets; ask the agent to re-request with targets'};
  if(typeof agent!=='string'||agent.length>64||!KEBAB.test(agent))return {error:'agent must be a kebab-case name (max 64 chars)'};
  const lock=acquireLock(path.join(ROOT,'registry','request-queue.lock'));
  if(lock.locked)return {queued:false,error:'request queue busy',retry:'retry shortly'};
  try{
    fs.mkdirSync(REQUESTS_DIR,{recursive:true});
    const day=new Date().toISOString().slice(0,10),limits=readSettings().preferences?.requests||{};
    const positive=(value,fallback)=>Number.isInteger(value)&&value>0?value:fallback;
    const perAgent=positive(limits.rate_limit_per_agent,5),global=positive(limits.rate_limit_global,20);
    const files=fs.readdirSync(REQUESTS_DIR).filter(file=>file.startsWith('req-')&&file.endsWith('.json'));
    reconcileDecisions(files);
    let today=0,agentToday=0,pending=0;
    for(const file of files){
      const stat=fs.lstatSync(path.join(REQUESTS_DIR,file));
      if(!stat.isFile()||stat.isSymbolicLink())continue;
      const metadata=/^req-(\d{4}-\d{2}-\d{2})-(.+)-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.json$/.exec(file);
      if((metadata?.[1]||stat.mtime.toISOString().slice(0,10))===day){today++;if(!metadata||metadata[2]===agent)agentToday++;}
      if(!fs.existsSync(path.join(REQUESTS_DIR,file.slice(0,-5)+'.resolved')))pending++;
    }
    if(today>=global||agentToday>=perAgent)return {queued:false,error:`rate limit: request daily cap reached (${perAgent} per agent, ${global} globally)`,retry:'tomorrow or ask the owner to review preferences.requests'};
    if(pending>=50)return {queued:false,error:'pending request cap (50) reached',retry:'ask the owner to review pending requests'};
    const id=`req-${day}-${agent}-${randomUUID()}`;
    const req={id,requested_at:new Date().toISOString(),skill,action,reason,targets:[...new Set(targets)],requested_by:agent,actor:requestActor,status:'pending',machine:machineName()};
    atomicWriteFile(path.join(REQUESTS_DIR,id+'.json'),JSON.stringify(req,null,2));
    return {queued:true,request_id:id,note:`Request ${id} queued for human approval - the workspace owner approves via UI or CLI. No mutation performed. Check later with request_status {id: "${id}"}.`};
  }finally{lock.release();}
}

function registryStatus(a){
  const status=readInstallStatus(ROOT);
  if(status.error)return status;
  try{
    const j=status.report;
    const f=String(a?.name||'').toLowerCase();
    const skills=(j.skills||[]).filter(s=>!f||s.name.toLowerCase().includes(f));
    return {generated:j.generated,total:skills.length,skills,tag_vocabulary:j.tag_vocabulary||tagVocabulary(j.skills||[]),load_failures:j.load_failures,...status.freshness};
  }catch(e){return {error:e.message};}
}
function driftReport(){
  const hint='run pitbox harness audit --json to refresh the projection';
  try{
    return {...JSON.parse(fs.readFileSync(path.join(ROOT,'registry','harness-audit.json'),'utf8')),stale:true,hint};
  }catch(e){
    return {error:'harness-audit-missing',stale:true,hint};
  }
}

function requestStatus({id}={}){
  if(!isRequestId(id))return {error:'invalid request ID'};
  const file=path.join(REQUESTS_DIR,id+'.json');
  try{
    // Do not follow a linked queue, a linked request, or oversized draft content.
    if(fs.lstatSync(REQUESTS_DIR).isSymbolicLink()||!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink())return {error:`request unavailable: ${id}`};
    const request=parseRequest(readBoundedFile(file,'utf8',ROOT),id+'.json');
    if(!request||request.id!==id)return {error:`corrupt request: ${id}`};
    let status=request.status;
    if(!['pending','approved','denied','expired'].includes(status))return {error:`unsupported request status: ${id}`};
    const expiry=Date.parse(request.expires_at||'');
    const ttlDays=request.kind==='propose_skill'?proposalTtlDays():7;
    if(status==='pending'&&(Number.isFinite(expiry)?expiry<=Date.now():staleness(request,Date.now(),ttlDays).stale))status='expired';
    const reason=String(request.decision_reason||'');
    const completed=requestCompleted(request,ROOT);
    const done=request.action==='activate'?`${request.skill} is active.`
      :request.action==='deactivate'?`${request.skill} is staged.`
      :`${request.skill} ${request.action==='unsync'?'is removed from':'is installed in'} ${request.targets.join(', ')}.`;
    const next_step=status==='pending'?'Wait for the owner to review this request.'
      :status==='denied'?(reason?`Denied: ${reason}. Do not retry without a new reason.`:'Denied by the owner without a reason. Ask the owner before filing again.')
      :status==='expired'?'Expired; ask the owner whether a new request is needed.'
      :completed?`Approved and done: ${done}`
      :request.action==='propose'?'Approved; proposal files were applied. Ask the owner about activation or installation.'
      :'Approved; ask the owner to review and run the approved action. Approval alone does not install or remove a Skill.';
    return {id,kind:request.kind||'lifecycle_request',action:request.action,skill:request.skill,status,completed,decided_at:request.decided_at||null,reason,request_reason:String(request.reason||''),next_step};
  }catch(error){return {error:error.code==='ENOENT'?`unknown request: ${id}`:`request unavailable: ${id}`};}
}

const TOOLS=[
  {name:'registry_status',description:'Read current skills, lifecycle, provenance and installed harnesses from live metadata. Never hashes bundles or writes projections; source is live and stale is false on success.',inputSchema:{type:'object',properties:{name:{type:'string',description:'optional skill name or substring filter'}},required:[]},handler:registryStatus},
  {name:'registry_search',description:'CLI-backed BM25 lexical ranking over Skill names, descriptions, labels and Libraries. Returns top-K matches; it does not auto-install or trim an Agent context.',inputSchema:{type:'object',properties:{query:{type:'string'},k:{type:'number',default:5}},required:['query']},handler:a=>search(a.query,a.k||5)},
  {name:'skill_detail',description:'Read current metadata and the first 4000 characters of SKILL.md (maximum file size 1 MiB) from the same live read. Never writes projections.',inputSchema:{type:'object',properties:{name:{type:'string'}},required:['name']},handler:a=>skillDetail(ROOT,a.name)},
  {name:'lifecycle_request',description:'REQUEST a lifecycle change (activate/deactivate/sync/unsync a skill). This NEVER mutates directly. Unsync requires explicit targets. Defaults: 5 requests/day per agent label, 20 globally, 50 pending.',inputSchema:{type:'object',properties:{skill:{type:'string'},action:{type:'string',enum:['activate','deactivate','sync','unsync']},targets:{type:'array',items:{type:'string'},description:'harness IDs; required for unsync'},agent:{type:'string',description:'unauthenticated kebab-case label; defaults to mcp-agent'},reason:{type:'string'}},required:['skill','action']},handler:a=>lifecycleRequest(a)},
  {name:'propose_skill',description:'PROPOSE a skill draft for the registry. Non-blocking: your local skill stays fully functional; this only queues a draft for human review, never auto-activated. Payload: name, description, files [{path,content}] (SKILL.md required), questions [{q}], agent (an unauthenticated kebab-case label). Defaults: 5/day per label, 20/day globally (preferences.propose.rate_limit_global), 50 pending proposals.',inputSchema:{type:'object',properties:{name:{type:'string',description:'proposed skill name (kebab-case)'},description:{type:'string',description:'SKILL.md description text'},files:{type:'array',items:{type:'object',properties:{path:{type:'string'},content:{type:'string'}},required:['path','content']},description:'[{path,content}] - SKILL.md required'},questions:{type:'array',items:{type:'object',properties:{q:{type:'string'}},required:['q']},description:'[{q}] clarifying questions for the owner'},reason:{type:'string'},agent:{type:'string',description:'an unauthenticated kebab-case label, not proof of identity'}},required:['name','description','agent']},handler:a=>proposeSkill(a)},
  {name:'drift_report',description:'Read the existing harness audit snapshot including per-target installation state, invalid reasons, versions and router_guarantee. Never writes; returns stale and the CLI command to refresh it explicitly.',inputSchema:{type:'object',properties:{},required:[]},handler:driftReport},
  {name:'sync_request',description:'REQUEST installing a registry skill into named harness targets (sync). This NEVER mutates directly. Shares lifecycle_request daily and pending limits.',inputSchema:{type:'object',properties:{skill:{type:'string'},targets:{type:'array',items:{type:'string'},description:'harness ids, e.g. [claude-code, codex]'},agent:{type:'string',description:'unauthenticated kebab-case label; defaults to mcp-agent'},reason:{type:'string'}},required:['skill']},handler:a=>lifecycleRequest({...a,action:'sync'})},
  {name:'pack_list',description:'List workspace Pack definitions through the read-only CLI. Export stays CLI-only and requires owner approval.',inputSchema:{type:'object',properties:{},required:[]},handler:()=>JSON.parse(run(['pack','list','--json']).out)},
  {name:'request_status',description:'Read a queued request by ID: pending, approved, denied or expired, owner reason, derived completion and next step. Approval of lifecycle/sync requests does not execute the action. Never writes.',inputSchema:{type:'object',properties:{id:{type:'string',description:'Request ID returned by lifecycle_request, sync_request or propose_skill'}},required:['id'],additionalProperties:false},handler:requestStatus}
];

function readSettings(){
  try{
    const text=fs.readFileSync(path.join(ROOT,'registry','pitbox.settings.json'),'utf8');
    return JSON.parse(text.replace(/^\uFEFF/,''));
  }catch{
    return {};
  }
}
const proposalTtlDays=()=>Number(readSettings().preferences?.propose?.ttl_days)||7;

const machineName=()=>os.hostname();

// Governance trail shared with pitbox (JSONL); a failed append must never fail the tool call.
function appendOp(entry){
  try{
    const line=JSON.stringify({ts:new Date().toISOString(),...entry,agent:'pitbox',actor:requestActor,machine:machineName()})+'\n';
    fs.appendFileSync(path.join(ROOT,'registry','operations.jsonl'),line,'utf8');
  }catch{}
}

// Bounded repair of legacy decisions and interrupted decision writes. Daily counts use the
// request filenames/stat regardless of these markers. Never follow links or read unbounded drafts.
let reconciledProposals=false;
function reconcileDecisions(files){
  let bytes=0,examined=0;
  for(const file of files){
    if(examined>=1000||bytes>=8*1024*1024)break;
    const request=path.join(REQUESTS_DIR,file),marker=request.slice(0,-5)+'.resolved';
    if(fs.existsSync(marker))continue;
    examined++;
    try{
      const stat=fs.lstatSync(request);
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_REQUEST_BYTES||bytes+stat.size>8*1024*1024)continue;
      bytes+=stat.size;
      const status=JSON.parse(fs.readFileSync(request,'utf8')).status;
      if(typeof status==='string'&&status!=='pending')fs.writeFileSync(marker,'',{flag:'wx'});
    }catch{} // Invalid drafts remain conservatively pending; owner review can resolve them.
  }
}

function proposeSkill({name,description='',files=[],questions=[],reason='',agent=''}={}){
  if(typeof agent!=='string'||agent.length>64||!KEBAB.test(agent))return {error:'agent must be a kebab-case name (max 64 chars)'};
  if(typeof name!=='string'||name.length>100||!KEBAB.test(name))return {error:'invalid skill name (bounded kebab-case required)'};
  if(typeof description!=='string'||!description.trim()||description.length>2048)return {error:'description is required (max 2048 chars)'};
  if(typeof reason!=='string'||reason.length>MAX_TEXT_CHARS)return {error:'reason must be a string (max 1024 chars)'};
  if(!Array.isArray(files)||!files.length)return {error:'files[] required (at least SKILL.md)'};
  if(files.length>MAX_PROPOSAL_FILES)return {error:'too many files (max 30)'};
  for(const file of files){
    if(!file||typeof file!=='object'||Array.isArray(file)||typeof file.path!=='string'||typeof file.content!=='string'||Object.keys(file).some(key=>!['path','content'].includes(key)))return {error:'files[] entries require only string path and content'};
    if(file.content.length>MAX_PROPOSAL_FILE_BYTES)return {error:`file too large: ${file.path} (max 256KB)`};
  }
  try{validateProposal(name,files);}catch(error){return {error:error.message};}
  if(!Array.isArray(questions)||questions.length>MAX_PROPOSAL_QUESTIONS||questions.some(question=>!question||typeof question!=='object'||Array.isArray(question)||Object.keys(question).some(key=>key!=='q')||typeof question.q!=='string'||!question.q.trim()||question.q.length>512))return {error:'questions[] must contain up to 20 {q} objects (max 512 chars each)'};
  // Serialize count + create across local stdio clients. Labels are not authenticated.
  const lock=acquireLock(path.join(ROOT,'registry','proposal-queue.lock'));
  if(lock.locked)return {queued:false,error:'proposal queue busy',retry:'retry shortly'};
  try{
    const limits=readSettings().preferences?.propose||{};
    const positive=(value,fallback)=>Number.isInteger(value)&&value>0?value:fallback;
    const perAgent=positive(limits.rate_limit_per_agent,5),global=positive(limits.rate_limit_global,20);
    const day=new Date().toISOString().slice(0,10);
    fs.mkdirSync(REQUESTS_DIR,{recursive:true});
    const proposalFiles=fs.readdirSync(REQUESTS_DIR).filter(file=>file.startsWith('prop-')&&file.endsWith('.json'));
    if(!reconciledProposals){reconcileDecisions(proposalFiles);reconciledProposals=true;}
    let today=0,agentToday=0,pending=0;
    for(const file of proposalFiles){
      const stat=fs.lstatSync(path.join(REQUESTS_DIR,file));
      if(!stat.isFile()||stat.isSymbolicLink())continue;
      // Date and label in new IDs survive approval. Legacy files count conservatively by stat.
      const metadata=/^prop-(\d{4}-\d{2}-\d{2})-(.+)-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.json$/.exec(file);
      if((metadata?.[1]||stat.mtime.toISOString().slice(0,10))===day){
        today++;
        if(!metadata||metadata[2]===agent)agentToday++;
      }
      // Owner decisions leave a tiny marker; no proposal payload is read to count the queue.
      if(!fs.existsSync(path.join(REQUESTS_DIR,file.slice(0,-5)+'.resolved')))pending++;
    }
    if(today>=global)return {queued:false,error:`rate limit: global daily cap ${global} reached`,retry:'tomorrow or ask the owner to raise preferences.propose.rate_limit_global'};
    if(agentToday>=perAgent)return {queued:false,error:`rate limit: ${perAgent} proposals today for this agent`,retry:'tomorrow or ask the owner to raise preferences.propose.rate_limit_per_agent'};
    if(pending>=50){
      reconcileDecisions(proposalFiles);
      pending=proposalFiles.filter(file=>{
        const request=path.join(REQUESTS_DIR,file),stat=fs.lstatSync(request);
        return stat.isFile()&&!stat.isSymbolicLink()&&!fs.existsSync(request.slice(0,-5)+'.resolved');
      }).length;
    }
    if(pending>=50)return {queued:false,error:'pending proposal cap (50) reached',retry:'ask the owner to review pending proposals'};
    const id=`prop-${day}-${agent}-${randomUUID()}`;
    const ttlMs=proposalTtlDays()*86400000;
    const req={id,kind:'propose_skill',requested_at:new Date().toISOString(),expires_at:new Date(Date.now()+ttlMs).toISOString(),
      skill:name,action:'propose',status:'pending',requested_by:agent,actor:requestActor,description,questions,reason,files};
    atomicWriteFile(path.join(REQUESTS_DIR,id+'.json'),JSON.stringify(req,null,2));
    appendOp({command:'propose_skill',agent:String(agent),request:id,skill:name});
    return {queued:true,request_id:id,ttl_days:proposalTtlDays(),note:`CANDIDATE ${id} queued for review, never auto-active. Owner reviews the diff and scan, then applies proposal files via pitbox requests approve; activation and sync are separate. Check later with request_status {id: "${id}"}.`};
  }finally{lock.release();}
}



function handle(msg){
  if(!msg||typeof msg!=='object'||Array.isArray(msg))return {jsonrpc:'2.0',id:null,error:{code:-32600,message:'invalid request'}};
  const {id}=msg;
  const reply=(result)=>({jsonrpc:'2.0',id,result});
  const replyErr=(code,message,data)=>({jsonrpc:'2.0',id,error:{code,message,...(data?{data}:{})}});
  // MODERN era (2026-07-28): stateless, per-request _meta, server/discover mandatory.
  if(msg.method==='server/discover'){
    return reply({resultType:'complete',supportedVersions:['2026-07-28'],capabilities:{tools:{}},_meta:{'io.modelcontextprotocol/serverInfo':{name:'pitbox-mcp',version:'0.1.0'}},instructions:'Pitbox registry: query skills, search, skill detail, and request lifecycle changes (human-approval gated, never mutates directly).',ttlMs:3600000});
  }
  // Modern requests carry per-request version in _meta; unsupported version -> -32022 with supported list.
  const modernVersion=msg.params?._meta?.['io.modelcontextprotocol/protocolVersion'];
  if(modernVersion&&modernVersion!=='2026-07-28'){
    return replyErr(-32022,'Unsupported protocol version',{supported:['2026-07-28'],requested:modernVersion});
  }
  // LEGACY era (initialize handshake, <= 2025-11-25): echo the client-requested version if supported.
  if(msg.method==='initialize'){
    initializedClient=msg.params?.clientInfo?.name||'';
    const requested=msg.params?.protocolVersion;
    const supported=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
    return reply({protocolVersion:requested?(supported.includes(requested)?requested:supported[0]):PROTOCOL,capabilities:{tools:{}},serverInfo:{name:'pitbox-mcp',version:'0.1.0'}});
  }
  if(msg.method==='notifications/initialized')return null;
  if(msg.method==='tools/list')return reply({tools:TOOLS.map(t=>({name:t.name,description:t.description,inputSchema:t.inputSchema}))});
  if(msg.method==='tools/call'){
    const meta=msg.params?._meta;
    requestActor=resolveActor({client:meta?.['io.modelcontextprotocol/clientInfo']?.name??meta?.clientInfo?.name??(modernVersion?'':initializedClient)});
    const tool=TOOLS.find(t=>t.name===msg.params?.name);
    if(!tool)return replyErr(-32602,`unknown tool: ${msg.params?.name}`);
    try{const candidate=ROOT||process.env.PITBOX_ROOT||process.cwd();if(fs.existsSync(candidate))assertExternalWorkspace(candidate,PACKAGE_DIR);}catch(e){return reply({content:[{type:'text',text:JSON.stringify({error:e.message})}],isError:true});}
    if(!ROOT)return replyErr(-32603,NO_WORKSPACE_MESSAGE,{code:'no-workspace'});
    if(msg.params?.arguments!==undefined&&(msg.params.arguments===null||typeof msg.params.arguments!=='object'||Array.isArray(msg.params.arguments)))return replyErr(-32602,'tool arguments must be an object');
    const args=msg.params?.arguments||{};
    if(tool.inputSchema.required.some(key=>args[key]===undefined))return replyErr(-32602,'missing required tool arguments');
    try{const res=tool.handler(args);return reply({content:[{type:'text',text:JSON.stringify(res,null,2)}]});}catch(e){return reply({content:[{type:'text',text:JSON.stringify({error:e.message})}],isError:true});}
  }
  if(msg.method==='ping')return reply({});
  if(String(msg.method||'').startsWith('notifications/'))return null;
  return replyErr(-32601,`method not found: ${msg.method}`);
}

let buf='',bytes=0,draining=false;
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{
  let start=0;
  while(start<chunk.length){
    const newline=chunk.indexOf('\n',start);
    const segment=chunk.slice(start,newline<0?chunk.length:newline);
    if(!draining){
      bytes+=Buffer.byteLength(segment,'utf8');
      if(bytes>MAX_REQUEST_BYTES){
        process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32600,message:'request too large'}})+'\n');
        buf='';draining=true;
      }else buf+=segment;
    }
    if(newline<0)break;
    const line=buf.trim();buf='';bytes=0;
    const discard=draining;draining=false;start=newline+1;
    if(discard||!line)continue;
    let msg;
    try{msg=JSON.parse(line);}catch{process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'parse error'}})+'\n');continue;}
    const res=handle(msg);
    if(res)process.stdout.write(JSON.stringify(res)+'\n');
  }
});
process.stdin.on('end',()=>process.exit(0));
// keep alive silently; never log to stdout (protocol only)
