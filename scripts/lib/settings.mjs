import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const integrationKeys=['enabled','session_reminder'];
export const settingsFiles={
  global:'registry/pitbox.settings.json',
  project:'.pitbox/settings.json',
  local:'.pitbox/settings.local.json'
};
export const defaultSettings=()=>({schema_version:1,preferences:{}});
// Workspaces created by 0.1.1 or later commit each Pitbox write; existing workspaces keep history off until the owner opts in.
export const newWorkspaceSettings=()=>({schema_version:1,preferences:{history:{auto_commit:true}}});
// interactive: a decision on High findings needs a terminal prompt or a local UI confirmation; agent: the 0.1.0 behaviour.
export const HIGH_FINDINGS_MODES=['interactive','agent'];

const globalDefaults={
  'ingest.prefix_with_bundle_name':false,
  'scan.strict':false,
  'requests.rate_limit_per_agent':5,
  'requests.rate_limit_global':20,
  'propose.rate_limit_per_agent':5,
  'propose.rate_limit_global':20,
  'propose.ttl_days':7,
  'history.auto_commit':false
};
const bindingHint='Set PITBOX_PROJECT to one existing, real project directory in the trusted agent registration.';
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

export function settingsError(code,message,hint,details={}){
  return Object.assign(new Error(message),{code,hint,...details});
}

export function settingsStat(file,type){
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if(stat&&(!stat[type]()||(type==='isFile'&&stat.nlink!==1)))throw new Error('Unexpected settings entry type');
  return stat;
}

function realDirectory(dir){
  for(let current=dir;;current=path.dirname(current)){
    if(!settingsStat(current,'isDirectory'))throw new Error('Missing settings directory');
    if(path.dirname(current)===current)return dir;
  }
}

export function projectBinding({projectDir,env=process.env,cwd,home=os.homedir()}={}){
  const source=projectDir!==undefined?'flag':env.PITBOX_PROJECT!==undefined?'environment':'detected';
  try{
    if(source==='flag'){
      if(process.platform==='win32'&&/^(?:[a-z]:(?![/\\])|[/\\](?![/\\]))/i.test(projectDir))throw new Error('Ambiguous binding');
      return {source,dir:realDirectory(path.resolve(cwd??process.cwd(),projectDir))};
    }
    if(source==='environment'){
      if(!path.isAbsolute(env.PITBOX_PROJECT)||(process.platform==='win32'&&path.parse(env.PITBOX_PROJECT).root.length<3))throw new Error('Invalid binding');
      return {source,dir:realDirectory(path.resolve(env.PITBOX_PROJECT))};
    }
    if(cwd){
      const boundary=path.resolve(home);
      const session=path.resolve(cwd);
      for(let dir=session;;dir=path.dirname(dir)){
        const relative=path.relative(boundary,dir);
        if(path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep))break;
        if(dir===session)realDirectory(dir);
        if(settingsStat(path.join(dir,'.pitbox'),'isDirectory'))return {source,dir};
        if(!relative)break;
      }
    }
    return {source:'unbound',message:'Project not detected',hint:bindingHint};
  }catch{
    const hint=source==='flag'?'Pass an existing, real directory with --project-dir.':bindingHint;
    throw settingsError('invalid-project-binding','Pitbox could not verify the project binding.',hint,{source});
  }
}

export function readSettingsFile(base,source){
  if(!base)return {settings:defaultSettings(),raw:null};
  const relative=settingsFiles[source];
  const file=path.join(base,relative);
  try{
    settingsStat(path.dirname(file),'isDirectory');
    const stat=settingsStat(file,'isFile');
    if(!stat)return {file,settings:defaultSettings(),raw:null};
    if(stat.size>1024*1024)throw new Error('Settings file too large');
    const raw=fs.readFileSync(file,'utf8');
    const settings=JSON.parse(raw.replace(/^\uFEFF/,''));
    const preferences=settings?.preferences;
    const legacy=source==='global'&&settings?.schema_version===undefined;
    if(!object(settings)||(!legacy&&settings.schema_version!==1)||!object(preferences)
      ||(Object.hasOwn(preferences,'integration')&&(!object(preferences.integration)
        ||integrationKeys.some(key=>Object.hasOwn(preferences.integration,key)&&typeof preferences.integration[key]!=='boolean')))){
      throw new Error('Invalid settings schema');
    }
    return {file,settings,raw};
  }catch{
    throw settingsError('invalid-manifest','Invalid JSON settings in '+relative+'.',
      'Restore '+relative+' as a regular v1 settings file with boolean integration values.',{source});
  }
}

