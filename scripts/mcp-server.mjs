#!/usr/bin/env node
import module from 'node:module';
if(!process.env.NODE_DISABLE_COMPILE_CACHE)module.enableCompileCache?.();
import fs from 'node:fs';
import {resolveActor} from './lib/actor.mjs';
let initializedClient='',requestActor='mcp:agent';
import path from 'node:path';
import os from 'node:os';
import {acquireLock,atomicWriteFile,withWorkspaceRead} from './lib/concurrency.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {proposalPaths,validateProposal} from './lib/proposal-paths.mjs';
import {readPacks} from './lib/packs.mjs';
import {parseRequest,staleness,isRequestId,requestCompleted} from './lib/requests.mjs';
import {readBoundedFile} from './lib/hashing.mjs';
import {tagVocabulary} from './lib/labels.mjs';
import {assertExternalWorkspace} from './lib/workspace-boundary.mjs';
import {root as ROOT,NO_WORKSPACE_MESSAGE,PACKAGE_DIR,SKILL_NAME_PATTERN,parseSkillLoose} from './lib/cli/core.mjs';
import {selectionDiagnostic} from './lib/batch-receipt.mjs';
import {skillDetail,readInstallStatus} from './lib/skill-detail.mjs';
import {directoryIdentity,HARNESS_PATHS,harnessReadDirs,installTargets,scanHarnessSkills} from './lib/harness-paths.mjs';
import {envelope} from './lib/json-envelope.mjs';
import {loadWorkspace,normalizedBundleHash} from './lib/workspace.mjs';
import {rankBM25} from './lib/bm25.mjs';
import {searchMatch} from './lib/search-rank.mjs';
import {redact} from './lib/redact.mjs';
import {sanitizeOriginUrl} from './lib/input-normalizer.mjs';
import YAML from 'yaml';
import {projectBinding,resolveSettings,requireIntegration} from './lib/settings.mjs';

const REQUESTS_DIR=ROOT&&path.join(ROOT,'registry','_requests');
const PROTOCOL='2024-11-05';
const KEBAB=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_REQUEST_BYTES=1024*1024;
const MAX_PROPOSAL_FILE_BYTES=256*1024;
const MAX_PROPOSAL_FILES=30;
const MAX_PROPOSAL_QUESTIONS=20;
const MAX_TEXT_CHARS=1024;
const FRONTMATTER_START=/^\uFEFF?---\r?\n/;

function packList(){
  const command='pack list';
  try{return envelope({command,data:readPacks(ROOT)});}
  catch(error){return envelope({command,errors:[publicToolError(error,'pack_list')]});}
}


const MAX_SEARCH_K=50;
const MAX_SEARCH_BYTES=64*1024;
const nullableString=maxLength=>({type:['string','null'],maxLength});
const originFields={
  origin_url:nullableString(2048),
  origin_kind:{type:'string',enum:['remote','local','unsafe','missing','omitted']}
};
const copyFields={
  copy_id:{type:'string',maxLength:24},
  agents:{type:'array',items:{type:'string',maxLength:64}},
  library:nullableString(128),
  ...originFields,
  matches_canonical:{type:'boolean'}
};
const searchFields={
  library:copyFields.library,
  ...originFields,
  scope:{type:'string',maxLength:8,enum:['global','registry']},
  copies:{type:'array',items:{type:'object',properties:copyFields,required:Object.keys(copyFields),additionalProperties:false}}
};
const searchResultSchema={type:'array',items:{type:'object',properties:searchFields,required:Object.keys(searchFields)}};
const searchReadCodes=new Set(['legacy-layout','stale-bundle','workspace-busy','lock-io','lock-recovery-busy']);

const declaredString=value=>typeof value==='string'&&value.trim()?value:null;

function publicOrigin(value,limit=origin=>origin){
  const raw=declaredString(value)?.trim();
  if(!raw)return {origin_url:null,origin_kind:'missing'};
  try{
    const clean=sanitizeOriginUrl(raw);
    if(/^(?:https?):\/\//i.test(clean)&&URL.parse(clean)){
      const origin_url=limit(clean);
      return {origin_url,origin_kind:origin_url===null?'omitted':'remote'};
    }
  }catch{}
  const local=/^(?:file:|[a-z]:[/\\]|\/(?!\/)|\\\\|~[/\\]|\.\.?[/\\])/i.test(raw);
  return {origin_url:null,origin_kind:local?'local':'unsafe'};
}

