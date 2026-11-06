import path from 'node:path';
import {HARNESS_PATHS,isInstallTargetId} from './harness-paths.mjs';

// Group only skills with the same parent and target. The installer discovers
// siblings with --full-depth, while --skill restricts installation to the list.
export function groupSyncBatches(skills){
  const grouped=new Map();
  for(const skill of skills){
    const source=path.dirname(skill.dir);
    for(const target of skill.targets){
      const key=JSON.stringify([source,isInstallTargetId(target)?target:HARNESS_PATHS[target]?.global||target]);
      if(!grouped.has(key))grouped.set(key,{source,target,skills:[]});
      grouped.get(key).skills.push(skill.name);
    }
  }
  return [...grouped.values()].map(g=>({...g,skills:[...new Set(g.skills)].sort()}));
}
