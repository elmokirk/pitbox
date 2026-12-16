#!/usr/bin/env node
import './lib/canonical-temp.mjs';
import {busyHints,operationBusy,readOperations,readOperationState} from './lib/operations.mjs';
import module from 'node:module';
if(!process.env.NODE_DISABLE_COMPILE_CACHE)module.enableCompileCache?.();
import fs from 'node:fs';
import {resolveActor} from './lib/actor.mjs';
import {installSourceInput,sourceOf} from './lib/source-id.mjs';
let initializedClient,requestActor='mcp:agent',modernFraming=false;
import path from 'node:path';
import os from 'node:os';
import {acquireLock,atomicWriteFile,withWorkspaceRead} from './lib/concurrency.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {proposalPaths,validateProposal} from './lib/proposal-paths.mjs';
import {readPacks} from './lib/packs.mjs';
import {parseRequest,staleness,isRequestId,requestCompleted} from './lib/requests.mjs';
import {readBoundedFile} from './lib/hashing.mjs';
import {normalizeLabels,tagVocabulary} from './lib/labels.mjs';
import {assertExternalWorkspace} from './lib/workspace-boundary.mjs';
import {root as ROOT,NO_WORKSPACE_MESSAGE,PACKAGE_DIR,SKILL_NAME_PATTERN,parseSkillLoose} from './lib/cli/core.mjs';
import {selectionDiagnostic} from './lib/batch-receipt.mjs';
import {auditHint,gatedOrder,publicScore,skillDetail,readInstallStatus} from './lib/skill-detail.mjs';
import {servingDecision,servingDecisions} from './lib/review-gate.mjs';
import {assertAcceptedFindings} from './lib/scan-state.mjs';
import {auditSnapshotIncompatible,directoryIdentity,HARNESS_PATHS,harnessReadDirs,installTargets,isInstallTargetId,canonicalTargetId,scanHarnessSkills,unsupportedTarget} from './lib/harness-paths.mjs';
import {envelope} from './lib/json-envelope.mjs';
import {loadWorkspace,normalizedBundleHash} from './lib/workspace.mjs';
import {rankBM25} from './lib/bm25.mjs';
import {searchMatch} from './lib/search-rank.mjs';
import {redact} from './lib/redact.mjs';
import {sanitizeOriginUrl} from './lib/input-normalizer.mjs';
import YAML from 'yaml';
import {upgradeManifest} from './lib/legacy-manifest.mjs';
import {mcpSessionReminder} from './lib/plugin-tools.mjs';
// Sent once per session (budget 300 characters): what the tools read, and where changes go.
const SERVER_INSTRUCTIONS='Pitbox tools read the registry: active Skill text, install state, drift and Packs. '+
  'Change Skills through the pitbox CLI or lifecycle_request. Approval and trust model: '+
  'https://github.com/elmokirk/pitbox/blob/main/docs/site/guide/trust-model.md';
import {projectBinding,resolveSettings,requireIntegration} from './lib/settings.mjs';

function serverInstructions(client){
  const reminder=mcpSessionReminder(ROOT,client);
  return reminder?`${SERVER_INSTRUCTIONS}\n\n${reminder}`:SERVER_INSTRUCTIONS;
}

const REQUESTS_DIR=ROOT&&path.join(ROOT,'registry','_requests');
const PITBOX_VERSION=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
const MODERN_VERSIONS=['2026-07-28'];
const LEGACY_VERSIONS=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const PROTOCOL_KEY='io.modelcontextprotocol/protocolVersion';
const CAPABILITIES_KEY='io.modelcontextprotocol/clientCapabilities';
const CLIENT_KEY='io.modelcontextprotocol/clientInfo';
const SERVER_INFO={name:'pitbox-mcp',version:PITBOX_VERSION};
const RESULT_META={'io.modelcontextprotocol/serverInfo':SERVER_INFO};
const KEBAB=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_REQUEST_BYTES=1024*1024;
const MAX_PROPOSAL_FILE_BYTES=256*1024;
const MAX_PROPOSAL_FILES=30;
const MAX_PROPOSAL_QUESTIONS=20;
const MAX_TEXT_CHARS=1024;
const FRONTMATTER_START=/^\uFEFF?---\r?\n/;

function packList(){
  const command='pack list';
  try{return envelope({command,data:{...readPacks(ROOT),...readOperationState(ROOT)}});}
  catch(error){return envelope({command,errors:[publicToolError(error,'pack_list')]});}
}