function copyRoots(){
  const roots=new Map();
  function add(directory,ids){
    if(!roots.has(directory))roots.set(directory,new Set());
    for(const id of ids)roots.get(directory).add(HARNESS_PATHS[id].label);
  }
  for(const {destination,visible_to} of installTargets())add(destination,visible_to);
  for(const [id,dirs] of Object.entries(harnessReadDirs())){
    for(const dir of dirs)add(dir,[id]);
  }
  return roots;
}

function copyId(realDirectory){
  const normalized=path.normalize(realDirectory);
  const identity=['win32','darwin'].includes(process.platform)?normalized.toLowerCase():normalized;
  return createHash('sha256').update(identity).digest('hex').slice(0,24);
}

function searchCopies(name,record,roots,limit){
  if(!record.skillText||!KEBAB.test(name))return [];
  const copies=new Map();
  let canonicalHash;
  for(const [root,agents] of roots){
    try{
      const directory=fs.realpathSync.native(path.join(root,name));
      const identity=directoryIdentity(directory);
      if(copies.has(identity)){
        const copy=copies.get(identity);
        copy.agents=[...new Set([...copy.agents,...agents])].sort();
        continue;
      }
      const file=path.join(directory,'SKILL.md');
      if(!fs.lstatSync(file).isFile())continue;
      const text=readBoundedFile(file,'utf8',directory);
      if(parseSkillLoose(text)?.frontmatter?.name!==name)continue;
      canonicalHash??=normalizedBundleHash(record.dir,{skillText:record.skillText});
      const matches=normalizedBundleHash(directory,{skillText:text})===canonicalHash;
      const manifestPath=path.join(directory,'skill.yaml');
      let manifest;
      try{
        if(fs.lstatSync(manifestPath).isFile())manifest=YAML.parse(readBoundedFile(manifestPath,'utf8',directory));
      }catch{manifest=null;}
      copies.set(identity,{
        copy_id:copyId(directory),
        agents:[...agents].sort(),
        library:limit(manifest?.library,copyFields.library.maxLength),
        ...publicOrigin(manifest?.provenance_meta?.origin_url,url=>limit(url,originFields.origin_url.maxLength)),
        matches_canonical:matches
      });
    }catch{continue;}
  }
  return [...copies.values()];
}

function search(query,requestedK=5){
  const k=Math.min(MAX_SEARCH_K,Math.max(1,Math.trunc(Number(requestedK))||5));
  const words=query.split(/\s+/).filter(word=>word&&!word.startsWith('-'));
  query=words.join(' ');
  if(!/[\p{L}\p{N}]/u.test(query))return envelope({command:'search',errors:[{
    code:'invalid-arguments',message:'Search query must contain a letter or number.',hint:'Retry registry_search with a Skill name or keyword.'
  }]});
  try{
    return withWorkspaceRead(ROOT,()=>{
      const loaded=loadWorkspace(ROOT,{withBundleHashes:false});
      const invalid=loaded.find(record=>record.manifestError&&searchMatch(query,path.basename(record.relDir))>0);
      if(invalid)throw invalidWorkspaceData('YAML',invalid.relDir+'/skill.yaml');
      const records=loaded.filter(record=>record.manifest?.name);
      const docs=records.filter(({manifest})=>['active','inbox'].includes(manifest.lifecycle)).map(record=>{
        const {manifest,skillText}=record;
        const parsed=parseSkillLoose(skillText);
        const description=parsed?.frontmatter?.description;
        const labels=manifest.provenance_meta?.labels;
        return {
          record,name:manifest.name,library:manifest.library,invalidFrontmatter:!parsed&&hasYamlFrontmatter(skillText),
          desc:typeof description==='string'?description:manifest.description||'',
          labels:Array.isArray(labels)?labels:Array.isArray(manifest.labels)?manifest.labels:[]
        };
      });
      let truncated=false;
      const limit=(value,maxLength)=>{
        const declared=declaredString(value);
        if(declared&&declared.length>maxLength){
          truncated=true;
          return null;
        }
        return declared;
      };
      const ranked=rankBM25(docs,query,k);
      const roots=ranked.length?copyRoots():new Map();
      const results=ranked.map(({record,name,library,desc,score,invalidFrontmatter})=>{
        const {manifest}=record;
        const {lifecycle,enabled}=manifest;
        if(invalidFrontmatter)throw invalidSkillFrontmatter(record);
        const copies=searchCopies(name,record,roots,limit);
        return {
          name,version:String(manifest.version),lifecycle,...(enabled!==undefined?{enabled}:{}),
          library:limit(library,copyFields.library.maxLength),description:desc,score:Number(score.toFixed(4)),
          ...publicOrigin(manifest.provenance_meta?.origin_url,url=>limit(url,originFields.origin_url.maxLength)),
          scope:copies.some(copy=>copy.matches_canonical)?'global':'registry',copies
        };
      });
      const governed=new Set(records.map(({manifest})=>manifest.name));
      const installed=scanHarnessSkills().filter(skill=>searchMatch(query,skill.name,'')>0&&!governed.has(skill.name))
        .map(skill=>({name:skill.name,lifecycle:'ungoverned',installed_in:skill.harnesses}));
      const warnings=installed.length?[{type:'installed-ungoverned',message:'Installed skills are not searchable as governed skills. Use adopt to bring them into the registry.'}]:[];
      return envelope({command:'search',data:{query,k,results,installed_ungoverned:installed,...(truncated?{truncated:true}:{})},warnings});
    });
  }catch(error){
    if(['invalid-manifest','invalid-frontmatter'].includes(error.code)){
      return envelope({command:'search',errors:[publicToolError(error,'registry_search')]});
    }
    if(error.code==='lock-io'||error.syscall||SYSTEM_ERROR.test(error.code||''))throw error;
    const known=searchReadCodes.has(error.code);
    const publicMessage=['legacy-layout','workspace-busy'].includes(error.code);
    return envelope({command:'search',errors:[{
      code:known?error.code:'failed',
      message:publicMessage?error.message:'Could not verify the ranked Skills in the current workspace.',
      hint:(publicMessage&&error.hint)||'Wait for current Pitbox actions to finish, check workspace access, then retry registry_search.'
    }]});
  }
}

