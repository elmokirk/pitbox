import fs from 'node:fs';
import path from 'node:path';
import {root,confirm,nowIso,opsAppend,planReference,report,textPlanLines} from '../lib/cli/core.mjs';
import {acquireLock,atomicWriteFile} from '../lib/concurrency.mjs';
import {confirmationChannel,isInteractive} from '../lib/actor.mjs';
import {askOwner,ownerConfirmationRequired} from '../lib/review-gate.mjs';
import {workspaceHistoryNeedsFirstCommit} from '../lib/history.mjs';
import {HIGH_FINDINGS_MODES,integrationKeys,projectBinding,readSettingsFile,resolveSettings,settingsError,settingsFiles,settingsStat}
  from '../lib/settings.mjs';

export function loadSettings(){return readSettingsFile(root,'global').settings;}

const invalidInput=message=>settingsError('invalid-settings-input',message,'Consult the settings reference and run pitbox settings show --effective.');
const stalePlan=()=>settingsError('settings-plan-changed','Settings changed since the preview.','Preview the same settings change again and confirm the new plan.');
const writeError=()=>settingsError('settings-write-failed','Pitbox could not safely write the settings.','Check that the settings directory and files are regular entries and writable, then preview again.');

export function effectiveSettings(opts={},integrationOnly=false){
  const {effective,binding,warnings,global}=resolveSettings(root,projectBinding({cwd:process.cwd(),projectDir:opts.projectDir}));
  const lines=Object.entries(effective).filter(([key])=>!integrationOnly||key.startsWith('preferences.integration.')).map(([key,{value,source,file}])=>key+' = '+value+' ('+source+(file?', '+file:'')+')');
  lines.unshift(binding.message??'Project binding '+binding.source);
  for(const warning of warnings)lines.push(...(warning.message===binding.message?[]:[warning.message]),warning.hint);
  return {effective,binding,warnings,lines,global};
}

export function settingsShow(opts){
  if(!opts.effective){
    if(opts.projectDir!==undefined)throw invalidInput('--project-dir requires --effective.');
    const settings=loadSettings();
    report(opts,{command:'settings show',data:{settings}},JSON.stringify(settings,null,2));
    return;
  }
  try{
    const {effective,binding,warnings,lines}=effectiveSettings(opts);
    report(opts,{command:'settings show',data:{effective,binding},warnings},lines);
  }catch(error){
    const {code,message,hint,source}=error;
    report(opts,{command:'settings show',errors:[{code,message,hint,source}]},[code+' '+message,'TIP: '+hint]);
    process.exitCode=1;
  }
}

const ignoreRule='/.pitbox/settings.local.json';

function writePlan(scope,key,value,opts){
  const binding=scope==='global'?null:projectBinding({cwd:process.cwd(),projectDir:opts.projectDir});
  const base=binding?binding.dir:root;
  if(!base)throw settingsError('invalid-project-binding','Project not detected','Set --project-dir or PITBOX_PROJECT to one existing project directory.');
  const {file,raw,settings}=readSettingsFile(base,scope);
  const directory=path.dirname(file);
  const ignoreFile=path.join(base,'.gitignore');
  try{
    const identity=target=>{
      const stat=fs.lstatSync(target,{throwIfNoEntry:false,bigint:true});
      return stat?[String(stat.dev),String(stat.ino),String(stat.birthtimeNs)]:null;
    };
    const directoryIdentity=identity(directory);
    const ignoreStat=scope==='local'?settingsStat(ignoreFile,'isFile'):null;
    if(ignoreStat?.size>1024*1024)throw writeError();
    const ignore=ignoreStat?fs.readFileSync(ignoreFile,'utf8'):'';
    const addIgnore=scope==='local'&&ignore.trimEnd().split('\n').at(-1)!==ignoreRule;
    const [,section,name]=key.split('.');
    const preferences=settings.preferences;
    const changed=preferences[section]?.[name]!==value;
    const plan=[
      ...(!directoryIdentity&&scope!=='global'?[{type:'create-directory',target:'.pitbox'}]:[]),
      ...(addIgnore?[{type:'add-ignore-rule',target:'.gitignore',detail:ignoreRule}]:[]),
      ...(changed?[{type:'set',target:settingsFiles[scope],detail:key+' = '+value}]:[])
    ];
    const plan_ref=planReference('settings set',[scope,key,value,file,identity(base),directoryIdentity,identity(file),raw,scope==='local'?identity(ignoreFile):null,ignore]);
    return {file,ignoreFile,ignore,addIgnore,settings,changed,plan,plan_ref};
  }catch{throw writeError();}
}

