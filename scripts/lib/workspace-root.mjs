// Shared workspace discovery for CLI, MCP and the local UI. Never fall back from an explicit root.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function isWorkspace(dir){
  try{return /^product: pitbox\r?$/m.test(fs.readFileSync(path.join(dir,'registry','skills.yaml'),'utf8'));}
  catch{return false;}
}
export const defaultWorkspace=()=>path.join(os.homedir(),'pitbox');
export function resolveWorkspace(cwd=process.cwd()){
  if(process.env.PITBOX_ROOT){
    const given=process.env.PITBOX_ROOT;
    return isWorkspace(given)?{root:path.resolve(given)}:{root:null,error:`PITBOX_ROOT=${given} is not a Pitbox workspace (run pitbox init ${given})`};
  }
  let cur=path.resolve(cwd);
  for(;;){
    if(isWorkspace(cur))return {root:cur};
    const up=path.dirname(cur);
    if(up===cur)break;
    cur=up;
  }
  const fallback=defaultWorkspace();
  return {root:isWorkspace(fallback)?fallback:null};
}
