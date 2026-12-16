import {loadWorkspace,validateWorkspace} from './workspace.mjs';
import {withWorkspaceRead} from './concurrency.mjs';
import {scanHarnessInstallations} from './harness-paths.mjs';
import {normalizeLabels,tagVocabulary} from './labels.mjs';
import {isLegacyInstallId,parseSkillLoose} from './cli/core.mjs';
import {probeInstalledCopy} from './drift.mjs';
import {redact} from './redact.mjs';
import {sourceOf} from './source-id.mjs';
import path from 'node:path';

export function readProvenance(meta,root,{includeUpstreamPath=false}={}){
  const text=(value,limit)=>{
    if(typeof value!=='string'||!value.trim())return undefined;
    const safe=redact(value,{root,hideUrls:true}).replace(/[\u0000-\u001f\u007f]/g,' ').trim();
    return safe.length>limit?safe.slice(0,limit-1)+'…':safe;
  };
  const date=value=>{
    if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT/.test(value))return undefined;
    const day=value.slice(0,10);
    const midnight=new Date(day+'T00:00:00.000Z');
    if(!Number.isFinite(midnight.getTime())||midnight.toISOString().slice(0,10)!==day)return undefined;
    const timestamp=new Date(value);
    return Number.isFinite(timestamp.getTime())?timestamp.toISOString():undefined;
  };
  const locator=includeUpstreamPath&&typeof meta?.upstream_path==='string'?meta.upstream_path:undefined;
  const upstream_path=locator&&locator.length<=512&&text(locator,512)===locator?locator:undefined;
  const declared_author=text(meta?.declared_author,96);
  const source_owner=text(meta?.source_owner,96);
  const prefix=text(meta?.prefix,96);
  const changed_at=date(meta?.changed_at);
  const ingested_at=date(meta?.ingested_at);
  return {declared_author,source_owner,...(includeUpstreamPath?{upstream_path}:{}),prefix,changed_at,ingested_at};
}

// Summarize existing validation without exposing YAML parser excerpts or input values.
function loadFailures(records,validation){
  const byPath=new Map();
  for(const error of validation.errors){
    const folder=error.split(':')[0].replace(/\/(?:SKILL\.md|skill\.yaml)$/,'');
    if(!byPath.has(folder))byPath.set(folder,[]);
    byPath.get(folder).push(error);
  }
  const items=[];
  let total=0;
  for(const record of records){
    const errors=byPath.get(record.relDir)||[];
    if(!record.loadError&&!errors.length)continue;
    total++;
    if(items.length>=50)continue;
    let code='validation-failed',message='Skill validation failed; run pitbox validate for details.';
    if(record.loadError){
      code='scan-limit';
      message=`${record.loadError.message.includes(': skill.yaml over 1 MiB')?'skill.yaml':'SKILL.md'} exceeds the 1 MiB read limit.`;
    }else if(record.manifestError){code='invalid-manifest';message='Invalid YAML in skill.yaml.';}
    else if(errors.some(error=>error.includes(': invalid SKILL.md frontmatter:'))){code='invalid-frontmatter';message='Invalid frontmatter in SKILL.md.';}
    else if(errors.includes(record.relDir+': missing skill.yaml'))message='Missing skill.yaml.';
    else if(errors.includes(record.relDir+': missing SKILL.md'))message='Missing SKILL.md.';
    const clean=(value,max)=>value.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max);
    const name=typeof record.manifest?.name==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.manifest.name)?record.manifest.name:path.basename(record.dir);
    items.push({name:clean(name,128),path:clean(record.relDir,512),code,message:message.slice(0,200)});
  }
  return {total,items,truncated:total>items.length};
}

export function buildInstallStatus(root,{includeSkillText=false}={}){
  return withWorkspaceRead(root,()=>readInstallStatus(root,includeSkillText));
}

function readInstallStatus(root,includeSkillText){
  const records=loadWorkspace(root,{withBundleHashes:false});
  const validation=validateWorkspace(root,records,{enforceBaseline:false});
  const installed=scanHarnessInstallations();
  const validity=new Map();
  const skills=records.filter(record=>record.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name)).map(record=>{
    const m=record.manifest,meta=m.provenance_meta,installation=installed.get(m.name);
    const targets=Object.keys(installation?.perHarness||{});
    const usable=id=>{
      const copy=installation.perHarness[id];
      if(!copy.realpath||copy.kind==='broken'||copy.kind==='invalid')return false;
      if(!validity.has(copy.realpath))validity.set(copy.realpath,!probeInstalledCopy(copy).reason);
      return validity.get(copy.realpath);
    };
    const description=parseSkillLoose(record.skillText)?.frontmatter?.description;
    return {
      name:m.name,description:typeof description==='string'?description:(m.description||''),version:String(m.version),
      author:m.author,category:m.category,bundle:m.bundle,lifecycle:m.lifecycle,
      ...(m.enabled!==undefined?{enabled:m.enabled}:{}),
      publication:m.publication,artifact_type:m.artifact_type,path:record.relDir,
      installed_in:targets.filter(id=>!isLegacyInstallId(id)&&usable(id)),
      legacy_installed_in:targets.filter(id=>isLegacyInstallId(id)&&usable(id)),
      invalid_installed_in:targets.filter(id=>!usable(id)),
      layer:typeof meta?.layer==='string'?meta.layer:null,author_handle:meta?.author_handle??null,origin:meta?.origin??null,
      origin_tool:meta?.origin_tool??null,labels:meta?.labels??m.labels??[],custom:meta?.custom??{},
      added:meta?.ingested_at??null,updated:meta?.updated_at??meta?.ingested_at??null,
      updated_by:meta?.updated_by??'unknown (before v0.1)',origin_url:meta?.origin_url??null,...sourceOf(record),
      ...readProvenance(meta,root),
      ...(includeSkillText?{skill_md_excerpt:record.skillText?.slice(0,4000)||'',...(record.loadError?{skill_md_error:record.loadError.message}:{})}:{})
    };
  });
  const tag_vocabulary=tagVocabulary(skills);
  for(const row of skills)row.labels=normalizeLabels(row.labels,tag_vocabulary);
  return {generated:new Date().toISOString(),skills,tag_vocabulary,load_failures:loadFailures(records,validation)};
}
