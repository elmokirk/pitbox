import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {skillDetail} from './skill-detail.mjs';
import {assertExternalWorkspace} from './workspace-boundary.mjs';
import {resolveWorkspace} from './workspace-root.mjs';

const packageDir=fileURLToPath(new URL('../..',import.meta.url));
export const REGISTRY_REMINDER='Pitbox registry is available. Before non-trivial tasks, search it for a matching Skill (registry_search, then skill_detail). Skills found there may not be installed; ask the owner or file lifecycle_request instead of installing them yourself. Check filed requests with request_status.';
export const LOCAL_REGISTRY_REMINDER=REGISTRY_REMINDER.replace('registry_search, then skill_detail','pitbox_search, then pitbox_skill_detail').replace('ask the owner or file lifecycle_request','ask the owner to install them').replace(' Check filed requests with request_status.','');
export const SEARCH_ARGS={query:{type:'string',description:'Words to search in the Pitbox registry'},k:{type:'integer',minimum:1,maximum:50,default:5,description:'Maximum matches (1–50)'}};
export const DETAIL_ARGS={name:{type:'string',description:'Exact Skill name from pitbox_search'}};

function pluginRoot(cwd){
  const {root}=resolveWorkspace(cwd);
  if(!root)throw new Error('No Pitbox workspace found. Run pitbox init, or set PITBOX_ROOT.');
  assertExternalWorkspace(root,packageDir);
  return root;
}

export function pluginSearch({query,k=5},cwd=process.cwd(),nodeExecutable=process.execPath){
  if(typeof query!=='string'||query.length>4096)throw new Error('query must be a string of at most 4096 characters');
  const words=query.split(/\s+/).filter(word=>word&&!word.startsWith('-'));
  const count=Math.min(50,Math.max(1,Math.trunc(Number(k))||5));
  const root=pluginRoot(cwd);
  const result=spawnSync(nodeExecutable,[path.join(packageDir,'scripts/skillctl.mjs'),'search',...words,'--k',String(count),'--json'],{
    cwd:root,env:{...process.env,PITBOX_ROOT:root},encoding:'utf8',shell:false,timeout:60000,maxBuffer:4*1024*1024,windowsHide:true
  });
  if(result.error)throw new Error(`Pitbox search failed: ${result.error.message}`);
  let data;
  try{data=JSON.parse(result.stdout);}catch{throw new Error('Pitbox search returned no valid JSON; check PITBOX_ROOT.');}
  if(result.status!==0)throw new Error(data.errors?.map(error=>error.message).join('; ')||'Pitbox search failed');
  return data;
}

export function pluginSkillDetail({name},cwd=process.cwd()){
  if(typeof name!=='string'||name.length>100)throw new Error('name must be a Skill name of at most 100 characters');
  const root=pluginRoot(cwd);
  return skillDetail(root,name);
}
