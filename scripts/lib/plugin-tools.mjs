import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {skillDetail} from './skill-detail.mjs';
import {assertExternalWorkspace} from './workspace-boundary.mjs';
import {resolveWorkspace} from './workspace-root.mjs';

import {projectBinding,resolveSettings,requireIntegration,reminderEnabled} from './settings.mjs';

const packageDir=fileURLToPath(new URL('../..',import.meta.url));
export const REGISTRY_REMINDER='Before non-trivial tasks, search the Pitbox registry for a matching Skill (registry_search, then skill_detail); finding one does not authorize installation, use lifecycle_request for registry installs and request_status for follow-up. The pitbox CLI works without MCP. To install from a source or pasted `npx skills add` command, ask which agents if unclear (default: current agent) and preview `pitbox add <src> --install <targets>`. Create or edit Skills in the usual location, then preview `pitbox adopt <name> --activate` for new Skills or `pitbox update <skill> --from <installed-dir>` for governed edits. Use `--json` for non-interactive calls, show the plan and confirm before `--yes --expect <plan_ref>`. If pitbox is not on PATH, tell the user and ask before falling back. For one project only, preview `pitbox project install <skill>` (or `--source <owner/repo>`) from the project folder; only Active Skills install, so a new Skill or Source first needs `pitbox add <src>` and `pitbox activate <name>` (or `activate --source`). Never copy Skill folders into a project by hand. `pitbox project status` checks it.';
export const LOCAL_REGISTRY_REMINDER=REGISTRY_REMINDER.replace('registry_search, then skill_detail','pitbox_search, then pitbox_skill_detail').replace(', use lifecycle_request for registry installs and request_status for follow-up','');
export const SEARCH_ARGS={query:{type:'string',description:'Words to search in the Pitbox registry'},k:{type:'integer',minimum:1,maximum:50,default:5,description:'Maximum matches (1–50)'}};
export const DETAIL_ARGS={name:{type:'string',description:'Exact Skill name from pitbox_search'}};

function pluginSettings(cwd){
  const binding=projectBinding({cwd});
  const {root}=resolveWorkspace(cwd);
  return {root,settings:resolveSettings(root,binding)};
}

export function sessionReminder(cwd){
  try{return reminderEnabled(pluginSettings(cwd).settings);}
  catch{return false;}
}

function pluginRoot(cwd){
  const {root,settings}=pluginSettings(cwd);
  requireIntegration(settings);
  if(!root)throw new Error('No Pitbox workspace found. Run pitbox init, or set PITBOX_ROOT.');
  assertExternalWorkspace(root,packageDir);
  return root;
}

export function pluginSearch({query,k=5},cwd,nodeExecutable=process.execPath){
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

export function pluginSkillDetail({name},cwd){
  if(typeof name!=='string'||name.length>100)throw new Error('name must be a Skill name of at most 100 characters');
  const root=pluginRoot(cwd);
  return skillDetail(root,name);
}