function lifecycleRequest({skill,action,reason='',targets=[],agent='mcp-agent'}={},settings){
  if(!KEBAB.test(skill))return {error:'skill must be a bounded kebab-case name'};
  if(typeof reason!=='string'||reason.length>MAX_TEXT_CHARS)return {error:'reason must be a string (max 1024 chars)'};
  if(targets.length>16||targets.some(target=>!KEBAB.test(target)))return {error:'targets must be up to 16 harness IDs'};
  if(action==='unsync'&&!targets.length)return {error:'unsync requires explicit targets; ask the agent to re-request with targets'};
  if(typeof agent!=='string'||agent.length>64||!KEBAB.test(agent))return {error:'agent must be a kebab-case name (max 64 chars)'};
  const lock=acquireLock(path.join(ROOT,'registry','request-queue.lock'));
  if(lock.code==='lock-io')throw Object.assign(new Error(lock.reason),{code:lock.code});
  if(lock.locked)return {queued:false,error:'request queue busy',retry:'retry shortly'};
  try{
    const day=new Date().toISOString().slice(0,10);
    fs.mkdirSync(REQUESTS_DIR,{recursive:true});
    const perAgent=settings['preferences.requests.rate_limit_per_agent'].value;
    const global=settings['preferences.requests.rate_limit_global'].value;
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
    const skills=(j.skills||[]).filter(s=>!f||s.name.toLowerCase().includes(f)).map(skill=>({...skill,...publicOrigin(skill.origin_url)}));
    const failures=j.load_failures;
    const items=failures.items.map(item=>{
      const file=item.code==='invalid-manifest'?'skill.yaml':item.code==='invalid-frontmatter'?'SKILL.md':null;
      const failure={...item,name:redactErrorText(item.name),path:redactErrorText(item.path)};
      return file?{...failure,message:redactErrorText(`${item.message} File: ${item.path}/${file}.`),
        hint:'Ask the workspace owner to repair the file and run pitbox validate.'}:failure;
    });
    return {generated:j.generated,total:skills.length,skills,tag_vocabulary:j.tag_vocabulary||tagVocabulary(j.skills||[]),load_failures:{...failures,items},...status.freshness};
  }catch(e){return {error:e.message};}
}