export function resolveSettings(root,binding){
  const global=readSettingsFile(root,'global').settings;
  const warnings=[];
  const effective={};
  for(const [key,value] of Object.entries(globalDefaults)){
    const [section,name]=key.split('.');
    const configured=global.preferences[section]?.[name];
    const normalized=name==='ttl_days'&&['number','string','boolean'].includes(typeof configured)
      ?Number(configured):configured;
    const valid=typeof value==='boolean'?typeof normalized==='boolean'
      :Number.isFinite(normalized)&&(name==='ttl_days'?normalized!==0:Number.isInteger(normalized)&&normalized>0);
    effective['preferences.'+key]=valid
      ?{value:normalized,source:'global',file:settingsFiles.global}:{value,source:'default'};
  }
  const approval=global.preferences.approval?.high_findings;
  effective['preferences.approval.high_findings']=HIGH_FINDINGS_MODES.includes(approval)
    ?{value:approval,source:'global',file:settingsFiles.global}:{value:'interactive',source:'default'};
  for(const key of integrationKeys)effective['preferences.integration.'+key]={value:true,source:'default'};
  for(const source of ['global','project','local']){
    const layer=source==='global'?global:readSettingsFile(binding.dir,source).settings;
    const {preferences}=layer;
    const integration=preferences.integration;
    if(source!=='global'&&(Object.keys(layer).some(key=>!['schema_version','preferences','updated_at'].includes(key))
      ||Object.keys(preferences).some(key=>!['integration','approval'].includes(key))
      ||Object.keys(integration??{}).some(key=>!integrationKeys.includes(key))
      ||(preferences.approval!==undefined&&(!object(preferences.approval)
        ||Object.keys(preferences.approval).some(key=>key!=='high_findings'))))){
      warnings.push({type:'settings-keys-ignored',source,message:'Unsupported settings ignored in '+settingsFiles[source]+'.',
        hint:'Keep only the two integration booleans and preferences.approval.high_findings in project and local files.'});
    }
    // A project may only restrict: it can require interactive confirmation, never allow agent decisions.
    const projectApproval=source==='global'?undefined:preferences.approval?.high_findings;
    if(projectApproval==='interactive'&&effective['preferences.approval.high_findings'].value!=='interactive')
      effective['preferences.approval.high_findings']={value:'interactive',source,file:settingsFiles[source]};
    else if(projectApproval!==undefined&&projectApproval!=='interactive')warnings.push({type:'settings-keys-ignored',source,
      message:'preferences.approval.high_findings in '+settingsFiles[source]+' can only be interactive; the value was ignored.',
      hint:'Only the owner can let agents decide, in the workspace settings, in a terminal.'});
    for(const key of integrationKeys){
      const entry='preferences.integration.'+key;
      const value=integration?.[key];
      if(value!==undefined&&effective[entry].value)effective[entry]={value,source,file:settingsFiles[source]};
    }
  }
  const {dir:project,...publicBinding}=binding;
  if(!project)warnings.unshift({type:'project-not-detected',message:binding.message,hint:binding.hint});
  return {global,effective,binding:publicBinding,warnings};
}

export function requireIntegration(settings){
  const enabled=settings.effective['preferences.integration.enabled'];
  if(!enabled.value){
    const project=settings.binding.source;
    throw settingsError('PITBOX_DISABLED_IN_PROJECT','Pitbox integration is disabled by '+enabled.source+' settings.',
      'Review effective settings with pitbox settings show --effective, then ask the owner to enable integration if intended.',
      {project,source:enabled.source});
  }
}

// The approval mode for High findings. An unreadable project binding or settings file counts as interactive (fail closed).
export function highFindingsMode(root,{cwd=process.cwd(),env=process.env}={}){
  try{return resolveSettings(root,projectBinding({cwd,env})).effective['preferences.approval.high_findings'].value;}
  catch{return 'interactive';}
}

export function reminderEnabled(settings){
  return settings.effective['preferences.integration.enabled'].value
    &&settings.effective['preferences.integration.session_reminder'].value;
}