const MAX_SEARCH_K=50;
const MAX_SEARCH_BYTES=2000;
const nullableString=maxLength=>({type:['string','null'],maxLength});
const originFields={
  origin_url:nullableString(2048),
  origin_kind:{type:'string',enum:['remote','local','unsafe','missing','omitted']}
};
const copyFields={
  copy_id:{type:'string',maxLength:24},
  agents:{type:'array',items:{type:'string',maxLength:64}},
  bundle:nullableString(128),
  ...originFields,
  matches_canonical:{type:'boolean'}
};
const searchFields={
  bundle:copyFields.bundle,
  ...originFields,
  source_id:{type:'string',maxLength:210},
  source_label:{type:'string',maxLength:210},
  scope:{type:'string',maxLength:8,enum:['global','registry']},
  copies:{type:'array',items:{type:'object',properties:copyFields,required:Object.keys(copyFields),additionalProperties:false}}
};
// A withheld row (review gate) carries name, state and servable: false only.
const searchResultSchema={type:'array',items:{type:'object',properties:searchFields,required:['name']}};
const searchReadCodes=new Set(['legacy-layout','stale-bundle','skill-not-found','workspace-swapping']);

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
        if(fs.lstatSync(manifestPath).isFile())manifest=upgradeManifest(YAML.parse(readBoundedFile(manifestPath,'utf8',directory)));
      }catch{manifest=null;}
      copies.set(identity,{
        copy_id:copyId(directory),
        agents:[...agents].sort(),
        bundle:limit(manifest?.bundle,copyFields.bundle.maxLength),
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
      // Review gate: an Inbox or Off Skill is ranked by its name only. An Active, enabled Skill is ranked by its text and
      // judged after ranking, so a search costs about k gate checks, not one per registry Skill. A hit that fails the gate
      // is kept only when the query matches its name (name and state only); a hit on its hidden text is dropped, so
      // search is no oracle for hidden words. Residual: BM25 corpus statistics include hidden text, so `score` of a
      // servable hit can move; it is rounded to one decimal to keep that signal coarse.
      const docs=records.filter(({manifest})=>['active','inbox'].includes(manifest.lifecycle)).map(record=>{
        const {manifest,skillText}=record;
        if(manifest.lifecycle!=='active'||manifest.enabled===false)
          return {record,name:manifest.name,desc:'',labels:[],withheld:servingDecision(ROOT,record)};
        const parsed=parseSkillLoose(skillText);
        // Invalid frontmatter is ranked by its name only, so an error never names a Skill because of a hidden word.
        if(!parsed&&hasYamlFrontmatter(skillText))return {record,name:manifest.name,desc:'',labels:[],invalidFrontmatter:true};
        const description=parsed?.frontmatter?.description;
        const labels=manifest.provenance_meta?.labels;
        return {
          record,name:manifest.name,bundle:manifest.bundle,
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
      // Servable hits keep their rank; withheld hits (query matches the name) follow, sorted by name, so neither their
      // presence nor their order depends on hidden text. Gate checks stop once k servable hits are found.
      const servable=[],withheldHits=[];
      for(const hit of rankBM25(docs,query,docs.length)){
        if(!hit.withheld&&servable.length>=k)continue;
        hit.withheld??=servingDecision(ROOT,hit.record);
        if(hit.withheld.servable)servable.push(hit);
        else if(searchMatch(query,hit.name,'')>0)withheldHits.push(hit);
      }
      const ranked=gatedOrder([...servable.map(hit=>({row:hit,name:hit.name,servable:true})),
        ...withheldHits.map(hit=>({row:hit,name:hit.name,servable:false}))],k);
      const roots=ranked.length?copyRoots():new Map();
      const results=ranked.map(({record,name,bundle,desc,score,invalidFrontmatter,withheld})=>{
        if(withheld&&!withheld.servable)return {name,state:withheld.state,servable:false};
        const {manifest}=record;
        const {lifecycle,enabled}=manifest;
        if(invalidFrontmatter)throw invalidSkillFrontmatter(record);
        const copies=searchCopies(name,record,roots,limit);
        return {
          name,version:String(manifest.version),lifecycle,...(enabled!==undefined?{enabled}:{}),
          bundle:limit(bundle,copyFields.bundle.maxLength),description:desc,score:publicScore(score),
          ...publicOrigin(manifest.provenance_meta?.origin_url,url=>limit(url,originFields.origin_url.maxLength)),
          ...sourceOf(record),scope:copies.some(copy=>copy.matches_canonical)?'global':'registry',copies
        };
      });
      const governed=new Set(records.map(({manifest})=>manifest.name));
      const installed=scanHarnessSkills().filter(skill=>searchMatch(query,skill.name,'')>0&&!governed.has(skill.name))
        .map(skill=>({name:skill.name,lifecycle:'ungoverned',installed_in:skill.harnesses}));
      const warnings=installed.length?[{type:'installed-ungoverned',message:'Installed skills are not searchable as governed skills. Use adopt to bring them into the registry.'}]:[];
      // The query is not echoed: a reply carries only what the gate let through.
      return envelope({command:'search',
        data:{k,results,installed_ungoverned:installed,...readOperationState(ROOT),...(truncated?{truncated:true}:{})},warnings});
    });
  }catch(error){
    if(['invalid-manifest','invalid-frontmatter'].includes(error.code)){
      return envelope({command:'search',errors:[publicToolError(error,'registry_search')]});
    }
    if(error.code==='lock-io'||error.syscall||SYSTEM_ERROR.test(error.code||''))throw error;
    const known=searchReadCodes.has(error.code);
    const publicMessage=['legacy-layout','skill-not-found','workspace-swapping'].includes(error.code);
    return envelope({command:'search',errors:[{
      code:known?error.code:'failed',
      message:publicMessage?error.message:'Could not verify the ranked Skills in the current workspace.',
      hint:(publicMessage&&error.hint)||'Check workspace access, then retry registry_search.'
    }]});
  }
}

function queuedLifecycleNote(action,name){
  if(action!=='sync'&&action!=='activate')return '';
  try{
    return withWorkspaceRead(ROOT,()=>{
      const record=loadWorkspace(ROOT,{withBundleHashes:false}).find(entry=>entry.manifest?.name===name);
      if(!record)return '';
      const {state}=servingDecision(ROOT,record);
      if(action==='sync'&&state==='inbox'){
        return 'Skill is in the Inbox. The owner reviews findings and activates it before approving sync. ';
      }
      if(action==='sync'&&state==='off')return 'Skill is Off. The owner reviews activation before approving sync. ';
      let undecided=state==='high-undecided';
      if(['scan-stale','scan-missing'].includes(state)||(action==='activate'&&['inbox','off'].includes(state))){
        try{assertAcceptedFindings(record.dir,name,{workspaceRoot:ROOT});}
        catch(error){undecided=error.code==='scan-high';}
      }
      return undecided?"High findings await the owner's review and decision in a terminal. ":'';
    });
  }catch{return '';}
}

// A request whose state already holds could never be approved; answer instead of queueing it.
const ALREADY_ACTIVE='Already active: installing it for an agent is action "sync" with targets.';
function stateHolds(action,name){
  if(action!=='activate')return false;
  try{
    return withWorkspaceRead(ROOT,()=>{
      const manifest=loadWorkspace(ROOT,{withBundleHashes:false}).find(entry=>entry.manifest?.name===name)?.manifest;
      return manifest?.lifecycle==='active'&&manifest.enabled!==false;
    });
  }catch{return false;}
}

function lifecycleRequest({skill,action,source,reason='',targets=[],agent='mcp-agent'}={},settings){
  if(Array.isArray(targets))targets=targets.map(target=>typeof target==='string'?canonicalTargetId(target):target);
  // install-source names a GitHub repository instead of a Skill; the owner's approval runs the reviewed add --install plan.
  if(action==='install-source'){
    if(skill!==undefined)return {error:'install-source takes source and targets, not skill'};
    skill=installSourceInput(source);
    if(!skill)return {error:'source must be owner/repo or https://github.com/owner/repo'};
    if(!targets.length)return {error:'install-source requires explicit targets'};
  }else if(source!==undefined)return {error:'source applies only to install-source'};
  else if(!KEBAB.test(skill))return {error:'skill must be a bounded kebab-case name'};
  if(typeof reason!=='string'||reason.length>MAX_TEXT_CHARS)return {error:'reason must be a string (max 1024 chars)'};
  if(targets.length>16||targets.some(target=>!KEBAB.test(target)))return {error:'targets must be up to 16 harness IDs'};
  const unknown=targets.filter(target=>target!=='codex'&&!isInstallTargetId(target));
  if(unknown.length)throw unsupportedTarget(unknown);
  if(action==='unsync'&&!targets.length)return {error:'unsync requires explicit targets; ask the agent to re-request with targets'};
  if(typeof agent!=='string'||agent.length>64||!KEBAB.test(agent))return {error:'agent must be a kebab-case name (max 64 chars)'};
  if(stateHolds(action,skill))return {queued:false,note:ALREADY_ACTIVE};
  const lock=acquireLock(path.join(ROOT,'registry','request-queue.lock'));
  if(lock.code==='lock-io')throw Object.assign(new Error(lock.reason),{code:lock.code});
  if(lock.locked)return {queued:false,error:'request queue busy',retry:'retry shortly'};
  let id;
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
    id=`req-${day}-${agent}-${randomUUID()}`;
    const req={id,requested_at:new Date().toISOString(),skill,action,...(action==='install-source'?{source:skill}:{}),reason,targets:[...new Set(targets)],requested_by:agent,actor:requestActor,status:'pending',machine:machineName()};
    atomicWriteFile(path.join(REQUESTS_DIR,id+'.json'),JSON.stringify(req,null,2));
  }finally{lock.release();}
  const blocker=queuedLifecycleNote(action,skill);
  return {queued:true,request_id:id,note:`${blocker}Queued for owner review. Check later with request_status {id: "${id}"}.`};
}