function lookupSkill(name){
  if(!SKILL_NAME_PATTERN.test(name)){
    const diagnostic=selectionDiagnostic(false);
    return {error:diagnostic.message,...diagnostic};
  }
  try{
    return withWorkspaceRead(ROOT,()=>{
      const detail=skillDetail(ROOT,name);
      const missing=detail.error==='unknown skill: '+name;
      const excerpt=detail.skill_md_excerpt||'';
      if(missing||FRONTMATTER_START.test(excerpt)&&!parseSkillLoose(excerpt)){
        const records=loadWorkspace(ROOT,{withBundleHashes:false});
        const invalid=records.find(record=>record.manifestError&&path.basename(record.relDir)===name);
        if(missing&&invalid)throw invalidWorkspaceData('YAML',invalid.relDir+'/skill.yaml');
        const record=records.find(record=>record.relDir===detail.path);
        if(record&&hasYamlFrontmatter(record.skillText)&&!parseSkillLoose(record.skillText))throw invalidSkillFrontmatter(record);
      }
      return missing?{error:'No registered Skill matches name.',...selectionDiagnostic(true)}:detail;
    });
  }catch(error){
    if(['invalid-manifest','invalid-frontmatter'].includes(error.code))throw error;
    return {error:error.message,cause:error,stale:true,source:'live',hint:'run pitbox registry report --json to refresh the projection'};
  }
}
function driftReport(){
  const hint='run pitbox harness audit --json to refresh the projection';
  try{
    const file='registry/harness-audit.json';
    const report=parseWorkspaceJson(fs.readFileSync(path.join(ROOT,file),'utf8'),file,hint);
    delete report.machine;
    for(const target of [...(report.install_targets||[]),...(report.storage_groups||[])]){
      delete target.destination;
      delete target.real_destination;
      delete target.config_dir;
      target.label=target.id==='agents'?'General agents':HARNESS_PATHS[target.id]?.label??target.id;
    }
    for(const skill of report.skills||[]){
      skill.copy_ids=[...new Set((skill.realpaths||[]).map(copyId))];
      delete skill.realpaths;
    }
    if(report.legacy_hints){
      report.legacy_hints=report.legacy_hints.map(({id})=>({
        id,hint:'Run pitbox harness audit locally to review the legacy installation.'
      }));
    }
    return {...report,stale:true,hint};
  }catch(e){
    if(e.code!=='ENOENT'&&e.code)throw e;
    return {error:'harness-audit-missing',stale:true,hint,cause:e};
  }
}

function requestStatus({id}={},settings){
  if(!isRequestId(id))return {error:'invalid request ID'};
  const file=path.join(REQUESTS_DIR,id+'.json');
  try{
    // Do not follow a linked queue, a linked request, or oversized draft content.
    if(fs.lstatSync(REQUESTS_DIR).isSymbolicLink()||!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink())return {error:'The request file for id is unavailable.'};
    const request=parseRequest(readBoundedFile(file,'utf8',ROOT),id+'.json');
    if(!request||request.id!==id)throw invalidWorkspaceData('JSON request','registry/_requests/<id>.json');
    let status=request.status;
    if(!['pending','approved','denied','expired'].includes(status))return {error:'The request file for id has an unsupported status.'};
    const expiry=Date.parse(request.expires_at||'');
    const ttlDays=request.kind==='propose_skill'?settings['preferences.propose.ttl_days'].value:7;
    if(status==='pending'&&(Number.isFinite(expiry)?expiry<=Date.now():staleness(request,Date.now(),ttlDays).stale))status='expired';
    const reason=String(request.decision_reason||'');
    const completed=requestCompleted(request,ROOT);
    const done=request.action==='activate'?`${request.skill} is active.`
      :request.action==='deactivate'?`${request.skill} is Off.`
      :`${request.skill} ${request.action==='unsync'?'is removed from':'is installed in'} ${request.targets.join(', ')}.`;
    const next_step=status==='pending'?'Wait for the owner to review this request.'
      :status==='denied'?(reason?`Denied: ${reason}. Do not retry without a new reason.`:'Denied by the owner without a reason. Ask the owner before filing again.')
      :status==='expired'?'Expired; ask the owner whether a new request is needed.'
      :completed?`Approved and done: ${done}`
      :request.action==='propose'?'Approved; proposal files were applied. Ask the owner about activation or installation.'
      :'Approved; ask the owner to review and run the approved action. Approval alone does not install or remove a Skill.';
    return {id,kind:request.kind||'lifecycle_request',action:request.action,skill:request.skill,status,completed,decided_at:request.decided_at||null,reason,request_reason:String(request.reason||''),next_step};
  }catch(error){
    if(error.code==='invalid-manifest')throw error;
    return {error:error.code==='ENOENT'?'No request matches id.':'The request file for id is unavailable.',cause:error};
  }
}

