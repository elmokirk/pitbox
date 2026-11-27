import {textSha256} from './hashing.mjs';
import {parseFrontmatterLoose, compareSemVer, normalizeVersion} from './naming.mjs';

// Versions are semantically normalized before compare (2.17 == 2.17.0); the raw
// strings are reported. Precedence: version mismatch
// wins, content drift only applies to same-version pairs (edit-without-bump).
export function detectDrift({installedVersion=null,registryVersion=null,installedSkillSha=null,registrySkillSha=null}={}){
  const iv=installedVersion==null?null:normalizeVersion(installedVersion);
  const rv=registryVersion==null?null:normalizeVersion(registryVersion);
  const contentDiff=installedSkillSha!=null&&registrySkillSha!=null&&installedSkillSha!==registrySkillSha;
  if(iv&&rv&&iv!==rv){
    return {direction:compareSemVer(iv,rv)>0?'ahead':'behind',kind:'version',installed_version:installedVersion,registry_version:registryVersion};
  }
  if(contentDiff){
    const direction=(iv&&rv&&iv!==rv)?(compareSemVer(iv,rv)>0?'ahead':'behind'):'behind';
    return {direction,kind:'content',installed_version:installedVersion,registry_version:registryVersion};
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

// Topology wins over provenance and content. Missing means a declared reader
// has no usable target; other empty targets are simply not installed.
export function installationState({kind='missing',governed=false,declared=false,drift=null}={}){
  if(kind==='broken'||kind==='invalid')return kind;
  if(kind==='missing')return declared?'missing':'not_installed';
  if(!governed)return 'foreign';
  if(!drift)return 'in_sync';
  if(drift.kind==='version')return drift.direction==='behind'?'older_copy':'changed';
  return drift.installed_version==null?'differs':'changed';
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