// ponytail: offset paging keeps large workspaces under agent tool-output limits; add a cursor if lists start changing mid-read.
const pageArgs={limit:{type:'number'},offset:{type:'number'}};
function page(list,a,size){
  const offset=Math.max(0,Number(a?.offset)||0),limit=Math.min(200,Math.max(1,Number(a?.limit)||size));
  const next=offset+limit<list.length?offset+limit:undefined;
  return {items:list.slice(offset,offset+limit),paging:{total:list.length,offset,returned:Math.max(0,Math.min(limit,list.length-offset)),...(next!==undefined&&{next_offset:next})}};
}
function registryStatus(a){
  const operations=readOperations(ROOT);
  const status=readInstallStatus(ROOT);
  const current=operations.current_operation;
  const busy=current?operationBusy(current):null;
  const notice=busy&&{
    code:busy.code,
    message:redactErrorText(busy.message),
    hint:busyHints.mcp
  };
  if(status.error)return {...status,...operations};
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
    const {hint,...freshness}=status.freshness;
    const {items:rows,paging}=page(skills,a,100);
    // Review gate: a row of a non-servable Skill keeps its name and install state, never its description or metadata.
    const records=new Map(loadWorkspace(ROOT,{withBundleHashes:false}).map(record=>[record.manifest?.name,record]));
    const rawLabels=name=>{const meta=records.get(name)?.manifest;return meta?.provenance_meta?.labels??meta?.labels??[];};
    // One batch decision for the page (the scan state is read once); a name the workspace does not hold is judged alone.
    const known=rows.map(row=>records.get(row.name)).filter(Boolean),decisions=servingDecisions(ROOT,known);
    const batch=new Map(known.map((record,i)=>[record,decisions[i]]));
    const skillPage=rows.map(row=>{
      const decision=records.has(row.name)?batch.get(records.get(row.name)):servingDecision(ROOT,row.name);
      return decision.servable?{...row,labels:normalizeLabels(rawLabels(row.name))}
        :{name:row.name,state:decision.state,servable:false,installed_in:row.installed_in};
    });
    // Labels are Skill text: the vocabulary and the spelling of each label come only from the servable rows of this
    // page (install-status normalizes against every Skill; request K-E9).
    const tag_vocabulary=tagVocabulary(skillPage.filter(row=>row.servable!==false));
    for(const row of skillPage)if(row.servable!==false)row.labels=normalizeLabels(row.labels,tag_vocabulary);
    return {generated:j.generated,total:skills.length,skills:skillPage,...(paging.returned<skills.length&&{paging}),tag_vocabulary,
      load_failures:{...failures,items},...freshness,...operations,
      ...(busy?{notice,operation_running:true,current_operation:redactErrorText(busy.current_operation),
        stale:true,snapshot_age:Math.max(0,Date.now()-Date.parse(j.generated))}:hint?{hint}:{})};
  }catch(e){return {error:e.message};}
}