const TOOLS=[
  {name:'registry_status',description:'Read current skills, lifecycle, provenance and installed harnesses from live metadata. Never hashes bundles or writes projections; source is live and stale is false on success.',inputSchema:{type:'object',additionalProperties:false,properties:{name:{type:'string',maxLength:100,description:'optional skill name or substring filter'}},required:[]},handler:registryStatus},
  {name:'registry_search',description:'BM25 lexical ranking over Skill names, descriptions, labels and Libraries. Returns top-K registry matches with declared origin and verified global copy information.',inputSchema:{type:'object',additionalProperties:false,properties:{query:{type:'string',maxLength:1024},k:{type:'number',default:5}},required:['query']},resultSchema:searchResultSchema,handler:a=>search(a.query,a.k||5)},
  {name:'skill_detail',description:'Read current metadata and the first 4000 characters of SKILL.md (maximum file size 1 MiB) from the same live read. Never writes projections.',inputSchema:{type:'object',additionalProperties:false,properties:{name:{type:'string',maxLength:100}},required:['name']},handler:a=>lookupSkill(a.name)},
  {name:'lifecycle_request',description:'REQUEST a lifecycle change (activate/deactivate/sync/unsync a skill). This NEVER mutates directly. Unsync requires explicit targets. Defaults: 5 requests/day per agent label, 20 globally, 50 pending.',inputSchema:{type:'object',additionalProperties:false,properties:{skill:{type:'string',maxLength:100},action:{type:'string',enum:['activate','deactivate','sync','unsync']},targets:{type:'array',items:{type:'string',maxLength:100},description:'harness IDs; required for unsync'},agent:{type:'string',description:'unauthenticated kebab-case label; defaults to mcp-agent'},reason:{type:'string'}},required:['skill','action']},handler:lifecycleRequest},
  {name:'propose_skill',description:'PROPOSE a skill draft for the registry. Non-blocking: your local skill stays fully functional; this only queues a draft for human review, never auto-activated. Payload: name, description, files [{path,content}] (SKILL.md required), questions [{q}], agent (an unauthenticated kebab-case label). Defaults: 5/day per label, 20/day globally (preferences.propose.rate_limit_global), 50 pending proposals.',inputSchema:{type:'object',additionalProperties:false,properties:{name:{type:'string',maxLength:100,description:'proposed skill name (kebab-case)'},description:{type:'string',description:'SKILL.md description text'},files:{type:'array',items:{type:'object',additionalProperties:false,properties:{path:{type:'string'},content:{type:'string'}},required:['path','content']},description:'[{path,content}] - SKILL.md required'},questions:{type:'array',items:{type:'object',additionalProperties:false,properties:{q:{type:'string'}},required:['q']},description:'[{q}] clarifying questions for the owner'},reason:{type:'string'},agent:{type:'string',description:'an unauthenticated kebab-case label, not proof of identity'}},required:['name','description','agent']},handler:proposeSkill},
  {name:'drift_report',description:'Read the existing harness audit snapshot including per-target installation state, invalid reasons, versions and router_guarantee. Never writes; returns stale and the CLI command to refresh it explicitly.',inputSchema:{type:'object',additionalProperties:false,properties:{},required:[]},handler:driftReport},
  {name:'pack_list',description:'List workspace Pack definitions without modifying them. Export stays CLI-only and requires owner approval.',inputSchema:{type:'object',additionalProperties:false,properties:{},required:[]},handler:packList},
  {name:'request_status',description:'Read a queued request by ID: pending, approved, denied or expired, owner reason, derived completion and next step. Approval of lifecycle/sync requests does not execute the action. Never writes.',inputSchema:{type:'object',additionalProperties:false,properties:{id:{type:'string',maxLength:128,description:'Request ID returned by lifecycle_request or propose_skill'}},required:['id']},handler:requestStatus}
];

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
      const status=parseWorkspaceJson(fs.readFileSync(request,'utf8'),'registry/_requests/<id>.json',
        'Ask the workspace owner to repair the malformed request before retrying.').status;
      if(typeof status==='string'&&status!=='pending')fs.writeFileSync(marker,'',{flag:'wx'});
    }catch(error){
      if(error.code==='invalid-manifest')throw error;
    }
  }
}

