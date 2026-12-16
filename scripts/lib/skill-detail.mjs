import {buildInstallStatus} from './install-status.mjs';
import {normalizeLabels} from './labels.mjs';
import {loadWorkspace} from './workspace.mjs';
import {servingDecision} from './review-gate.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {bundleRelativePath,skillFile,skillFiles} from './skill-files.mjs';
import {isInstalledFile} from './copy-set.mjs';

export const auditHint='Ask the owner to run `pitbox harness audit --json`, or run it if you have shell access.';

export function readInstallStatus(root,options){
  const hint=auditHint;
  try{
    // A live read is current: no hint, so agents are not sent to run an audit for nothing.
    return {report:buildInstallStatus(root,options),freshness:{stale:false,source:'live'}};
  }catch(error){
    const details=['legacy-layout','workspace-swapping'].includes(error.code)?{code:error.code,message:error.message,hint:error.hint}:error.code==='workspace-busy'?{code:error.code,hint:error.hint}:{hint};
    return {error:error.message,stale:true,source:'live',...details};
  }
}

// The only shape an agent surface returns for a Skill whose text may not leave Pitbox (review gate, plan 0.1.1).
const WITHHELD_NOTES={off:'The owner turned this Skill off.',retired:'This Skill is retired.',
  inbox:'This Skill waits in the Inbox for review.',
  unknown:'Pitbox cannot judge this Skill now.'};
export function withheldSkill({name,state}){
  return {name,state,servable:false,
    note:`${WITHHELD_NOTES[state]??'This Skill waits for the owner\'s review.'} `
      +'Only name and state are shown; ask the owner if you need it.'};
}

// Search order behind the review gate, shared by the MCP and the plugin search: servable hits keep their rank, withheld
// hits follow sorted by name, so neither their presence nor their order depends on hidden text. entries: [{row, name,
// servable}] in rank order. Scores are rounded to one decimal: corpus statistics include hidden text.
export function gatedOrder(entries,k){
  const withheld=entries.filter(entry=>!entry.servable).sort((a,b)=>a.name.localeCompare(b.name));
  return [...entries.filter(entry=>entry.servable),...withheld].slice(0,k).map(entry=>entry.row);
}
export const publicScore=score=>Number(Number(score).toFixed(1));

const refuse=(code,error,hint)=>({code,error,hint});
const PICK_HINT='Pick a path from the files list of skill_detail {name, full: true}.';
const FULL_LIMIT_HINT='Read single files with skill_detail {name, file}, or ask the owner.';

// Management files are recognised without regard to case (Windows resolves Skill.yaml as skill.yaml); the shared
// decision is isInstalledFile, given the lower-cased path.
const installable=relative=>isInstalledFile(relative.toLowerCase());
const isManifest=name=>name.toLowerCase()==='skill.yaml';

// Folders below the Skill root that hold their own skill.yaml are nested Skills: judged by their own state,
// never served through the parent.
function servedFiles(root,name){
  const {data}=skillFiles(root,name);
  if(data.truncated)return refuse('skill-too-large',`${name} has more files than the reader limit (512 files, depth 8).`,FULL_LIMIT_HINT);
  const nested=data.files.filter(file=>file.path.includes('/')&&isManifest(path.posix.basename(file.path)))
    .map(file=>path.posix.dirname(file.path)+'/');
  return {files:data.files.filter(file=>file.kind==='file'&&installable(file.path)&&!nested.some(dir=>file.path.startsWith(dir)))
    .map(({path:relative,size})=>({path:relative,size}))};
}

// One file without listing the whole Skill (works above the 512-file limit): installable, not inside a nested Skill.
function servedFile(bundle,file){
  let relative;
  try{relative=bundleRelativePath(String(file));}catch{return null;}
  if(!installable(relative))return null;
  const parts=relative.split('/');
  for(let depth=1;depth<parts.length;depth++){
    let names;
    try{names=fs.readdirSync(path.join(bundle,...parts.slice(0,depth)));}catch{return null;}
    if(names.some(isManifest))return null;
  }
  return relative;
}

function readServed(root,name,relative){
  let result;
  try{result=skillFile(root,name,relative);}
  catch(error){return refuse('file-unavailable',`${relative}: ${error.message}.`,PICK_HINT);}
  const code=/limit/.test(result.reason)?'file-too-large':'file-unsupported';
  if(result.kind==='unsupported')return refuse(code,`${relative}: ${result.reason}.`,
    'Ask the owner to open the file in Pitbox.');
  return result;
}

// skillDetail(root, name, {full, file}) -> metadata of one Skill. Skill text (excerpt, full SKILL.md, file manifest,
// single file) leaves only for a servable Skill; any other Skill returns name and state only.
// records: an optional workspace load the caller already holds (one load per call).
export function skillDetail(root,name,{full=false,file,records}={}){
  const status=readInstallStatus(root,{includeSkillText:true});
  if(status.error)return status;
  try{
    const s=(status.report.skills||[]).find(x=>x.name===name);
    if(!s)return {error:`unknown skill: ${name}`};
    // A load error names the file and the limit, never Skill text.
    if(s.skill_md_error)return {error:s.skill_md_error};
    const record=(records??loadWorkspace(root,{withBundleHashes:false})).find(entry=>entry.manifest?.name===name);
    const decision=servingDecision(root,record??name);
    if(!decision.servable)return withheldSkill(decision);
    const {declared_author,source_owner,prefix,changed_at,ingested_at,bundle,source_id,source_label}=s;
    const meta={name:s.name,state:decision.state,version:s.version,lifecycle:s.lifecycle,
      ...(s.enabled!==undefined?{enabled:s.enabled}:{}),layer:s.layer,
      origin:s.origin,source_id,source_label,
      // Own spelling only: install-status spells labels like other, possibly hidden, Skills (request K-E9).
      labels:normalizeLabels(record?.manifest?.provenance_meta?.labels??record?.manifest?.labels??[]),
      custom:s.custom,updated:s.updated??s.added??null,
      updated_by:s.updated_by||'unknown (before v0.1)',actor_note:'reported by the client',installed_in:s.installed_in,path:s.path,
      declared_author,source_owner,prefix,changed_at,ingested_at,bundle:bundle??undefined,...status.freshness};
    if(file!==undefined){
      const relative=servedFile(path.join(root,s.path),file);
      if(!relative)return refuse('file-not-served',
        `${file} is not served: not an installable file of ${name} (management file, nested Skill or invalid path).`,PICK_HINT);
      const read=readServed(root,name,relative);
      if(read.error)return read;
      return {...meta,file:read.path,kind:read.kind,...(read.mime?{mime:read.mime,imageBase64:read.imageBase64}:{content:read.content})};
    }
    const skill=readServed(root,name,'SKILL.md');
    if(skill.error)return skill;
    if(!full)return {...meta,skill_md_excerpt:skill.content.slice(0,4000)};
    const listed=servedFiles(root,name);
    return listed.error?listed:{...meta,skill_md:skill.content,files:listed.files};
  }catch(e){return {error:e.message};}
}