function lookupSkill({name,full,file}){
  if(!SKILL_NAME_PATTERN.test(name)){
    const diagnostic=selectionDiagnostic(false);
    return {error:diagnostic.message,...diagnostic};
  }
  try{
    return withWorkspaceRead(ROOT,()=>{
      const records=loadWorkspace(ROOT,{withBundleHashes:false});
      const detail=skillDetail(ROOT,name,{full,file,records});
      const missing=detail.error==='unknown skill: '+name;
      // Broken files are reported by path for every Skill, servable or not; the error never carries Skill text.
      const invalid=records.find(record=>record.manifestError&&path.basename(record.relDir)===name);
      if(missing&&invalid)throw invalidWorkspaceData('YAML',invalid.relDir+'/skill.yaml');
      const record=records.find(record=>record.manifest?.name===name);
      if(record&&hasYamlFrontmatter(record.skillText)&&!parseSkillLoose(record.skillText))throw invalidSkillFrontmatter(record);
      if(missing)return {
        error:`No Skill named ${name}.`,
        code:'skill-not-found',name,state:'unknown',
        hint:'Call registry_search to find the exact name.'
      };
      return {...detail,...readOperationState(ROOT)};
    },name);
  }catch(error){
    if(['invalid-manifest','invalid-frontmatter','skill-swapping','legacy-layout'].includes(error.code))throw error;
    return {error:error.message,cause:error,stale:true,source:'live',
      hint:'Check the Skill name and ask the owner to check the workspace files, then retry.'};
  }
}
function driftReport(a={}){
  const hint=auditHint;
  try{
    const file='registry/harness-audit.json';
    const report=parseWorkspaceJson(fs.readFileSync(path.join(ROOT,file),'utf8'),file,hint);
    if(auditSnapshotIncompatible(report))return {
      error:'The harness audit snapshot uses an older list of agents.',
      code:'harness-audit-incompatible',stale:true,hint
    };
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
        id,hint:auditHint.replace(', or run',' to review the legacy installation, or run')
      }));
    }
    const f=String(a.name||'').toLowerCase();
    const selected=(report.skills||[]).filter(s=>(!f||s.name.toLowerCase().includes(f))&&(!a.drifted_only||Object.values(s.targets||{}).some(t=>t?.drift||t?.kind==='invalid')));
    const {items,paging}=page(selected,a,50);
    report.skills=items;
    if(a.name||a.drifted_only||paging.returned<selected.length)report.paging=paging;
    const operation=readOperationState(ROOT);
    return {...report,stale:true,hint,...operation,...(operation.operation_running?{snapshot_age:Math.max(0,Date.now()-Date.parse(report.generated))}:{})};
  }catch(e){
    if(e.code!=='ENOENT')throw e;
    return {
      error:'No harness audit snapshot is available.',
      code:'harness-audit-missing',stale:true,hint
    };
  }
}