function proposeSkill({name,description='',files=[],questions=[],reason='',agent=''}={},settings){
  if(typeof agent!=='string'||agent.length>64||!KEBAB.test(agent))return {error:'agent must be a kebab-case name (max 64 chars)'};
  if(!KEBAB.test(name))return {error:'invalid skill name (bounded kebab-case required)'};
  if(typeof description!=='string'||!description.trim()||description.length>2048)return {error:'description is required (max 2048 chars)'};
  if(typeof reason!=='string'||reason.length>MAX_TEXT_CHARS)return {error:'reason must be a string (max 1024 chars)'};
  if(!files.length)return {error:'files[] required (at least SKILL.md)'};
  if(files.length>MAX_PROPOSAL_FILES)return {error:'too many files (max 30)'};
  for(const [index,file] of files.entries()){
    if(file.content.length>MAX_PROPOSAL_FILE_BYTES)return {code:'invalid-arguments',error:`files[${index}].content exceeds 256 KiB.`};
  }
  try{validateProposal(name,files);}catch{
    let paths;
    try{paths=proposalPaths(files);}
    catch{
      const index=files.findIndex((_,index)=>{
        try{proposalPaths(files.slice(0,index+1));return false;}catch{return true;}
      });
      return {code:'invalid-arguments',error:`invalid file path in files[${index}].path.`,
        hint:'Use unique, portable relative paths and avoid managed files and file/directory conflicts.'};
    }
    const index=paths.indexOf('SKILL.md');
    if(index<0)return {code:'invalid-arguments',error:'files must include SKILL.md.'};
    return {code:'invalid-frontmatter',error:`files[${index}].content must have valid SKILL.md frontmatter with a matching name and a non-empty description.`,
      hint:'Correct the name, description and YAML delimiters in the submitted SKILL.md, then retry.'};
  }
  if(questions.length>MAX_PROPOSAL_QUESTIONS||questions.some(question=>!question.q.trim()||question.q.length>512))return {error:'questions[] must contain up to 20 {q} objects (max 512 chars each)'};
  // Serialize count + create across local stdio clients. Labels are not authenticated.
  const lock=acquireLock(path.join(ROOT,'registry','proposal-queue.lock'));
  if(lock.code==='lock-io')throw Object.assign(new Error(lock.reason),{code:lock.code});
  if(lock.locked)return {queued:false,error:'proposal queue busy',retry:'retry shortly'};
  try{
    const perAgent=settings['preferences.propose.rate_limit_per_agent'].value;
    const global=settings['preferences.propose.rate_limit_global'].value;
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
    const ttlDays=settings['preferences.propose.ttl_days'].value;
    const ttlMs=ttlDays*86400000;
    const req={id,kind:'propose_skill',requested_at:new Date().toISOString(),expires_at:new Date(Date.now()+ttlMs).toISOString(),
      skill:name,action:'propose',status:'pending',requested_by:agent,actor:requestActor,description,questions,reason,files};
    atomicWriteFile(path.join(REQUESTS_DIR,id+'.json'),JSON.stringify(req,null,2));
    appendOp({command:'propose_skill',agent:String(agent),request:id,skill:name});
    return {queued:true,request_id:id,ttl_days:ttlDays,note:`CANDIDATE ${id} queued for review, never auto-active. Owner reviews the diff and scan, then applies proposal files via pitbox requests approve; activation and sync are separate. Check later with request_status {id: "${id}"}.`};
  }finally{lock.release();}
}


function argumentIssue(value,schema,field='arguments'){
  const type=Array.isArray(value)?'array':value===null?'null':typeof value;
  if(!(Array.isArray(schema.type)?schema.type.includes(type):type===schema.type)||type==='number'&&!Number.isFinite(value)){
    if(Array.isArray(schema.type))return `${field} must have one of these types: ${schema.type.join(', ')}`;
    const article=['object','array'].includes(schema.type)?'an':'a';
    return `${field} must be ${article} ${schema.type}`;
  }
  if(schema.enum&&!schema.enum.includes(value))return `${field} must be one of ${schema.enum.join(', ')}`;
  if(type==='string'&&value.length>schema.maxLength&&Array.from(value).length>schema.maxLength){
    return `${field} must have at most ${schema.maxLength} characters`;
  }
  if(type==='object'){
    for(const key of schema.required){
      if(!Object.hasOwn(value,key))return `${field}.${key} is required`;
    }
    for(const key of Object.keys(value)){
      if(!Object.hasOwn(schema.properties,key)){
        if(schema.additionalProperties===false)return `${field} contains an unsupported field`;
        continue;
      }
      const issue=argumentIssue(value[key],schema.properties[key],`${field}.${key}`);
      if(issue)return issue;
    }
  }
  if(type==='array'){
    for(const [index,item] of value.entries()){
      const issue=argumentIssue(item,schema.items,`${field}[${index}]`);
      if(issue)return issue;
    }
  }
}

