import path from 'node:path';
import {HARNESS_PATHS,isInstallTargetId} from './harness-paths.mjs';

// Group only skills with the same parent and target. The installer discovers
// siblings with --full-depth, while --skill restricts installation to the list.
// A batch holds at most 100 names, so a whole Source never builds one oversized installer call.
const BATCH_SIZE=100;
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
  return [...grouped.values()].flatMap(g=>{
    const names=[...new Set(g.skills)].sort();
    return Array.from({length:Math.ceil(names.length/BATCH_SIZE)},(_,i)=>({...g,skills:names.slice(i*BATCH_SIZE,(i+1)*BATCH_SIZE)}));
  });
}