function requestStatus({id}={},settings){
  if(!isRequestId(id))return {error:'invalid request ID'};
  const file=path.join(REQUESTS_DIR,id+'.json');
  try{
    // Do not follow a linked queue, a linked request, or oversized draft content.
    const queue=fs.lstatSync(REQUESTS_DIR,{throwIfNoEntry:false});
    if(queue?.isSymbolicLink())return {error:'The request file for id is unavailable.'};
    if(queue&&!queue.isDirectory())throw Object.assign(new Error('The request queue must be a directory.'),{code:'ENOTDIR'});
    const stat=queue&&fs.lstatSync(file,{throwIfNoEntry:false});
    if(!stat)return {
      error:'No request matches id.',
      code:'request-not-found',
      hint:'Check the ID returned by lifecycle_request or propose_skill.'
    };
    if(!stat.isFile())return {error:'The request file for id is unavailable.'};
    const request=parseRequest(readBoundedFile(file,'utf8',ROOT),id+'.json');
    if(!request||request.id!==id)throw invalidWorkspaceData('JSON request','registry/_requests/<id>.json');
    let status=request.status;
    if(!['pending','approved','denied','expired'].includes(status))return {error:'The request file for id has an unsupported status.'};
    const expiry=Date.parse(request.expires_at||'');
    const ttlDays=request.kind==='propose_skill'?settings['preferences.propose.ttl_days'].value:7;
    if(status==='pending'&&(Number.isFinite(expiry)?expiry<=Date.now():staleness(request,Date.now(),ttlDays).stale))status='expired';
    const reason=String(request.decision_reason||'');
    // Approving applies the change in one step; the request file records the outcome (completed, result).
    const result=typeof request.result==='string'?request.result:null;
    const completed=request.completed===true||requestCompleted(request,ROOT);
    const done=request.action==='install-source'?`${request.installed?.length??0} Skills from ${request.skill} are installed in ${request.targets.join(', ')}.`
      :request.action==='activate'?`${request.skill} is active.`
      :request.action==='deactivate'?`${request.skill} is Off.`
      :request.action==='remove'?`${request.skill} is removed from the workspace.`
      :`${request.skill} ${request.action==='unsync'?'is removed from':'is installed in'} ${request.targets.join(', ')}.`;
    const next_step=status==='pending'?'Wait for the owner to review this request.'
      :status==='denied'?(reason?`Denied: ${reason}. Do not retry without a new reason.`:'Denied by the owner without a reason. Ask the owner before filing again.')
      :status==='expired'?'Expired; ask the owner whether a new request is needed.'
      :completed?`Approved and done: ${done}`
      :request.action==='propose'?'Approved; proposal files were applied. Ask the owner about activation or installation.'
      :`Approved, but the change is not in place now${result?` (result: ${result})`:''}. `
        +`Ask the owner to check pitbox requests show ${id}.`;
    return {id,kind:request.kind||'lifecycle_request',action:request.action,skill:request.skill,status,completed,
      ...(result?{result}:{}),decided_at:request.decided_at||null,reason,request_reason:String(request.reason||''),next_step};
  }catch(error){
    if(error.code==='invalid-manifest')throw error;
    return {error:'The request file for id is unavailable.',cause:error};
  }
}