const IO_LOCATIONS={
  registry_status:'private/local',
  registry_search:'private/local',
  skill_detail:'private/local',
  lifecycle_request:'registry/_requests',
  propose_skill:'registry/_requests',
  drift_report:'registry/harness-audit.json',
  pack_list:'registry/packs.yaml',
  request_status:'registry/_requests'
};
const SYSTEM_ERROR=/\b(?:EEXIST|ENOENT|EACCES|EPERM|EISDIR|ENOTDIR|EIO|EBUSY|ENOSPC|EMFILE|ENFILE|EROFS|ELOOP|ENAMETOOLONG|EXDEV|ENOTEMPTY|EINVAL|EINTR|ETIMEDOUT|ERR_FS_[A-Z_]+)(?=:|$)/;
const redactErrorText=value=>redact(value,{root:ROOT});

function invalidWorkspaceData(format,file,hint='Ask the workspace owner to repair '+file+', then retry.'){
  return Object.assign(new Error('Invalid '+format+' in '+file+'.'),{code:'invalid-manifest',hint});
}

function invalidSkillFrontmatter(record){
  const error=invalidWorkspaceData('YAML frontmatter',record.relDir+'/SKILL.md');
  error.code='invalid-frontmatter';
  return error;
}

function hasYamlFrontmatter(text){
  return FRONTMATTER_START.test(text)&&/\r?\n---\r?\n/.test(text.slice(4));
}

function parseWorkspaceJson(text,file,hint){
  try{return JSON.parse(text);}
  catch{throw invalidWorkspaceData('JSON',file,hint);}
}

function publicToolError(error,name){
  if((error.cause??error) instanceof YAML.YAMLError)error=invalidWorkspaceData('YAML',IO_LOCATIONS[name]);
  const cause=error.cause??error;
  const message=String(error.message||error.error||`The ${name} tool could not complete.`);
  if(cause.syscall||cause.code==='lock-io'||SYSTEM_ERROR.test(cause.code||'')||SYSTEM_ERROR.test(String(cause.message||message))){
    const relative=ROOT&&name!=='request_status'&&typeof cause.path==='string'
      ?path.relative(ROOT,cause.path).split(path.sep).join('/'):'';
    const location=relative&&!relative.startsWith('../')&&relative!=='..'&&!path.isAbsolute(relative)
      ?relative:IO_LOCATIONS[name];
    return {
      code:'workspace-io-error',
      message:redactErrorText(location?`Pitbox could not access workspace location ${location}.`:'Pitbox could not access the workspace.'),
      hint:'Ask the workspace owner to check the location type and permissions, then retry.'
    };
  }
  return {
    code:(error.code==='PITBOX_DISABLED_IN_PROJECT'||/^[a-z][a-z0-9-]*$/.test(error.code||''))?error.code:'tool-failed',
    message:redactErrorText(message),
    hint:redactErrorText(error.hint||error.retry||`Check the inputs and workspace state, then retry ${name}.`)
  };
}

