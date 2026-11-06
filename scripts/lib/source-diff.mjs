import {normalizedSkill} from './workspace.mjs';

export function diffBlobSets(oldMap,newMap){
  const added=[],removed=[],changed=[];
  const managed=/(^|\/)skill\.yaml$/;
  for(const [rel,buf] of newMap){
    if(managed.test(rel))continue;
    if(!oldMap.has(rel))added.push(rel);
    else if(!oldMap.get(rel).equals(buf))changed.push(rel);
  }
  for(const rel of oldMap.keys())if(!managed.test(rel)&&!newMap.has(rel))removed.push(rel);
  added.sort();removed.sort();changed.sort();
  return {added,removed,changed};
}

export function skillMdChangeClass(oldMap,newMap){
  const old=oldMap.get('SKILL.md'),next=newMap.get('SKILL.md');
  if(!old&&!next)return 'none';
  if(!old||!next)return 'behavior';
  const a=old.toString('utf8'),b=next.toString('utf8');
  if(normalizedSkill(a)!==normalizedSkill(b))return 'behavior';
  return a!==b?'mirror-only':'none';
}

export function materialSourceDiffFromMaps(oldMap,newMap){
  const diff=diffBlobSets(oldMap,newMap);
  const mdClass=skillMdChangeClass(oldMap,newMap);
  const effectiveChanged=diff.changed.filter(f=>f!=='SKILL.md'||mdClass==='behavior');
  return {diff,mdClass,effectiveChanged,changed:!!(diff.added.length||diff.removed.length||effectiveChanged.length)};
}