const TOOLS=[
  {name:'registry_status',
    description:'Lifecycle and install state of every Skill, plus running and last operations. 100 per page; follow '+
      'paging.next_offset.',
        inputSchema:{type:'object',additionalProperties:false,properties:{name:{type:'string',maxLength:100},...pageArgs},required:[]},
          handler:registryStatus},
  {name:'registry_search',
    description:'Find Skills by name or keyword. Skills withheld by the scan gate return name and state only.',
      inputSchema:{type:'object',additionalProperties:false,
        properties:{query:{type:'string',maxLength:1024},k:{type:'number',default:5}},required:['query']},
          resultSchema:searchResultSchema,handler:a=>search(a.query,a.k||5)},
  {name:'skill_detail',description:'Read an active Skill without installing it: an excerpt, full: true for SKILL.md and files, or '+
    'file for one file. Others: name and state.',
      inputSchema:{type:'object',additionalProperties:false,
        properties:{name:{type:'string',maxLength:100},full:{type:'boolean'},
          file:{type:'string',maxLength:1024,description:'path from files'}},required:['name']},handler:lookupSkill},
  {name:'lifecycle_request',
    description:'Ask the owner to activate, deactivate, sync, unsync or remove a Skill, or to install-source a GitHub repo (source, '+
      'targets). Install for an agent: sync. Approval applies it. Returns a request ID.',
        inputSchema:{type:'object',additionalProperties:false,
          properties:{skill:{type:'string',maxLength:100},
            action:{type:'string',enum:['activate','deactivate','sync','unsync','remove','install-source']},
              source:{type:'string',maxLength:200,description:'owner/repo'},
              targets:{type:'array',items:{type:'string',maxLength:100},
                description:'claude-code, agents (= codex), pi, opencode, cursor (= Grok Build)'},
              agent:{type:'string',description:'your own label, not a target'},reason:{type:'string'}},required:['action']},
    handler:lifecycleRequest},
  {name:'propose_skill',description:'Queue a Skill draft (files with SKILL.md) for the owner to review. Returns a request ID.',
    inputSchema:{type:'object',additionalProperties:false,
      properties:{name:{type:'string',maxLength:100},description:{type:'string'},
        files:{type:'array',items:{type:'object',additionalProperties:false,properties:{path:{type:'string'},content:{type:'string'}},
          required:['path','content']}},
        questions:{type:'array',items:{type:'object',additionalProperties:false,properties:{q:{type:'string'}},required:['q']}},
        reason:{type:'string'},agent:{type:'string',description:'kebab-case label, not verified'}},required:['name','description','agent']},
    handler:proposeSkill},
  {name:'drift_report',description:'Last harness audit: install state and drift per agent folder. drifted_only: true filters; 50 per '+
    'page.',inputSchema:{type:'object',additionalProperties:false,
      properties:{name:{type:'string',maxLength:100},drifted_only:{type:'boolean'},
      ...pageArgs},required:[]},handler:driftReport},
  {name:'pack_list',description:'List the defined Packs with their members and store revision.',
    inputSchema:{type:'object',additionalProperties:false,properties:{},required:[]},handler:packList},
  {name:'request_status',description:'Decision, completion and next step of a request ID from lifecycle_request or propose_skill.',
    inputSchema:{type:'object',additionalProperties:false,properties:{id:{type:'string',maxLength:128}},required:['id']},
      handler:requestStatus}
];