function handle(msg){
  if(!msg||typeof msg!=='object'||Array.isArray(msg))return {jsonrpc:'2.0',id:null,error:{code:-32600,message:'invalid request'}};
  const {id}=msg;
  const reply=(result)=>({jsonrpc:'2.0',id,result});
  const replyErr=(code,message,data)=>({jsonrpc:'2.0',id,error:{code,message:redactErrorText(message),...(data?{data}:{})}});
  // MODERN era (2026-07-28): stateless, per-request _meta, server/discover mandatory.
  if(msg.method==='server/discover'){
    return reply({resultType:'complete',supportedVersions:['2026-07-28'],capabilities:{tools:{}},_meta:{'io.modelcontextprotocol/serverInfo':{name:'pitbox-mcp',version:'0.1.0'}},instructions:'Pitbox registry: query skills, search, skill detail, and request lifecycle changes (human-approval gated, never mutates directly).',ttlMs:3600000});
  }
  // Modern requests carry per-request version in _meta; unsupported version -> -32022 with supported list.
  const modernVersion=msg.params?._meta?.['io.modelcontextprotocol/protocolVersion'];
  if(modernVersion&&modernVersion!=='2026-07-28'){
    return replyErr(-32022,'Unsupported protocol version',{supported:['2026-07-28']});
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
    const {name,arguments:args={}}=msg.params||{};
    const toolResult=(payload,isError=false)=>reply({
      content:[{type:'text',text:JSON.stringify(redactErrorText(payload),null,2)}],...(isError?{isError:true}:{})
    });
    const toolError=(error)=>{
      const details=publicToolError(error,name);
      if(typeof error.error!=='string')return toolResult(details,true);
      const {queued,retry,stale,source}=error;
      const legacyMessage=details.code==='workspace-io-error'&&error.cause?.code==='ENOENT'
        ?redactErrorText(error.error):details.message;
      return toolResult({error:legacyMessage,queued,retry:retry&&redactErrorText(retry),stale,source,...details},true);
    };
    if(name==='sync_request')return toolError({code:'tool-retired',message:'The sync_request tool has been retired.',hint:'Call lifecycle_request with action: "sync".'});
    const tool=TOOLS.find(t=>t.name===name);
    if(!tool)return replyErr(-32602,'The tool name is not advertised.',{hint:'Refresh tools/list and call an advertised tool.'});
    const issue=argumentIssue(args,tool.inputSchema);
    let settings;
    try{
      settings=resolveSettings(ROOT,projectBinding());
      requireIntegration(settings);
    }catch(error){
      if(!issue||error.code==='PITBOX_DISABLED_IN_PROJECT'||error.source!=='global'){
        const {source,project}=error;
        return toolResult({
          ...publicToolError(error,name),source,
          project:['flag','environment','detected','unbound'].includes(project)?project:undefined
        },true);
      }
    }
    if(issue)return toolError({code:'invalid-arguments',message:`${name} ${issue}.`,hint:'Check tools/list and correct the named argument before retrying.'});
    try{const candidate=ROOT||process.env.PITBOX_ROOT||process.cwd();if(fs.existsSync(candidate))assertExternalWorkspace(candidate,PACKAGE_DIR);}catch(e){return toolError({error:e.message,cause:e});}
    if(!ROOT)return replyErr(-32603,NO_WORKSPACE_MESSAGE.startsWith('PITBOX_ROOT=')
      ?'PITBOX_ROOT does not point to a Pitbox workspace. Run pitbox init in the intended folder, or set PITBOX_ROOT to an existing workspace.'
      :'No Pitbox workspace found. Run pitbox init in the intended folder, or set PITBOX_ROOT to an existing workspace.',{code:'no-workspace',hint:'Run pitbox init in the intended folder, or set PITBOX_ROOT to an existing workspace.'});
    try{
      const meta=msg.params?._meta;
      requestActor=resolveActor({client:meta?.['io.modelcontextprotocol/clientInfo']?.name??meta?.clientInfo?.name??(modernVersion?'':initializedClient)});
      const res=tool.handler(args,settings.effective);
      if(res.error)return toolError(res);
      if(res.ok===false){
        const errors=res.errors?.length?res.errors:[{}];
        return toolResult(envelope({command:name==='pack_list'?'pack list':'search',
          errors:errors.map(error=>publicToolError(error,name))}),true);
      }
      if(tool.resultSchema&&res.ok===true){
        const issue=argumentIssue(res.data?.results,tool.resultSchema,'results');
        if(issue)return toolError({code:'unexpected-envelope',message:`${name} ${issue}.`,hint:`Check the Pitbox version and retry ${name}.`});
      }
      const {skill_md_excerpt,...fields}=res;
      const safe=redact(fields,{root:ROOT});
      if(skill_md_excerpt!==undefined)safe.skill_md_excerpt=redact(skill_md_excerpt,{root:ROOT,keepDefaultWorkspaceExample:true});
      const result={content:[{type:'text',text:JSON.stringify(safe,null,2)}]};
      if(name==='registry_search'&&Buffer.byteLength(JSON.stringify(result))>MAX_SEARCH_BYTES){
        return toolError({code:'search-response-too-large',message:'The registry search response exceeds 64 KiB.',hint:'Retry registry_search with a smaller k or a more specific query.'});
      }
      return reply(result);
    }catch(e){return toolError(e);}
  }
  if(msg.method==='ping')return reply({});
  if(String(msg.method||'').startsWith('notifications/'))return null;
  return replyErr(-32601,'The JSON-RPC method is not supported.');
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
