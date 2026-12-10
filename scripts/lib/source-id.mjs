// Source identity: an opaque, stable key for where Skills came from.
// Pitbox computes it from the intake context, never from manifest input. No local paths.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {hashFile} from './hashing.mjs';
import {HARNESS_PATHS} from './harness-paths.mjs';
import {normalizeInput} from './input-normalizer.mjs';

const short=value=>createHash('sha256').update(String(value)).digest('hex').slice(0,16);
const slug=value=>String(value||'').toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64);
export const SOURCE_ID_PATTERN='(?:github:[a-z0-9._-]{1,100}\\/[a-z0-9._-]{1,100}|(?:folder|archive|legacy):[0-9a-f]{16}|(?:installed|agent):[a-z0-9]+(?:-[a-z0-9]+)*)';
const SOURCE_ID=new RegExp(`^${SOURCE_ID_PATTERN}$`);
export const isSourceId=value=>typeof value==='string'&&SOURCE_ID.test(value);
// An install-source request names a GitHub repository as owner/repo or its https URL; anything else is refused.
export function installSourceInput(value){
  if(typeof value!=='string'||value.length>200)return null;
  const text=value.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'');
  return /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/.test(text)&&!text.includes('..')?text:null;
}
// A --source value: a Source ID, owner/repo or a GitHub repository URL. Everything else is refused.
export function sourceSelector(value){
  const text=String(value??'').trim();
  if(isSourceId(text))return text;
  if(/^[A-Za-z0-9-]{1,100}\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/.test(text)&&!text.includes('..')){
    const [owner,repo]=text.split('/');
    return sourceIdFor({kind:'github',owner,repo});
  }
  try{
    const github=/^https:\/\/github\.com\//i.test(text)?normalizeInput(text):null;
    if(github?.kind==='github'&&!github.subPath&&!github.selectedSkill)return sourceIdFor(github);
  }catch{}
  throw Object.assign(new Error('Choose a Source by its ID or as owner/repo.'),{code:'invalid-arguments',
    hint:'Use the source_id from pitbox status --json (for example github:owner/repo or folder:<key>) or owner/repo.'});
}

// context: {kind:'github',owner,repo} | {kind:'folder',path} | {kind:'archive',path|sha256} | {kind:'installed',target} | {kind:'agent',label}
export function sourceIdFor(context){
  switch(context?.kind){
    case 'github':return `github:${String(context.owner).toLowerCase()}/${String(context.repo).toLowerCase().replace(/\.git$/,'')}`;
    case 'folder':{
      const real=fs.realpathSync.native(context.path);
      return `folder:${short(process.platform==='win32'?real.toLowerCase():real)}`;
    }
    case 'archive':return `archive:${(context.sha256||hashFile(context.path)).slice(0,16)}`;
    case 'installed':return `installed:${slug(context.target)||'agent'}`;
    case 'agent':return `agent:${slug(context.label)||'agent'}`;
    default:throw new Error(`unknown Source kind: ${context?.kind}`);
  }
}

const agentLabel=id=>HARNESS_PATHS[id]?.label||(id==='agents'?'General agents':id);
// Only the last path segment, so a raw origin_url never discloses its folder.
const baseName=value=>{
  const segment=String(value||'').replace(/[\\/]+$/,'').split(/[\\/]/).pop()||'';
  try{return decodeURIComponent(segment).replace(/[\u0000-\u001f\u007f]/g,'').slice(0,128);}catch{return segment.slice(0,128);}
};
// A Skill root is skills/<lifecycle>/<category>/<folder>; lifecycle moves must not regroup it.
const legacyRoot=relDir=>String(relDir||'').split('/').slice(2,4).join('/');

// Read-time identity for any record, including manifests written before source_id existed.
export function sourceOf(record){
  const meta=record?.manifest?.provenance_meta||{};
  let id=isSourceId(meta.source_id)?meta.source_id:null;
  if(!id){
    let github=null;
    try{if(typeof meta.origin_url==='string')github=normalizeInput(meta.origin_url);}catch{}
    id=github?.kind==='github'?sourceIdFor(github):`legacy:${short(legacyRoot(record?.relDir))}`;
  }
  const [kind,key]=[id.slice(0,id.indexOf(':')),id.slice(id.indexOf(':')+1)];
  const local=['directory','zip'].includes(meta.origin)?baseName(meta.origin_url):'';
  const source_label={
    github:key,folder:local||'Local folder',archive:local||'Archive',
    installed:`Installed in ${agentLabel(key)}`,agent:`Proposed by ${key}`,legacy:'Source not recorded'
  }[kind];
  return {source_id:id,source_label};
}
