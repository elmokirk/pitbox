#!/usr/bin/env node
import './lib/canonical-temp.mjs';
import {operationBusy,operationSummary,readOperations,readOperationState} from './lib/operations.mjs';
import module from 'node:module';
if(!process.env.NODE_DISABLE_COMPILE_CACHE)module.enableCompileCache?.();
import {assertExternalWorkspace} from './lib/workspace-boundary.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import {redact} from './lib/redact.mjs';
import {
  NO_WORKSPACE_MESSAGE,PACKAGE_DIR,actionLock,emitFailure,fail,installerOverrideWarning,opsAppend,previewOrConfirm,
  printV,printWorkspace,readPreview,records,report,root,selectedWorkspaceWarning,skill,workspaceUpgradeWarning,yes
} from './lib/cli/core.mjs';
import {legacyMetadataKeys,loadWorkspace,parseSkill,publishAudit,syncMirrors,validateWorkspace} from './lib/workspace.mjs';
import {CONNECT_CLIENTS,applyConnect,buildConnectPlan} from './lib/connect.mjs';
import {configureCliOutput,emit,envelope} from './lib/json-envelope.mjs';
import {briefEnvelope} from './lib/cli/brief.mjs';
import {recordOperationDetail} from './lib/cli/operation-detail.mjs';
import {HIDDEN_COMMANDS,printHelp,printVersion} from './lib/cli/help.mjs';
import {RETIRED_TARGET_ID,retiredTargetNotice,withoutRetiredWarning,unknownInstallTargetIds,unsupportedTarget,canonicalTargetId} from './lib/harness-paths.mjs';
import {directoryIdentity,harnessAuditDirs} from './lib/harness-paths.mjs';
import {withWorkspaceRead} from './lib/concurrency.mjs';
import {skillFile,skillFiles} from './lib/skill-files.mjs';
import {sourceOf} from './lib/source-id.mjs';
import {preserveScanReceipts} from './lib/scan-state.mjs';
import {clearDeleteIntents,leftoverWarnings} from './lib/safe-delete.mjs';
import {armHistory,autoCommitOn,commitNotice,commitWrite,detachedNotice,envNotice,finishHistorySession,historyArmed,leftOutNotice,
  notCommittedNotice,repairNotice,withoutConflictingRows} from './lib/history.mjs';

import {configureScanDisplay,resetScanDisplay,withoutExcerpts} from './lib/scan-report.mjs';