const SKILL_TEXT_FIELDS=['skill_md_excerpt','skill_md','content'];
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
        // The unknown name is client input and is not echoed; the allowed names are.
        if(schema.additionalProperties===false){
          return `${field} contains an unsupported field. Allowed: ${Object.keys(schema.properties).join(', ')||'none'}`;
        }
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
  if(cause.code==='workspace-busy'){
    const {current_operation:current}=readOperations(ROOT);
    const diagnostic=current?operationBusy(current):cause;
    return {code:diagnostic.code,message:redactErrorText(diagnostic.message),hint:busyHints.mcp,current_operation:redactErrorText(diagnostic.current_operation??null)};
  }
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

const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const isRpcId=value=>typeof value==='string'||Number.isInteger(value);

function frameError(code,message,id){
  return {jsonrpc:'2.0',id:isRpcId(id)?id:modernFraming?undefined:null,error:{code,message}};
}

function handle(msg){
  if(!isObject(msg))return frameError(-32600,'invalid request');
  const {id,method}=msg;
  if(id===undefined&&typeof method==='string')return null;
  const meta=msg.params?._meta;
  const modern=method==='server/discover'||
    (isObject(meta)&&[PROTOCOL_KEY,CAPABILITIES_KEY,CLIENT_KEY].some(key=>Object.hasOwn(meta,key)));
  if(modern)modernFraming=true;
  if(typeof method!=='string')return frameError(-32600,'invalid request',id);
  // Only legacy traffic can omit per-request metadata. Keep pre-handshake legacy calls
  // compatible until the client identifies itself as modern.
  const missingModernMetadata=!modern&&modernFraming&&initializedClient===undefined&&method!=='initialize';
  if((modern||missingModernMetadata)&&!isRpcId(id))return frameError(-32600,'invalid request');
  const replyErr=(code,message,data)=>({jsonrpc:'2.0',id,error:{code,message:redactErrorText(message),...(data?{data}:{})}});
  if(missingModernMetadata)return replyErr(-32602,'Missing or invalid request metadata.');
  modernFraming=modern;
  if(modern){
    const requested=meta?.[PROTOCOL_KEY];
    if(typeof requested!=='string'||!isObject(meta?.[CAPABILITIES_KEY])){
      return replyErr(-32602,'Modern requests require a protocol version and client capabilities in _meta.');
    }
    if(!MODERN_VERSIONS.includes(requested)){
      return replyErr(-32022,'Unsupported protocol version',{supported:MODERN_VERSIONS,requested});
    }
    const client=meta[CLIENT_KEY];
    if(client!==undefined&&(!isObject(client)||typeof client.name!=='string'||typeof client.version!=='string')){
      return replyErr(-32602,'Client information requires a name and version.');
    }
    if(['initialize','ping','logging/setLevel','notifications/initialized','notifications/roots/list_changed'].includes(msg.method)){
      return replyErr(-32601,'The JSON-RPC method is not supported.');
    }
  }
  const reply=(result)=>({jsonrpc:'2.0',id,result:modern?{...result,resultType:'complete',_meta:RESULT_META}:result});
  if(msg.method==='server/discover'){
    return reply({supportedVersions:MODERN_VERSIONS,capabilities:{tools:{}},instructions:serverInstructions(meta[CLIENT_KEY]?.name),
      ttlMs:60000,cacheScope:'private'});
  }
  // LEGACY era (initialize handshake, <= 2025-11-25): echo the client-requested version if supported.
  if(msg.method==='initialize'){
    initializedClient=msg.params?.clientInfo?.name||'';
    const requested=msg.params?.protocolVersion;
    const protocolVersion=requested?(LEGACY_VERSIONS.includes(requested)?requested:LEGACY_VERSIONS[0]):LEGACY_VERSIONS.at(-1);
    return reply({protocolVersion,capabilities:{tools:{}},serverInfo:SERVER_INFO,instructions:serverInstructions(initializedClient)});
  }
  if(msg.method==='notifications/initialized')return null;
  if(msg.method==='tools/list'){
    const tools=TOOLS.map(({name,description,inputSchema})=>({name,description,inputSchema}));
    return reply(modern?{tools,ttlMs:300000,cacheScope:'public'}:{tools});
  }
  if(msg.method==='tools/call'){
    const {name,arguments:args={}}=msg.params||{};
    const toolResult=(payload,isError=false)=>reply({
      content:[{type:'text',text:JSON.stringify(redactErrorText(payload))}],...(isError?{isError:true}:{})
    });
    const toolError=(error)=>{
      const details=publicToolError(error,name);
      if(typeof error.error!=='string')return toolResult(details,true);
      const {queued,retry,stale,source}=error;
      const legacyMessage=details.code==='workspace-io-error'&&error.cause?.code==='ENOENT'
        ?redactErrorText(error.error):details.message;
      const subject=typeof error.state==='string'?{name:error.name,state:error.state}:{};
      return toolResult({error:legacyMessage,queued,retry:retry&&redactErrorText(retry),stale,source,...subject,...details},true);
    };
    if(!modern&&name==='sync_request'){
      return toolError({code:'tool-retired',message:'The sync_request tool has been retired.',
        hint:'Call lifecycle_request with action: "sync".'});
    }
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
      ?'PITBOX_ROOT does not point to a Pitbox workspace. Run pitbox init <workspace path> to make an existing workspace the default, or to create one.'
      :'No Pitbox workspace found. Run pitbox init <workspace path> to make an existing workspace the default, or to create one.',{code:'no-workspace',hint:'Run pitbox init <workspace path> to make an existing workspace the default, or to create one.'});
    try{
      const client=modern?meta[CLIENT_KEY]?.name:meta?.clientInfo?.name??initializedClient;
      requestActor=resolveActor({client:client??''});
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
      // Skill text keeps documented example paths; every other field is redacted as usual.
      const fields={...res},text={};
      for(const key of SKILL_TEXT_FIELDS)if(fields[key]!==undefined){text[key]=fields[key];delete fields[key];}
      const safe=redact(fields,{root:ROOT});
      for(const [key,value] of Object.entries(text))safe[key]=redact(value,{root:ROOT,keepDefaultWorkspaceExample:true});
      const payload=()=>({content:[{type:'text',text:JSON.stringify(safe)}]});
      let result=payload();
      if(name==='registry_search'){
        const {results,installed_ungoverned:installed}=safe.data;
        const tooLarge=()=>Buffer.byteLength(JSON.stringify(result))>MAX_SEARCH_BYTES;
        while(tooLarge()&&(installed.length||results.length>1)){
          if(installed.length)installed.pop();
          else results.pop();
          safe.data.truncated=true;
          result=payload();
        }
        if(tooLarge())return toolError({code:'search-response-too-large',message:'The registry search response exceeds 2 KB.',hint:'Retry registry_search with a smaller k or a more specific query.'});
      }
      return reply(result);
    }catch(e){return toolError(e);}
  }
  if(msg.method==='ping')return reply({});
  if(!modern&&String(msg.method||'').startsWith('notifications/'))return null;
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
        process.stdout.write(JSON.stringify(frameError(-32600,'request too large'))+'\n');
        buf='';draining=true;
      }else buf+=segment;
    }
    if(newline<0)break;
    const line=buf.trim();buf='';bytes=0;
    const discard=draining;draining=false;start=newline+1;
    if(discard||!line)continue;
    let msg;
    try{msg=JSON.parse(line);}catch{process.stdout.write(JSON.stringify(frameError(-32700,'parse error'))+'\n');continue;}
    const res=handle(msg);
    if(res)process.stdout.write(JSON.stringify(res)+'\n');
  }
});
// Exit only after queued replies are flushed: stdout pipes are asynchronous on macOS.
process.stdin.on('end',()=>process.stdout.write('',()=>process.exit(0)));
// keep alive silently; never log to stdout (protocol only)