export async function settingsSet(key,value,opts){
  const scope=opts.scope??'global';
  if(!Object.hasOwn(settingsFiles,scope))throw invalidInput('Choose scope global, project or local.');
  if(scope==='global'&&opts.projectDir!==undefined)throw invalidInput('--project-dir requires project or local scope.');
  if(!key||value===undefined)throw invalidInput('Provide a supported setting key and value.');
  const approvalKey='preferences.approval.high_findings';
  if(scope!=='global'&&!integrationKeys.some(name=>key==='preferences.integration.'+name)&&!(key===approvalKey&&value==='interactive')){
    throw invalidInput('Project and local settings support only integration booleans and preferences.approval.high_findings interactive.');
  }
  const booleanKeys=['preferences.ingest.prefix_with_bundle_name','preferences.scan.strict','preferences.history.auto_commit',
    ...integrationKeys.map(key=>'preferences.integration.'+key)];
  const numericKeys={'preferences.propose.rate_limit_per_agent':[1,100],'preferences.propose.rate_limit_global':[1,1000],'preferences.propose.ttl_days':[1,365],'preferences.requests.rate_limit_per_agent':[1,100],'preferences.requests.rate_limit_global':[1,1000]};
  const numericRange=Object.hasOwn(numericKeys,key)?numericKeys[key]:null;
  if(!booleanKeys.includes(key)&&!numericRange&&key!==approvalKey){
    throw invalidInput('The setting key is unknown or reserved.');
  }
  let parsed;
  if(key===approvalKey){
    if(!HIGH_FINDINGS_MODES.includes(value))throw invalidInput('The setting requires interactive or agent.');
    parsed=value;
  }else if(booleanKeys.includes(key)){
    if(!['true','false'].includes(value))throw invalidInput('The setting requires true or false.');
    parsed=value==='true';
  }else{
    parsed=Number(value);
    const [minimum,maximum]=numericRange;
    if(!Number.isInteger(parsed)||parsed<minimum||parsed>maximum)throw invalidInput(`The setting requires a whole number from ${minimum} to ${maximum}.`);
  }
  const command='settings set';
  const before=writePlan(scope,key,parsed,opts);
  const {plan,plan_ref}=before;
  const firstCommit=key==='preferences.history.auto_commit'&&parsed&&before.changed&&workspaceHistoryNeedsFirstCommit(root);
  const warnings=firstCommit?[{type:'history-first-commit',message:'The workspace has files that are still outside Git history. '+
    'Commit the workspace once with Git, then Pitbox records each change.'}]:[];
  const preview={command,plan,warnings,data:{plan_ref,key,value:parsed,scope,changed:plan.length>0}};
  if(opts.check){
    if(opts.yes)throw invalidInput('Choose --check or --yes.');
    report(opts,preview,textPlanLines(preview,!plan.length?['Settings are already up to date.']:[]));
    return;
  }
  // Letting agents decide on High findings is itself such a decision: only the owner, interactively, may loosen the gate.
  const loosening=key===approvalKey&&parsed==='agent'&&plan.length>0;
  const loosenMessage='Letting agents decide on High findings needs the owner\'s interactive confirmation. Nothing changed.';
  if(loosening&&!confirmationChannel()){
    if(opts.yes)await askOwner('This lets agents accept High scan findings without asking you.',{message:loosenMessage,setting:true});
    else if(!opts.json&&!isInteractive())throw ownerConfirmationRequired(undefined,undefined,{message:loosenMessage,setting:true});
  }
  if(!opts.yes){
    if(opts.json){
      report(opts,preview,textPlanLines({plan},!plan.length?['Settings are already up to date.']:loosening
        ?['Only the owner can apply this change, in a terminal.']
        :['Review this plan, then repeat with --yes --expect '+plan_ref+'.']));
      return;
    }
    report(opts,preview,textPlanLines({plan}));
    if(!plan.length)return;
    if(!isInteractive()){
      throw settingsError('settings-confirmation-required','The settings change needs confirmation.',
        'Review the plan and repeat with --yes --expect '+plan_ref+'.');
    }
    if(!await confirm(loosening?'Let agents accept High scan findings without asking you?':'Apply the reviewed settings change?'))return;
  }else if((opts.expect!==undefined||scope!=='global')&&opts.expect!==plan_ref){
    throw stalePlan();
  }
  const lock=acquireLock(path.join(root,'private','local','settings.lock'),{command});
  if(lock.locked)throw settingsError('settings-busy','Pitbox could not acquire the settings write lock.','Wait for any active settings change and retry the preview.');
  try{
    let current;
    try{current=writePlan(scope,key,parsed,opts);}catch{throw stalePlan();}
    if(current.plan_ref!==plan_ref)throw stalePlan();
    try{
      if(current.addIgnore){
        const eol=current.ignore.includes('\r\n')?'\r\n':'\n';
        const separator=current.ignore&&!current.ignore.endsWith('\n')?eol:'';
        atomicWriteFile(current.ignoreFile,current.ignore+separator+ignoreRule+eol);
      }
      if(current.changed){
        const [,section,name]=key.split('.');
        const preferences=current.settings.preferences;
        if(!preferences[section]||typeof preferences[section]!=='object'||Array.isArray(preferences[section]))preferences[section]={};
        preferences[section][name]=parsed;
        current.settings.schema_version=1;
        current.settings.updated_at=nowIso();
        atomicWriteFile(current.file,JSON.stringify(current.settings,null,2)+'\n');
      }
    }catch{throw writeError();}
  }finally{lock.release();}
  if(plan.length&&scope==='global')opsAppend({command,skill:key,harnesses:[],result:0});
  report(opts,{command,actions:plan.map(step=>({...step,result:'applied'})),warnings,data:{key,value:parsed,scope}},
    [plan.length?'PASS settings: '+key+' = '+parsed:'Settings are already up to date.',...warnings.map(warning=>warning.message)]);
}
