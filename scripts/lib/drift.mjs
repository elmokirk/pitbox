import fs from 'node:fs';
import path from 'node:path';
import {readBoundedFile,textSha256} from './hashing.mjs';
import {normalizedBundleHash,parseSkill} from './workspace.mjs';
import {parseFrontmatterLoose, compareSemVer, normalizeVersion} from './naming.mjs';

// Compare recorded versions on the same numeric basis as the other version commands.
const comparableVersion=value=>{
  const version=String(value??'').trim();
  return /^v?(?:\d+|\d+\.\d+|\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/.test(version)?normalizeVersion(version):null;
};

export function detectDrift({installedVersion=null,registryVersion=null,installedSkillSha=null,registrySkillSha=null}={}){
  const iv=comparableVersion(installedVersion),rv=comparableVersion(registryVersion);
  const versionOrder=iv&&rv?compareSemVer(iv,rv):0;
  const contentDiff=installedSkillSha!=null&&registrySkillSha!=null&&installedSkillSha!==registrySkillSha;
  if(versionOrder){
    return {direction:versionOrder>0?'ahead':'behind',kind:'version',installed_version:installedVersion,
      registry_version:registryVersion,...(contentDiff?{content_changed:true}:{})};
  }
  if(contentDiff){
    return {direction:'diverged',kind:'content',installed_version:installedVersion,registry_version:registryVersion};
  }
  return null;
}

export function installedSkillProbe(text){
  const t=String(text||'');
  let version=null,sha=null;
  if(t){
    sha=textSha256(t);
    const fm=parseFrontmatterLoose(t);
    const raw=fm?.metadata?.version??fm?.metadata?.skill_version??null;
    if(raw!=null)version=String(raw).trim();
  }
  return {version,sha};
}

// The same frontmatter and topology checks apply to audit, sync and registry views.
export function probeInstalledCopy(copy,{withHash=false,normalizedSkills,skip}={}){
  if(!copy)return {reason:null};
  if(copy.kind==='broken')return {reason:'Broken link'};
  if(!copy.realpath)return {reason:'missing SKILL.md'};
  const file=path.join(copy.realpath,'SKILL.md');
  if(copy.kind==='invalid'){
    return {reason:fs.existsSync(file)?'SKILL.md is unreadable or not a regular file':'missing SKILL.md'};
  }
  try{
    if(!fs.lstatSync(file).isFile())return {reason:'SKILL.md is not a regular file'};
    const text=readBoundedFile(file,'utf8',copy.realpath);
    const fm=parseSkill(text)?.frontmatter;
    if(typeof fm?.name!=='string'||!fm.name.trim()||typeof fm.description!=='string'||!fm.description.trim()){
      return {reason:'SKILL.md requires a name and description'};
    }
    const version=fm.metadata?.version??fm.metadata?.skill_version;
    const sha=withHash?normalizedBundleHash(copy.realpath,{skillText:text,normalizedSkills,skip}):null;
    return {version:version==null?null:String(version).trim(),sha,reason:null,description:fm.description};
  }catch{return {reason:'SKILL.md or bundle cannot be read safely'};}
}

// Topology wins over provenance and content. Missing means a declared reader
// has no usable target; other empty targets are simply not installed.
// Content drift at a comparable version is 'diverged' (plan 0.1.1 AC-C1/C3);
// a copy without any recorded version that differs stays 'differs'.
export function installationState({kind='missing',governed=false,declared=false,drift=null}={}){
  if(kind==='broken'||kind==='invalid')return kind;
  if(kind==='missing')return declared?'missing':'not_installed';
  if(!governed)return 'foreign';
  if(!drift)return 'in_sync';
  if(drift.kind==='version')return drift.direction==='behind'?'older_copy':'changed';
  return comparableVersion(drift.installed_version)&&comparableVersion(drift.registry_version)?'diverged':'differs';
}

export function renamedAwayCandidate(dirName,governedNames){
  const d=String(dirName||'').toLowerCase();
  if(!d||!governedNames?.length)return false;
  for(const g of governedNames){
    const gn=String(g).toLowerCase();
    if(!gn||gn===d)continue;
    if(gn.startsWith(d)&&gn.length>d.length+1)return true;
  }
  return false;
}