const raw=process.argv.slice(2);
const acceptingFindings=raw.includes('--accept-findings');
const redactAcceptedOutput=value=>redact(value,{hideUrls:true,untrusted:[process.env.PITBOX_ACTOR]});
const args=raw.filter(x=>x!=='--yes');
const privateValueOptions=new Set(['--from','--url','--reason','--description','--answers','--custom','--allow-findings','--labels-map-file']);
const untrustedInputs=[
  process.env.PITBOX_ACTOR,
  ...args.flatMap((arg,index)=>{
    const [flag]=arg.split('=',1);
    if(!privateValueOptions.has(flag))return [];
    const input=arg===flag?args[index+1]:arg.slice(flag.length+1);
    return input&&!input.startsWith('--')?[input]:[];
  })
];
const redactCli=(value,{hideUrls=true}={})=>redact(value,{keepLocalPaths:true,hideUrls,untrusted:untrustedInputs});
const sourceText=/(?:^|\.)(?:excerpt|skill_md_diff)(?:\[\])?$/;
const diagnosticText=/(?:^|\.)(?:errors\[\]|error)(?:\.|$)/;
const redactEnvelope=value=>redact(value,{
  untrusted:untrustedInputs,
  keepLocator:field=>!sourceText.test(field),
  hideUntrusted:field=>sourceText.test(field)||diagnosticText.test(field)
});
const publicIntakeCommand=/^(?:add|ingest-from) https:\/\/github\.com\/[a-z\d-]+\/[a-z\d_.-]+$/i;
const redactCliCommand=value=>redactCli(value,{hideUrls:!publicIntakeCommand.test(value)});
let JSON_MODE=false;
const outputOptions=['json','brief','verbose'];
const globalOptions=[...outputOptions,'yes','help'];
const booleanOptions=new Set([...globalOptions,'all','catalog','activate','clean-inbox','check','public','force','no-sync','restore-snapshot','strict','no-strict','untagged','fail-on-conflicts','no-interactive','require-plan','selection-stdin','check-updates','copy-external','no-open','diff','replace-divergent','project','plugin','effective','accept-findings','replace']);
booleanOptions.add('keep-installed');
const valueOptions=new Set(['progress','severity','sort','install','content-file','target','status','resume','max-batches','from','bump','path','category','rename','layer','k','top','min-score','harness','align','skill','out','ttl','answers','reason','group','origin','tool','handle','labels','labels-map','labels-map-file','url','ref','custom','members','description','expect','skills','sources','file','deny-terms','owner','allow-findings','repo','license','publication','port','host','adopt','project-dir','scope','source']);
const restrictedOptions={
  update:new Set(['all','from','bump','check','force','no-sync','restore-snapshot','strict','no-strict','expect','allow-findings']),
  sync:new Set(['replace-divergent','target','no-interactive','expect','require-plan','strict','no-strict']),
  'sync-all':new Set(['target','status','resume','max-batches','skills','source','expect','strict','no-strict']),
  'deactivate-selected':new Set(['harness','skills','status','resume','expect','max-batches']),
  search:new Set(['all','layer','k']),
  adopt:new Set(['all','verbose','catalog','sources','path','category','activate','expect','require-plan','strict','no-strict','accept-findings']),
  'ingest-from':new Set(['category','rename','strict','no-strict','expect','require-plan','skill','accept-findings'])
};
const routeOptions={
  edit:['file','content-file','description','require-plan','expect','allow-findings'],
  ui:['port','host','no-open'],
  version:[],init:['adopt','expect'],validate:[],status:['all'],inbox:[],doctor:['check-updates','verbose'],search:['all','layer','k'],
  'metadata-sync':['all'],'registry build':['expect'],'registry check':[],'registry report':['all'],
  sync:['replace-divergent','target','no-interactive','expect','require-plan','strict','no-strict'],'sync-all':['target','status','resume','max-batches','skills','source','expect','strict','no-strict'],
  scan:['all','strict','no-strict'],
  diff:['target','path'],
  'deactivate-selected':['harness','skills','status','resume','expect','max-batches'],
  'ops log':[],'ops show':[],'ops clear':[],'publish-audit':[],
  'lab status':[],'lab setup':['force'],'lab doctor':[],
  'ingest-from':['category','rename','strict','no-strict','expect','require-plan','skill','accept-findings'],update:['all','from','bump','check','force','no-sync','restore-snapshot','strict','no-strict','expect','allow-findings'],
  add:['install','category','rename','strict','no-strict','expect','require-plan','skill','accept-findings'],
  adopt:['all','verbose','catalog','sources','path','category','activate','expect','require-plan','strict','no-strict','accept-findings'],'provenance list':['untagged','layer','origin','handle'],
  'provenance set':['all','group','layer','origin','tool','handle','labels','labels-map','labels-map-file','url','ref','custom','publication','expect'],
  'settings show':['effective','project-dir'],'settings set':['scope','project-dir','expect','check'],
  remove:['source','expect','require-plan','keep-installed'],
  restore:['replace','expect','require-plan'],
  'harness audit':['skill','all'],'harness sync':['align','target','skill','strict','no-strict','expect'],deactivate:['harness','expect','require-plan'],activate:['expect','source','status','clean-inbox','selection-stdin','accept-findings'],
  'trigger-audit':['all','top','min-score','fail-on-conflicts','category'],'duplicate-audit':[],
  'audit report':['out'],'export product':['out','deny-terms'],
  'requests list':['ttl'],'requests show':['diff'],'requests approve':['answers','reason','expect','require-plan','strict','no-strict','allow-findings','accept-findings'],'requests deny':['answers','reason','expect','require-plan'],'requests dedupe':[],
  'pack list':[],'pack show':[],'pack create':['members','skills','description','expect'],'pack update':['members','skills','description','expect'],'pack delete':['expect'],
  'pack export':['out','owner','copy-external','allow-findings','check','expect','repo','license','deny-terms','replace'],
  'pack publish':['repo','host','public','copy-external','allow-findings','expect','license','deny-terms'],
  connect:['project','plugin'],
  'project install':['source','target','project-dir','replace','expect','require-plan','strict','no-strict'],'project status':['project-dir'],'project remove':['target','project-dir','force','expect','require-plan'],
  'skill-files':[],'skill-file':['file']
};
const scanRoutes=['scan','adopt','ingest-from','add','update','sync','sync-all','harness sync','pack export','pack publish','project install'];
for(const route of scanRoutes){routeOptions[route].push('severity','sort');restrictedOptions[route]?.add('severity');restrictedOptions[route]?.add('sort');}
for(const route of ['update','adopt','activate','sync-all','deactivate-selected']){
  routeOptions[route].push('progress');
  restrictedOptions[route]?.add('progress');
}
const documentedRoutes=new Set(Object.keys(routeOptions).map(route=>route.split(' ',1)[0]));
const optionHelp=command=>documentedRoutes.has(command)&&!HIDDEN_COMMANDS.has(command)?`pitbox ${command} --help`:'pitbox help';
function argumentError(command,message,code='invalid-arguments'){
  if(!documentedRoutes.has(command))globalThis.__jsonCommand='unknown';
  throw Object.assign(new Error(message),{code,hint:'Run '+optionHelp(command)+' for supported options and usage.'});
}
function validateRouteOptions(command,sub,options,tokens){
  const candidate=`${command} ${sub||''}`.trim();
  const route=Object.hasOwn(routeOptions,candidate)?candidate:command;
  const allowed=routeOptions[route];
  if(options.progress!==undefined&&options.progress!=='jsonl')argumentError(command,'Use --progress jsonl.');
  if(scanRoutes.includes(route)){
    configureScanDisplay({...options,severity:options.severity??(options.fullOutput?'low':undefined),
      sort:options.json&&['adopt','add','ingest-from'].includes(route)?'severity':options.sort});
  }
  if(allowed){
    for(const token of tokens){
      if(!token.startsWith('--'))continue;
      const name=token.slice(2).split('=',1)[0];
      if(!allowed.includes(name)&&!globalOptions.includes(name))argumentError(command,`--${name} is not supported by ${route}. Run ${optionHelp(command)}.`);
    }
  }
  if(options.acceptFindings&&(options.catalog||options.yes&&!options.expect)){
    throw Object.assign(new Error('Findings acceptance requires a reviewed preview.'),{
      code:'invalid-arguments',hint:'The owner previews with --accept-findings in a terminal and confirms there. Leave out --catalog.'
    });
  }
  if(command==='adopt'&&options.path&&sub)argumentError(command,'Choose an installed name or --path, not both.');
  if(command==='adopt'&&options.verbose&&(options.path||options.all||sub))argumentError(command,'Use adopt --verbose only to list installed Skills.');
  if(command==='adopt'&&options.activate){
    if(options.all||(!sub&&!options.path))argumentError(command,'--activate requires an installed name or --path.');
    if(options.acceptFindings)argumentError(command,'Adopt to the Inbox first, then accept findings with pitbox activate <name> --accept-findings.');
    if(options.yes&&!options.expect)argumentError(command,'Preview adoption with --activate first, then apply with --yes --expect <plan_ref>.');
  }
  if(command==='adopt'&&options.all&&(sub||options.path||options.category))argumentError(command,'Choose --all, an installed name, or --path, not a combination.');
  if(command==='adopt'&&(options.catalog||options.sources!==undefined)&&!options.all)argumentError(command,'--catalog and --sources require adopt --all.');
  if(command==='adopt'&&options.catalog&&(options.sources!==undefined||options.yes||options.expect||options.strict||options.noStrict||options.requirePlan))argumentError(command,'--catalog is discovery only; request a separate --sources preview before applying.');
  if(command==='update'&&options.all&&sub)argumentError(command,'Choose an update name or --all, not both.');
  if(command==='sync-all'&&options.source!==undefined&&(options.skills!==undefined||options.resume))argumentError(command,'Choose --source or --skills, and start a new plan instead of --resume.');
  if(command==='sync-all'&&options.status&&(options.target||options.resume||options.maxBatches||options.skills||options.source||options.expect))argumentError(command,'--status cannot be combined with target, resume or batch-limit options.');
  if(command==='update'&&options.all&&(options.from||options.bump||options.restoreSnapshot))argumentError(command,'update --all does not support a per-skill source, bump, or snapshot restore.');
}
function parseArgs(argv,command){
  const rest=[]; const opts={};
  for(let i=0;i<argv.length;i++){
    const token=argv[i]==='-s'&&['add','ingest-from'].includes(command)?'--skill':argv[i];
    if(/^-[hH]=/.test(token))argumentError(command,'The help switch takes no value.');
    if(token==='-h'||token==='-H'){opts.help=true;continue;}
    if(!token.startsWith('--')){rest.push(token);continue;}
    const separator=token.indexOf('=');
    const key=separator===-1?token:token.slice(0,separator);
    const inline=separator===-1?undefined:token.slice(separator+1);
    const name=key.slice(2);
    if(['add','ingest-from'].includes(command)&&name==='skill'&&Object.hasOwn(opts,'skill'))throw Object.assign(new Error('add and ingest-from take one --skill per call.'),
      {code:'invalid-arguments',hint:'Use one --skill per call; to bring a whole Source use --install, then turn off what you do not need.'});
    if(command==='adopt'&&['sources','catalog'].includes(name)&&Object.hasOwn(opts,name))argumentError(command,`Duplicate --${name} option; submit one explicit selection.`);
    if(command==='activate'&&(!['source','expect','status','clean-inbox','selection-stdin','progress','accept-findings',...globalOptions].includes(name)||['source','status','clean-inbox','selection-stdin'].includes(name)&&Object.hasOwn(opts,name))){
      argumentError(command,['source','status','clean-inbox','selection-stdin'].includes(name)?`Duplicate --${name} option for activate.`
        :/^[a-z][a-z-]{0,40}$/.test(name)?`--${name} is not supported by activate. Run ${optionHelp(command)}.`
        :'Activation received an unsupported option.');
    }
    if(!booleanOptions.has(name)&&!valueOptions.has(name))argumentError(command,/^[a-z-]{1,32}$/.test(name)?`Unknown option --${name}.`:'Unknown option.','failed');
    // Adopt has no install option. Give users migrating from a retired target
    // the same diagnostic as add before rejecting the option.
    if(command==='adopt'&&name==='install'){
      const unknown=unknownInstallTargetIds(String(inline??argv[i+1]??'').split(',').map(id=>id.trim()));
      if(unknown.includes(RETIRED_TARGET_ID))throw unsupportedTarget(unknown);
    }
    if(restrictedOptions[command]&&!restrictedOptions[command].has(name)&&!globalOptions.includes(name))argumentError(command,`--${name} is not supported by ${command}. Run ${optionHelp(command)}.`);
    if(booleanOptions.has(name)&&inline!==undefined)argumentError(command,`--${name} is a switch; omit the value.`);
    const value=booleanOptions.has(name)?true:inline!==undefined?inline:argv[++i];
    const emptyDescription=command==='pack'&&name==='description'&&value==='';
    const missingValue=value===''&&!emptyDescription||value===undefined||typeof value==='string'&&value.startsWith('--');
    if(command==='activate'&&missingValue)argumentError(command,'An activation option requires a value.');
    if(missingValue)argumentError(command,`--${name} requires a value.`);
    // Target lists accept agent-name aliases (grok-build) for their stable IDs.
    const parsed=['target','install','harness'].includes(name)&&typeof value==='string'?value.split(',').map(id=>canonicalTargetId(id.trim())).join(','):value;
    opts[name]=parsed;
    opts[name.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=parsed;
  }
  return {rest,opts};
}
async function commandRouter(cmd,sub,argsRest,opts){
  if(cmd==='edit'){if(argsRest.length)fail('Usage: pitbox edit <name>');await (await import('./commands/edit.mjs')).editCommand(sub,opts);return;}
  if(cmd==='scan'){if(argsRest.length)fail('Usage: pitbox scan <skill|--all>');(await import('./commands/scan.mjs')).scanCommand(sub,opts);return;}
  if(cmd==='diff'){if(argsRest.length)fail('Usage: pitbox diff <name> --target <target>|--path <folder>');(await import('./commands/diff.mjs')).diffCommand(sub,opts);return;}
  if(cmd==='skill-files'||cmd==='skill-file'){
    globalThis.__jsonCommand=cmd;
    if(argsRest.length||opts.yes)fail(`Usage: pitbox ${cmd} <name>${cmd==='skill-file'?' --file <relative-path>':''} [--json]`);
    const result=withWorkspaceRead(root,()=>cmd==='skill-files'?skillFiles(root,sub):{data:skillFile(root,sub,opts.file),warnings:[]},sub);
    Object.assign(result.data,readOperationState(root));
    report(opts,{command:cmd,...result},JSON.stringify(result,null,2));
    return;
  }
  if(cmd==='version'){printVersion(opts);return;}
  if(cmd==='init'){await (await import('./commands/init.mjs')).initCommand(sub,argsRest,opts);return;}
  if(cmd==='validate'){
    const v=validateWorkspace(root,records());
    if(!opts.json){
      printV(v);
      if(v.errors.length)process.exit(1);
      return;
    }
    emit(envelope({
      command:'validate',
      errors:v.errors.map(e=>({code:'validation-failed',message:String(e)})),
      warnings:v.warnings.map(w=>({type:'validation-warning',message:String(w)})),
      data:{skill_count:v.records.filter(r=>r.manifest?.name).length,discovered_dirs:v.records.length,errors:v.errors,warnings:v.warnings},
      ok:v.errors.length===0
    }));
    if(v.errors.length)process.exitCode=1;
    return;
  }
  if(cmd==='status'){
    const {warnings=[],...operations}=readOperations(root);
    const current=operations.current_operation,last=operations.last_operation;
    if(!opts.json){
      if(current)console.log('Running: '+operationSummary(current));
      else if(last&&['interrupted','partial','failed'].includes(last.status)){
        const names=last.done_items.slice(0,5);
        const more=last.done_items.length-names.length;
        const done=names.length?' Done: '+names.join(', ')+(more?' +'+more+' more':'')+'.':'';
        const next=last.recovery_command?' Next: '+last.recovery_command:' Next: preview your selection again.';
        console.log('Last run '+last.status+': '+last.label+' stopped at '+last.done+'/'+last.total+'.'+done+next);
      }
      for(const warning of warnings)console.warn(warning.message);
    }
    const rs=records();
    const v=validateWorkspace(root,rs);
    const retirement=retiredTargetNotice(v);
    // What an interrupted run left behind, with the way back (also named by doctor).
    const leftovers=leftoverWarnings(root);
    if(!opts.json)for(const left of leftovers)console.log(`WARN ${left.message}\nTIP: ${left.hint}`);
    const inventory=rs.filter(r=>r.manifest?.name).map(r=>({name:r.manifest.name,version:String(r.manifest.version),lifecycle:r.manifest.lifecycle,enabled:r.manifest.enabled!==false,source_id:sourceOf(r).source_id}));
    const skills=readPreview(inventory,opts.all);
    const remaining=inventory.length-skills.length;
    const messages=readPreview(v.errors,opts.all);
    const omittedErrors=v.errors.length-messages.length;
    const omitted={...(remaining?{skills:remaining}:{}),...(omittedErrors?{errors:omittedErrors}:{})};
    if(v.errors.length)process.exitCode=1;
    if(opts.json){
      const errors=messages.map(message=>({code:'validation-failed',message:String(message)}));
      emit(envelope({command:'status',errors,warnings:[...warnings,...leftovers,...(retirement?[retirement]:[])],data:{skills,...(Object.keys(omitted).length?{omitted}:{}),...operations,...(current?{operation_running:true}:{})}}));
      return;
    }
    console.log(`${'Skill'.padEnd(28)} ${'Version'.padEnd(10)} Lifecycle`);
    for(const entry of skills){
      const state=entry.lifecycle==='active'&&!entry.enabled?'Off':entry.lifecycle;
      console.log(`${entry.name.padEnd(28)} ${entry.version.padEnd(10)} ${state}`);
    }
    if(retirement)console.log(`WARN ${retirement.message}
TIP: ${retirement.hint}`);
    if(v.errors.length){
      if(opts.all)printV({...v,warnings:withoutRetiredWarning(v.warnings)});
      else {
        for(const message of messages)console.error('ERROR',message);
      }
      const affected=rs.filter(record=>v.errors.some(error=>{
        const message=String(error),cyclePrefix='required dependency cycle: ';
        return message.startsWith(`${record.relDir}:`)||message.startsWith(`${record.relDir}/SKILL.md:`)||record.loadError?.message===error||
          message.startsWith(cyclePrefix)&&message.slice(cyclePrefix.length).split(' -> ').includes(record.manifest?.name);
      })).length;
      console.log(`${affected} Skill${affected===1?' has':'s have'} errors; run pitbox validate`);
    }
    if(omittedErrors)console.error(`Validation errors: Showing ${messages.length} of ${v.errors.length}. Use --all for every entry.`);
    if(remaining)console.log(`Showing ${skills.length} of ${inventory.length}. Use --all for every entry.`);
    return;
  }
  if(['sync','sync-all','harness','pack'].includes(cmd)&&installerOverrideWarning)console.error(`WARN ${installerOverrideWarning}`);
  if(cmd==='doctor'){(await import('./commands/doctor.mjs')).doctorCommand(opts);return;}
  if(cmd==='metadata-sync'){
    const chosen=opts.all?records().filter(record=>record.manifest?.name):[skill(sub,records())];
    const valid=[],plan=[],errors=[],warnings=[];
    for(const record of chosen){
      try{
        if(record.loadError)throw Object.assign(new Error(record.loadError.message),{code:record.loadError.code});
        const {frontmatter}=parseSkill(record.skillText,{file:`${record.relDir}/SKILL.md`});
        const legacyKeys=legacyMetadataKeys(frontmatter.metadata,record.manifest);
        plan.push({type:'mirror',target:record.manifest.name,...(legacyKeys.length?{
          legacy_keys:legacyKeys,detail:`migrate ${legacyKeys.map(key=>`${key} → pitbox_${key}`).join(', ')}`
        }:{})});
        valid.push(record);
      }catch(error){errors.push({code:error.code||'invalid-frontmatter',message:error.message});}
    }
    const {projectionPlan,refreshProjections}=await import('./commands/registry.mjs');
    const preview={command:'metadata-sync',errors,plan:[...plan,...projectionPlan]};
    if(errors.length)process.exitCode=1;
    if(await previewOrConfirm(opts,preview,`Mirror metadata for ${chosen.length} Skill(s)?`)!=='apply')return;
    const lock=actionLock();
    try{
      preserveScanReceipts(valid,()=>{for(const record of valid)syncMirrors(record,{migrate:true});});
      if(!errors.length)refreshProjections(warnings);
    }finally{lock.release();}
    report(opts,
      {command:'metadata-sync',errors,warnings,actions:valid.map(record=>({type:'mirror',target:record.manifest.name,result:'updated'}))},
      [...errors.map(error=>`ERROR ${error.message}`),errors.length?`FAIL metadata synced for ${valid.length} Skill(s); ${errors.length} skipped`:'PASS metadata synced']
    );
    return;
  }
  if(cmd==='registry'){await (await import('./commands/registry.mjs')).registryCommand(sub,argsRest,opts);return;}
  if(cmd==='sync'){await (await import('./commands/sync.mjs')).syncCommand(sub||argsRest[0],opts);return;}
  if(cmd==='sync-all'){await (await import('./commands/sync.mjs')).syncAllCommand(opts);return;}
  if(cmd==='deactivate-selected'){await (await import('./commands/lifecycle.mjs')).deactivateSelectedCommand(opts);return;}
  if(cmd==='ops'){await (await import('./commands/ops.mjs')).opsCommand(sub,argsRest,opts);return;}
  if(cmd==='publish-audit'){
    const validation=validateWorkspace(root,records()),record=skill(sub,records()),audit=publishAudit(root,record,validation);
    if(opts.json)emit(envelope({command:'publish-audit',errors:audit.errors.map(message=>({code:'publish-blocked',message})),warnings:audit.warnings.map(message=>({type:'audit-warning',message})),data:{skill:record.manifest.name}}));
    else{for(const warning of audit.warnings)console.log('WARN ',warning);for(const error of audit.errors)console.error('BLOCK',error);console.log(`${audit.errors.length?'FAIL':'PASS'} publish audit`);}
    if(audit.errors.length)process.exitCode=1;
    return;
  }
  if(cmd==='lab'){await (await import('./commands/lab.mjs')).labCommand(sub,argsRest,opts);return;}
  if(cmd==='ingest-from'||cmd==='add'){if(argsRest.length)fail(`Usage: pitbox ${cmd} <source>; supply one source argument`);await (await import('./commands/ingest.mjs')).ingestFromCommand(sub,opts,{command:cmd});return;}
  if(cmd==='update'&&opts.all){await (await import('./commands/update.mjs')).updateAllCommand(opts);return;}
  if(cmd==='update'){await (await import('./commands/update.mjs')).updateCommand(argsRest[0]||sub,opts);return;}
  if(cmd==='adopt'&&opts.all){if(sub||argsRest.length)fail('adopt --all does not accept extra positional arguments.');await (await import('./commands/adopt.mjs')).adoptAllCommand(opts);return;}
  if(cmd==='adopt'&&opts.path){await (await import('./commands/adopt.mjs')).adoptPathCommand(opts);return;}
  if(cmd==='adopt'){await (await import('./commands/adopt.mjs')).adoptCommand(argsRest[0]||sub,opts);return;}
  if(cmd==='search'){(await import('./commands/audits.mjs')).searchCommand([sub,...argsRest].filter(x=>x&&x!=='--all'&&!String(x).startsWith('--')),opts);return;}
  if(cmd==='provenance'&&sub==='list'){(await import('./commands/lifecycle.mjs')).provenanceList(opts);return;}
  if(cmd==='provenance'&&sub==='set'){await (await import('./commands/lifecycle.mjs')).provenanceSet(argsRest,opts);return;}
  if(cmd==='settings'&&sub==='show'){(await import('./commands/settings.mjs')).settingsShow(opts);return;}
  if(cmd==='settings'&&sub==='set'){await (await import('./commands/settings.mjs')).settingsSet(argsRest[0],argsRest[1],opts);return;}
  if(cmd==='harness'&&sub==='audit'){(await import('./commands/harness.mjs')).harnessAuditCommand(opts);return;}
  if(cmd==='harness'&&sub==='sync'){await (await import('./commands/harness.mjs')).harnessSyncCommand(opts);return;}
  if(cmd==='project'){await (await import('./commands/project.mjs')).projectCommand(sub,argsRest.filter(arg=>arg!==undefined&&!String(arg).startsWith('--')),opts);return;}
  if(cmd==='remove'){await (await import('./commands/remove.mjs')).removeCommand([sub,...argsRest].filter(arg=>arg!==undefined&&!String(arg).startsWith('--')),opts);return;}
  if(cmd==='restore'){
    if(argsRest.length)fail('Usage: pitbox restore <backup> [--replace] [--yes --expect <plan_ref>]');
    await (await import('./commands/restore.mjs')).restoreCommand(sub,opts);return;
  }
  if(cmd==='deactivate'){await (await import('./commands/lifecycle.mjs')).deactivateCommand(sub,argsRest,opts);return;}
  if(cmd==='activate'){
    const {activateBatchCommand,activationStatus}=await import('./commands/lifecycle.mjs');
    if(opts.status!==undefined){
      if(sub!==undefined||opts.source!==undefined||opts.cleanInbox||opts['selection-stdin']||opts.yes||opts.expect)argumentError(cmd,'Use --status with a receipt ID and no activation selection.');
      activationStatus(opts);
    }else{
      let names=[sub,...argsRest].filter(name=>name!==undefined);
      if(opts['selection-stdin']){
        if(process.env.PITBOX_UI_BRIDGE!=='1')argumentError(cmd,'--selection-stdin is reserved for the UI bridge.');
        if(names.length||opts.cleanInbox||opts.source!==undefined)argumentError(cmd,'Use one activation selection.');
        const chunks=[];
        let size=0;
        for await(const chunk of process.stdin){
          size+=chunk.length;
          if(size>2*1024*1024)argumentError(cmd,'Activation selection exceeds the 2 MiB size limit.');
          chunks.push(chunk);
        }
        try{names=JSON.parse(Buffer.concat(chunks).toString('utf8'));}
        catch{argumentError(cmd,'Send a JSON array of Skill names.');}
        if(!Array.isArray(names)||!names.length||!names.every(name=>typeof name==='string'))argumentError(cmd,'Send a nonempty JSON array of Skill names.');
      }
      await activateBatchCommand(names,opts);
    }
    return;
  }
  if(cmd==='trigger-audit'){(await import('./commands/audits.mjs')).triggerAuditCommand(sub,opts);return;}
  if(cmd==='duplicate-audit'){(await import('./commands/audits.mjs')).duplicateAuditCommand(sub,argsRest,opts);return;}
  if(cmd==='inbox'){
    if(sub!==undefined||opts.yes)argumentError(cmd,'Usage: pitbox inbox [--brief|--json]');
    (await import('./commands/inbox.mjs')).inboxCommand(opts);
    return;
  }
  if(cmd==='requests'){await (await import('./commands/requests.mjs')).requestsCommand(sub,argsRest,opts);return;}
  if(cmd==='pack'&&sub==='publish'){await (await import('./commands/pack-publish.mjs')).packPublishCommand(argsRest[0],argsRest.slice(1),opts);return;}
  if(cmd==='pack'&&sub==='export'){await (await import('./commands/pack-export.mjs')).packExportCommand(argsRest[0],argsRest.slice(1),opts);return;}
  if(cmd==='pack'){await (await import('./commands/sync.mjs')).packCommand(sub,argsRest,opts);return;}
  if(cmd==='audit'&&sub==='report'){(await import('./commands/audits.mjs')).auditReportCommand(opts);return;}
  if(cmd==='export'){await (await import('./commands/export.mjs')).exportProductCommand(sub,opts);return;}
  if(cmd==='connect'){
    const client=argsRest[0]||sub;
    if(!client||!CONNECT_CLIENTS.includes(client))fail(`Usage: pitbox connect <client>. Clients: ${CONNECT_CLIENTS.join(', ')}.`);
    const plan=buildConnectPlan(root,client,{project:opts.project,plugin:opts.plugin});
    if(!opts.yes){
      const item=plan.mode==='claude-cli'
        ?{type:'shell',target:plan.configFile,detail:plan.detail}
        :{type:'write',target:plan.configFile,detail:plan.detail};
      if(plan.conflict)item.conflict=plan.conflict;
      const planItems=[item];
      if(plan.mode!=='claude-cli'&&plan.kind!=='plugin'&&!plan.already)planItems.push({type:'backup',target:`${plan.configFile}.bak-<timestamp>`,detail:'created before the entry is written'});
      const warnings=plan.conflict?[{type:'connect-conflict',message:plan.conflict}]:[];
      const lines=[`PLAN ${item.type}: ${item.target}`,item.detail,...(plan.conflict?[`WARN ${plan.conflict}`]:[]),'Nothing is written without --yes.'];
      report(opts,{command:'connect',plan:planItems,warnings,data:{client,configFile:plan.configFile,mode:plan.mode}},lines);
      return;
    }
    if(plan.conflict)fail(plan.conflict);
    const result=applyConnect(root,client,{project:opts.project,plugin:opts.plugin});
    if(result.status==='manual'){
      report(opts,{command:'connect',data:result},['Claude CLI is not on PATH. Run this command after installing Claude Code:',result.command]);
      return;
    }
    const actionType=plan.mode==='claude-cli'?'shell':'write';
    if(result.status==='already'){
      report(opts,
        {command:'connect',actions:[{type:actionType,target:result.configFile,result:'already configured'}],data:{client,configFile:result.configFile,mode:result.mode}},
        `PASS ${client} already configured (${result.configFile}). No changes made.`
      );
      return;
    }
    opsAppend({command:'connect',skill:`--${client}`,harnesses:[client],result:0});
    const data={client,configFile:result.configFile,mode:result.mode,backup:result.backup};
    report(opts,
      {command:'connect',actions:[{type:actionType,target:result.configFile,result:'configured'}],data},
      [`PASS ${client} configured (${result.configFile}).`,...(result.backup?[`Backup: ${result.backup}`]:[])]
    );
    return;
  }
  fail('Unknown command. Run pitbox help.');
}
// Workspace history (plan 0.1.1 A2): one outer command that writes or deletes Skill bytes in the workspace makes
// a local commit of the versionable paths it changed when those paths were clean. The snapshots around each write
// include changes Git can hide on marked index entries.
const HISTORY_COMMANDS=new Set(['add','ingest-from','adopt','activate','deactivate','update','edit','remove','provenance set',
  'requests approve','restore']);
const WORKSPACE_WRITE_ROUTES=new Set([...HISTORY_COMMANDS,'scan','sync','sync-all','deactivate-selected','metadata-sync',
  'registry build','settings set','harness sync','project install','project remove','requests deny','requests dedupe',
  'pack create','pack update','pack delete','pack export','pack publish','ops clear','audit report',
  'export product','connect','lab setup']);
function workspaceWriteRoute(cmd,sub,opts){
  if(opts.status&&['activate','sync-all','deactivate-selected'].includes(cmd))return false;
  if(cmd==='adopt'&&!sub&&!opts.path&&(!opts.all||opts.catalog))return false;
  return WORKSPACE_WRITE_ROUTES.has(cmd)||WORKSPACE_WRITE_ROUTES.has(`${cmd} ${sub}`);
}
let historyLine=null;
const historyNotes=[];
// The session is armed for every listed command, with or without --yes; the snapshot starts when this process takes
// the workspace write lock, so a run that never held it (busy, refused, preview) commits nothing.
function beginHistory(cmd,sub){
  const label=['provenance','requests'].includes(cmd)?`${cmd} ${sub}`:cmd;
  if(!root||!HISTORY_COMMANDS.has(label))return;
  // The repository check runs when the run takes the write lock (historyLockTaken).
  if(autoCommitOn(root))armHistory(root,label);
}
function skillVersion(dir){
  const read=()=>{try{return fs.readFileSync(path.join(root,...dir.split('/'),'skill.yaml'),'utf8');}catch{return null;}};
  const text=read()??spawnSyncText(['show',`HEAD:${dir}/skill.yaml`]);
  return text?.match(/^version:\s*["']?([^"'\s]+)/m)?.[1]||'unknown';
}
function spawnSyncText(args){
  const r=spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,timeout:10000});
  return r.status===0?r.stdout:null;
}
// The commit message of a run: `pitbox <command> <skill> <version>`, or `pitbox <command> N skills` for a batch.
function historyMessage({label,paths,own,scopes}){
  const dirs=new Map();
  // A run without a commit names every Skill folder it touched (a batch is a batch).
  for(const file of paths.length?paths:[...own,...scopes().list]){
    const match=(file+'/').match(/^(skills\/[^/]+\/[^/]+\/([^/]+))\//);
    if(match&&!dirs.has(match[2]))dirs.set(match[2],match[1]);
  }
  const [[name,dir]=[]]=dirs;
  return `pitbox ${label} ${dirs.size===1?`${name} ${skillVersion(dir)}`:`${dirs.size} skills`}`;
}
// Runs inside the result receipt, before the envelope is printed, so the commit result reaches JSON and text.
function historyReceipt(value){
  // The output now names every restore step of this run: its delete intents are no longer needed.
  clearDeleteIntents();
  if(!historyArmed()||!value||typeof value!=='object')return;
  // The history step never fails the command: an error in it is a warning, the applied change stays.
  try{recordHistory(value);}catch(error){
    const notice=commitNotice({status:'failed',warning:`Pitbox could not commit its change: ${error.message}`});
    if(Array.isArray(value.warnings))value.warnings.push(notice);
    historyNotes.push(`WARN ${notice.message}`);
  }
}
function recordHistory(value){
  let scope=finishHistorySession();
  if(!scope)return;
  const warn=notice=>{
    if(!notice)return;
    if(Array.isArray(value.warnings))value.warnings.push(notice);
    const commands=(notice.commands||[]).map(command=>`  ${command}`);
    historyNotes.push(`WARN ${notice.message}`,...commands,...(notice.hint?[`TIP: ${notice.hint}`]:[]));
  };
  warn(repairNotice(scope));
  warn(envNotice(scope));
  // The run touched files that were not clean before it: applied, nothing committed.
  const held=notCommittedNotice(scope,historyMessage(scope));
  if(held){
    warn(held);
    if(scope.staged.length)warn(leftOutNotice({...scope,left_out:scope.staged}));
    if(held.commits.length&&scope.generated.length){
      const {foreign,foreignFiles}=scope.scopes();
      if(foreign.length){
        const note=leftOutNotice({...scope,left_out:scope.generated,withheld:scope.generated,foreign,foreignFiles});
        warn({...note,commands:[]});
      }
    }
    return;
  }
  if(!scope.paths.length)return warn(leftOutNotice(scope));
  const commit=part=>({...commitWrite(root,part.paths,historyMessage(scope),{fromStatus:true,forceAdd:part.force}),
    paths:part.paths.length+part.force.length});
  let result=commit(scope);
  // G4: a generated file whose rows need bytes of Skills outside this run that are not in history stays out; the run's
  // own paths are committed and those Skills are named.
  const narrowed=withoutConflictingRows(scope,result);
  if(narrowed?.paths.length){
    scope=narrowed;
    result=commit(scope);
  }
  const failed=Array.isArray(value.errors)&&value.errors.length>0;
  const tail=failed?' Some items failed; the commit holds only the paths this run changed.':'';
  const notice=commitNotice(result);
  warn(notice);
  warn(detachedNotice(result));
  // Name changed paths this run did not write and generated files it kept out, with inspection steps.
  warn(leftOutNotice(scope));
  if(result.status==='committed'&&Array.isArray(value.suggestions)){
    value.suggestions.push({type:'history-commit',target:result.commit,payload:{message:result.message,paths:result.paths,partial:failed}});
  }
  historyLine=result.status==='committed'?`Committed ${result.paths} path(s) as ${result.commit.slice(0,12)} (${result.message}).${tail}`
    :null;
}

async function main(){
  resetScanDisplay();
  const [cmd,...tokens]=args.length&&args.every(token=>/^--(?:json|brief|verbose)(?:=|$)/.test(token))?[undefined,...args]:args;
  const hasOutput=flag=>raw.some(token=>token===`--${flag}`||token.startsWith(`--${flag}=`));
  const legacyVerbose=['doctor','adopt'].includes(cmd)&&hasOutput('verbose')&&process.env.PITBOX_OUTPUT===undefined;
  const level=hasOutput('json')?'json':hasOutput('verbose')&&!legacyVerbose?'verbose':hasOutput('brief')?'brief':process.env.PITBOX_OUTPUT||'normal';
  JSON_MODE=['json','brief','verbose'].includes(level);
  globalThis.__jsonCommand=cmd==='lab'&&tokens[0]&&!tokens[0].startsWith('--')?'lab '+tokens[0]:cmd||'status';
  const redactOutput=acceptingFindings?redactAcceptedOutput:redactEnvelope;
  // The UI bridge renders excerpts for people; every other JSON reader gets locations only.
  const keepOtherExcerpts=process.env.PITBOX_UI_BRIDGE==='1'&&process.env.PITBOX_ACTOR==='pitbox-ui';
  let all=false;
  let workspaceWarning=null;
  const format=value=>{
    const output=redactOutput(withoutExcerpts(value,{keepOtherExcerpts}));
    if(acceptingFindings&&workspaceWarning){
      const selected=output.warnings?.find(warning=>warning.type===workspaceWarning.type);
      if(selected)selected.message=redact(workspaceWarning.message,{keepLocalPaths:true,hideUrls:true});
    }
    return output;
  };
  configureCliOutput(format,(raw,display,{op,saved}={})=>{
    if(level!=='brief')return {value:display()};
    let full=format(raw);
    if(!full.ok){
      process.exitCode||=1;
      if(!saved&&!full.errors[0]?.hint){
        const [error={}]=full.errors;
        full={...full,errors:[{...error,hint:'Check workspace access, then try again or repeat with --verbose.'}]};
      }
    }
    return {value:briefEnvelope(full,{all,op}),compact:true};
  },(raw,format)=>{
    if(cmd==='inbox')return;
    const workspaceWarnings=[workspaceWarning,workspaceUpgradeWarning()]
      .filter(warning=>warning&&!raw.warnings.some(item=>item.type===warning.type));
    raw.warnings.unshift(...workspaceWarnings);
    historyReceipt(raw);
    return recordOperationDetail(raw,format,{logFailures:level==='brief'||level==='verbose'});
  });
  const invalidGlobalSwitch=raw.find(token=>/^--(?:json|brief|verbose|yes|help)=/.test(token)||token===cmd&&/^(?:--version|-[hHv])=/.test(token));
  if(invalidGlobalSwitch)argumentError(cmd,`${invalidGlobalSwitch.split('=',1)[0]} is a switch; omit the value.`);
  if(!['json','brief','normal','verbose'].includes(level))argumentError(cmd,'PITBOX_OUTPUT must be brief, normal or verbose.');
  if(cmd==='lab'&&!tokens.includes('--help'))(await import('./commands/lab.mjs')).requireSkillLabEngine();
  if(cmd==='lab'&&(await import('./commands/lab.mjs')).SKILL_LAB_BRANCHES.has(tokens[0])&&!tokens.includes('--help')){
    // Forward the raw tokens: engine branches such as improve/reflect take their own --yes.
    const engineArgv=raw.filter((token,index)=>index!==raw.indexOf('lab'));
    process.exitCode=(await import('./commands/lab.mjs')).spawnSkillLab(engineArgv,{stdio:'inherit'}).status??1;
    return;
  }
  const {rest:positionals,opts}=parseArgs(tokens,cmd);
  const [sub,...commandArgs]=positionals;
  all=Boolean(opts.all);
  opts.json=JSON_MODE;
  opts.fullOutput=level==='verbose'||level==='json'&&opts.verbose;
  if(level==='verbose'&&(cmd==='doctor'||cmd==='adopt'&&!sub&&!opts.path&&!opts.all))opts.verbose=true;
  opts.yes=yes;
  if(opts.progress==='jsonl'){
    // Reserve stderr for JSONL: machine mode keeps warnings as JSON lines, human mode moves them to stdout.
    console.error=console.warn=opts.json?(...args)=>process.stderr.write(JSON.stringify({type:'warning',message:args.join(' ')})+'\n'):console.log.bind(console);
  }
  validateRouteOptions(cmd,sub,opts,tokens);
  if(opts.progress&&(
    cmd==='activate'?(opts.status||(!opts.cleanInbox&&!opts['selection-stdin']&&opts.source===undefined&&positionals.length<2)):
    cmd==='update'?(!opts.all||opts.check||!opts.yes):
    cmd==='adopt'?(!opts.all||opts.catalog):
    opts.status
  ))argumentError(cmd,'Use --progress jsonl with a batch apply.');
  if(opts.json)globalThis.__jsonCommand=!cmd?'status':opts.acceptFindings||['skill-files','skill-file','search','activate'].includes(cmd)?cmd:[cmd,['add','ingest-from'].includes(cmd)?(await import('./lib/input-normalizer.mjs')).intakeSourceForOutput(sub):sub].filter(Boolean).join(' ');
  const productExport=cmd==='export'&&sub==='product';
  const workspaceCandidate=root||process.env.PITBOX_ROOT||process.cwd();
  if(!productExport&&(!cmd||!['help','-h','-H','--help','--version','-v','version','init','doctor','lab'].includes(cmd))&&!opts.help&&fs.existsSync(workspaceCandidate))assertExternalWorkspace(workspaceCandidate,PACKAGE_DIR);
  if(!cmd){
    if(!root){const init=`pitbox init "${path.join(os.homedir(),'pitbox')}"`;report(opts,{command:'status',data:{workspace:false,next_commands:[init,'pitbox adopt']}},['No Pitbox workspace found.',`Create one: ${init} (suggested workspace)`,'Adopt existing Skills after init: pitbox adopt']);return;}
    const rs=loadWorkspace(root,{withBundleHashes:false});
    const count=rs.filter(record=>record.manifest?.name).length;
    const warnings=rs.filter(record=>record.loadError).map(record=>({type:'scan-limit',message:record.loadError.message}));
    const folders=new Set(harnessAuditDirs().filter(([,directory])=>fs.statSync(directory,{throwIfNoEntry:false})?.isDirectory()).map(([,directory])=>directoryIdentity(directory))).size;
    const pending=(await import('./commands/requests.mjs')).readRequests().filter(request=>request.status==='pending').length;
    const next=['pitbox add <owner>/<repo>','pitbox harness audit','pitbox requests list'];
    report(opts,{command:'status',warnings,data:{workspace:true,skills:count,skill_folders:folders,pending_requests:pending,next_commands:next}},[`${count} Skill${count===1?'':'s'}, ${folders} skill folder${folders===1?'':'s'}, ${pending} pending request${pending===1?'':'s'}.`,...warnings.map(w=>`ERROR ${w.message}`),...next]);return;
  }
  if(cmd==='help'||cmd==='-h'||cmd==='-H'||cmd==='--help'||opts.help){printHelp(cmd==='help'?sub:cmd&&!cmd.startsWith('-')?cmd:null,!!opts.json);return;}
  if(cmd==='--version'||cmd==='-v'){printVersion(opts);return;}
  // Everything except help and these commands needs a workspace; fail before any command can write.
  const noWorkspaceCommands=['version','init','doctor','lab status','lab doctor'];
  if(!root&&!noWorkspaceCommands.includes(cmd==='lab'?`lab ${sub}`:cmd)){
    const message=NO_WORKSPACE_MESSAGE.startsWith('PITBOX_ROOT=')
      ?'PITBOX_ROOT does not point to a Pitbox workspace.':'No Pitbox workspace found.';
    const hint='Run pitbox init <workspace path> to make an existing workspace the default, or to create one.';
    if(opts.json)return emitFailure(redactCliCommand(globalThis.__jsonCommand),[redact({code:'no-workspace',message,hint})]);
    fail(message+' '+hint);
  }
  if(root&&workspaceWriteRoute(cmd,sub,opts)){
    workspaceWarning=selectedWorkspaceWarning();
    if(!opts.json){
      printWorkspace(root);
      if(workspaceWarning){
        const message=redact(workspaceWarning.message,{keepLocalPaths:true}).replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
        console.log('WARN '+message);
        console.log('TIP: '+workspaceWarning.hint);
      }
    }
  }
  // Outer entry of every write path: a decision on High findings needs an interactive confirmation (plan 0.1.1 D1).
  await (await import('./lib/review-gate.mjs')).confirmHighFindings({opts,argv:raw,root});
  if(cmd==='ui')return (await import('./commands/ui.mjs')).uiCommand(sub,commandArgs,opts);
  beginHistory(cmd,sub);
  await commandRouter(cmd,sub,commandArgs,opts);
  // A text branch that prints lines instead of passing a result through report() still commits (plan 0.1.1 A2).
  if(historyArmed())historyReceipt({});
}
main().catch(error=>{
  if(error.code==='workspace-busy'){
    const {current_operation:current}=readOperations(root);
    if(current)error=operationBusy(current);
  }
  const message=String(error.message||error);
  const publicMessage=message.replace(/^(Unknown (?:skill|request):) \S+?(?=\.(?:\s|$)|$)/i,'$1 [input redacted]');
  const redactError=acceptingFindings?redactAcceptedOutput:redactCli;
  const readable=redactError(publicMessage.startsWith('registry busy:')?`${message}. Wait for the active writer to finish (stale lock timeout: 30 seconds), then retry.`:publicMessage);
  const result=envelope({
    command:redactCliCommand(globalThis.__jsonCommand||'unknown'),
    errors:[{code:error.code||'failed',message:readable,
      ...(error.skill?{skill:error.skill}:{}),...(error.source?{source:error.source}:{}),
      ...(error.hint?{hint:redactError(error.hint)}:{}),
      ...(error.code==='workspace-busy'?{current_operation:redactError(error.current_operation)}:{})}],
    ...(Array.isArray(error.suggestions)?{suggestions:error.suggestions}:{})
  });
  if(JSON_MODE)emit(result);
  else{
    historyReceipt(result);
    if(error.code==='workspace-busy')console.error(readable+'\nTIP: '+redactError(error.hint));
    else console.error(error.hint?error.code+': '+readable+'\nTIP: '+redactError(error.hint):readable);
  }
  process.exitCode=error.exitCode||1;
}).finally(()=>{
  // History notes stay on stderr.
  if(!JSON_MODE){
    const upgrade=workspaceUpgradeWarning();
    if(upgrade)console.log('WARN '+upgrade.message);
    for(const line of [...historyNotes,historyLine].filter(Boolean))console.error(line);
  }
});
