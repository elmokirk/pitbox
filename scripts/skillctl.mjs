#!/usr/bin/env node
import module from 'node:module';
if(!process.env.NODE_DISABLE_COMPILE_CACHE)module.enableCompileCache?.();
import {assertExternalWorkspace} from './lib/workspace-boundary.mjs';
// pitbox CLI entry: argument parsing, command routing and the JSON failure envelope. Commands live in scripts/commands/.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {NO_WORKSPACE_MESSAGE,PACKAGE_DIR,actionLock,emitFailure,fail,installerOverrideWarning,opsAppend,previewOrConfirm,printV,records,report,requireValidWorkspace,root,skill,yes} from './lib/cli/core.mjs';
import {libraryMembers,loadWorkspace,parseSkill,publishAudit,syncMirrors,validateWorkspace} from './lib/workspace.mjs';
import {CONNECT_CLIENTS,applyConnect,buildConnectPlan} from './lib/connect.mjs';
import {emit,envelope} from './lib/json-envelope.mjs';
import {HIDDEN_COMMANDS,printHelp,printVersion} from './lib/cli/help.mjs';
import {installationScopes,syncVisibility,visibilityLine} from './lib/harness-paths.mjs';
import {directoryIdentity,harnessAuditDirs,scanHarnessInstallations} from './lib/harness-paths.mjs';
import {skillFile,skillFiles} from './lib/skill-files.mjs';
import {inspectSkill,preserveScanReceipts,scanBlocked,scanFields,scanReview} from './lib/scan-state.mjs';

import {configureScanDisplay,resetScanDisplay} from './lib/scan-report.mjs';

const raw=process.argv.slice(2);
const args=raw.filter(x=>x!=='--yes');
// main() reports failures as a JSON envelope on stdout when --json is active.
let JSON_MODE=false;
const booleanOptions=new Set(['json','yes','help','all','catalog','check','force','no-sync','restore-snapshot','strict','no-strict','untagged','fail-on-conflicts','with-libraries','no-interactive','require-plan','check-updates','copy-external','no-open','diff','replace-divergent','project','plugin']);
const valueOptions=new Set(['severity','sort','install','content-file','target','status','resume','max-batches','from','bump','path','category','rename','library','layer','k','top','min-score','harness','align','skill','out','ttl','answers','reason','group','origin','tool','handle','labels','labels-map','url','ref','custom','members','description','expect','skills','sources','file','deny-terms','owner','allow-findings','repo','license','publication','port','host','adopt']);
const restrictedOptions={
  update:new Set(['all','from','bump','check','force','no-sync','restore-snapshot','strict','no-strict','expect','allow-findings']),
  sync:new Set(['replace-divergent','target','no-interactive','expect','require-plan','strict','no-strict']),
  'sync-all':new Set(['target','status','resume','max-batches','skills','expect','strict','no-strict']),
  'deactivate-selected':new Set(['harness','skills','status','resume','expect','max-batches']),
  search:new Set(['all','library','layer','k']),
  adopt:new Set(['all','catalog','sources','path','category','expect','require-plan','strict','no-strict']),
  'ingest-from':new Set(['category','rename','strict','no-strict','expect','require-plan','skill'])
};
const routeOptions={
  edit:['file','content-file','description','require-plan','expect','allow-findings'],
  ui:['port','host','no-open'],
  version:[],init:['adopt','expect'],validate:[],status:[],doctor:['check-updates'],search:['all','library','layer','k'],
  'metadata-sync':['all'],'registry build':['with-libraries','expect'],'registry check':[],'registry report':['all'],
  sync:['replace-divergent','target','no-interactive','expect','require-plan','strict','no-strict'],'sync-all':['target','status','resume','max-batches','skills','expect','strict','no-strict'],
  scan:['all','strict','no-strict'],
  diff:['target','path'],
  'deactivate-selected':['harness','skills','status','resume','expect','max-batches'],
  'library list':[],'library install':['strict','no-strict'],
  'ops log':[],'ops clear':[],'publish-audit':[],
  'lab status':[],'lab setup':['force'],'lab doctor':[],
  'ingest-from':['category','rename','strict','no-strict','expect','require-plan','skill'],update:['all','from','bump','check','force','no-sync','restore-snapshot','strict','no-strict','expect','allow-findings'],
  add:['install','category','rename','strict','no-strict','expect','require-plan','skill'],
  adopt:['all','catalog','sources','path','category','expect','require-plan','strict','no-strict'],'provenance list':['untagged','layer','origin','handle'],
  'provenance set':['all','library','group','layer','origin','tool','handle','labels','labels-map','url','ref','custom','publication','expect'],
  'settings show':[],'settings set':[],
  'harness audit':['skill'],'harness sync':['align','target','skill','library','strict','no-strict'],deactivate:['harness','expect','require-plan'],activate:['expect'],
  'trigger-audit':['all','top','min-score','fail-on-conflicts','library','category'],'duplicate-audit':[],
  'audit report':['out'],'export product':['out','deny-terms'],
  'requests list':['ttl'],'requests show':['diff'],'requests approve':['answers','reason','expect','require-plan','strict','no-strict','allow-findings'],'requests deny':['answers','reason','expect','require-plan'],'requests dedupe':[],
  'pack list':[],'pack show':[],'pack create':['members','description','expect'],'pack update':['members','description','expect'],'pack delete':['expect'],
  'pack export':['out','owner','copy-external','allow-findings','check','expect','repo','license','deny-terms'],
  connect:['project','plugin'],
  'skill-files':[],'skill-file':['file']
};
const scanRoutes=['scan','adopt','ingest-from','add','update','sync','sync-all','harness sync','library install','pack export'];
for(const route of scanRoutes){routeOptions[route].push('severity','sort');restrictedOptions[route]?.add('severity');restrictedOptions[route]?.add('sort');}
const optionHelp=command=>HIDDEN_COMMANDS.has(command)?'pitbox help':`pitbox ${command} --help`;
function validateRouteOptions(command,sub,options,tokens){
  const candidate=`${command} ${sub||''}`.trim();
  const route=Object.hasOwn(routeOptions,candidate)?candidate:command;
  const allowed=routeOptions[route];
  if(scanRoutes.includes(route))configureScanDisplay(options);
  if(allowed){
    for(const token of tokens){
      if(!token.startsWith('--'))continue;
      const name=token.slice(2).split('=',1)[0];
      if(!allowed.includes(name)&&!['json','yes','help'].includes(name))fail(`--${name} is not supported by ${route}. Run ${optionHelp(command)}.`);
    }
  }
  if(command==='adopt'&&options.path&&sub)fail('Choose an installed name or --path, not both.');
  if(command==='adopt'&&options.all&&(sub||options.path||options.category))fail('Choose --all, an installed name, or --path, not a combination.');
  if(command==='adopt'&&(options.catalog||options.sources!==undefined)&&!options.all)fail('--catalog and --sources require adopt --all.');
  if(command==='adopt'&&options.catalog&&(options.sources!==undefined||options.yes||options.expect||options.strict||options.noStrict||options.requirePlan))fail('--catalog is discovery only; request a separate --sources preview before applying.');
  if(command==='update'&&options.all&&sub)fail('Choose an update name or --all, not both.');
  if(command==='sync-all'&&options.status&&(options.target||options.resume||options.maxBatches||options.skills||options.expect))fail('--status cannot be combined with target, resume or batch-limit options.');
  if(command==='update'&&options.all&&(options.from||options.bump||options.restoreSnapshot))fail('update --all does not support a per-skill source, bump, or snapshot restore.');
}
function parseArgs(argv,command){
  const rest=[]; const opts={};
  for(let i=0;i<argv.length;i++){
    const token=argv[i]==='-s'&&['add','ingest-from'].includes(command)?'--skill':argv[i];
    if(token==='-h'||token==='-H'){opts.help=true;continue;}
    if(!token.startsWith('--')){rest.push(token);continue;}
    const separator=token.indexOf('=');
    const key=separator===-1?token:token.slice(0,separator);
    const inline=separator===-1?undefined:token.slice(separator+1);
    const name=key.slice(2);
    if(command==='adopt'&&['sources','catalog'].includes(name)&&Object.hasOwn(opts,name))fail(`Duplicate --${name} option; submit one explicit selection.`);
    if(!booleanOptions.has(name)&&!valueOptions.has(name))fail(`Unknown option --${name}. Run ${optionHelp(command)} for supported options.`);
    if(restrictedOptions[command]&&!restrictedOptions[command].has(name)&&!['json','yes','help'].includes(name))fail(`--${name} is not supported by ${command}. Run ${optionHelp(command)}.`);
    if(booleanOptions.has(name)&&inline!==undefined)fail(`--${name} is a switch; omit the value.`);
    const value=booleanOptions.has(name)?true:inline!==undefined?inline:argv[++i];
    const emptyDescription=command==='pack'&&name==='description'&&value==='';
    if(value===''&&!emptyDescription||value===undefined||typeof value==='string'&&value.startsWith('--'))fail(`--${name} requires a value.`);
    opts[name]=value;
    opts[name.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=value;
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
    const result=cmd==='skill-files'?skillFiles(root,sub):{data:skillFile(root,sub,opts.file),warnings:[]};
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
    const rs=records();
    const v=validateWorkspace(root,rs);
    const skills=rs.filter(r=>r.manifest?.name).map(r=>({name:r.manifest.name,version:String(r.manifest.version),lifecycle:r.manifest.lifecycle}));
    if(v.errors.length)process.exitCode=1;
    if(opts.json){
      const errors=v.errors.map(message=>({code:'validation-failed',message:String(message)}));
      emit(envelope({command:'status',errors,data:{skills}}));
      return;
    }
    console.log(`${'Skill'.padEnd(28)} ${'Version'.padEnd(10)} Lifecycle`);
    for(const entry of skills)console.log(`${entry.name.padEnd(28)} ${entry.version.padEnd(10)} ${entry.lifecycle==='in-progress'?'staged':entry.lifecycle}`);
    if(v.errors.length){
      printV(v);
      const affected=rs.filter(record=>v.errors.some(error=>{
        const message=String(error),cyclePrefix='required dependency cycle: ';
        return message.startsWith(`${record.relDir}:`)||message.startsWith(`${record.relDir}/SKILL.md:`)||record.loadError?.message===error||
          message.startsWith(cyclePrefix)&&message.slice(cyclePrefix.length).split(' -> ').includes(record.manifest?.name);
      })).length;
      console.log(`${affected} Skill${affected===1?' has':'s have'} errors; run pitbox validate`);
    }
    return;
  }
  if(['sync','sync-all','harness','library','pack'].includes(cmd)&&installerOverrideWarning)console.error(`WARN ${installerOverrideWarning}`);
  if(cmd==='doctor'){(await import('./commands/doctor.mjs')).doctorCommand(opts);return;}
  if(cmd==='metadata-sync'){
    const chosen=opts.all?records().filter(record=>record.manifest?.name):[skill(sub,records())];
    const valid=[],errors=[],warnings=[];
    for(const record of chosen){
      try{
        if(record.loadError)throw Object.assign(new Error(record.loadError.message),{code:record.loadError.code});
        parseSkill(record.skillText,{file:`${record.relDir}/SKILL.md`});
        valid.push(record);
      }catch(error){errors.push({code:error.code||'invalid-frontmatter',message:error.message});}
    }
    const {projectionPlan,refreshProjections}=await import('./commands/registry.mjs');
    const preview={command:'metadata-sync',errors,plan:[...valid.map(record=>({type:'mirror',target:record.manifest.name})),...projectionPlan]};
    if(errors.length)process.exitCode=1;
    if(await previewOrConfirm(opts,preview,`Mirror metadata for ${chosen.length} Skill(s)?`)!=='apply')return;
    const lock=actionLock();
    try{
      preserveScanReceipts(valid,()=>{for(const record of valid)syncMirrors(record);});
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
  if(cmd==='library'&&sub==='list'){
    const rs=records(),validation=validateWorkspace(root,rs);
    // Declared libraries plus every library ID a Skill names (bundles such as your-library need no declaration).
    const ids=[...new Set([...Object.keys(validation.libraries),...rs.map(record=>record.manifest?.library).filter(Boolean)])].sort();
    const libraries=ids.map(id=>({id,active_members:libraryMembers(rs,id).length,description:validation.libraries[id]?.description||''}));
    const lines=libraries.map(library=>`${library.id.padEnd(16)} ${library.active_members} active  ${library.description}`);
    report(opts,{command:'library list',data:{libraries}},lines.length?lines:['No libraries yet.']);
    return;
  }
  if(cmd==='library'&&sub==='install'){
    const {assertSyncEligible,resolveSyncTargets,syncSkillToHarnesses}=await import('./commands/sync.mjs');
    const {assessInstallTarget}=await import('./commands/harness.mjs');
    const id=argsRest[0],validation=validateWorkspace(root,records());
    requireValidWorkspace(validation,opts.json);
    const members=libraryMembers(records(),id);
    if(!members.length)fail(`No enabled active members in ${id}`);
    const installedCopies=scanHarnessInstallations();
    const plan=[],warnings=[];
    for(const member of members){
      assertSyncEligible(member);
      const targets=resolveSyncTargets(member,validation);
      if(!targets.length)fail(`${member.manifest.name}: no enabled compatible harness target`);
      for(const scope of installationScopes(targets)){
        const target=targets.find(id=>scope.shared_with.includes(id));
        const assessment=assessInstallTarget(member,target,installedCopies);
        const action=assessment.action==='skip'?`skip (${assessment.reason})`:assessment.action;
        const entry={type:action,...scope,target:`${member.manifest.name} -> ${scope.target}`,harness:target};
        plan.push(entry);
        if(action.startsWith('skip'))warnings.push({type:'install-conflict',message:`${entry.target}: ${action}; review existing copy before refreshing`});
      }
    }
    // Every install path applies the receipt rule in its preview: strict blocks before the
    // plan is shown, and both text and JSON carry the scan warnings.
    const scanned=members.map(member=>inspectSkill(member.dir,member.manifest.name));
    const membersReview=scanReview(scanned,opts,{beforeSync:true});
    for(const entry of plan){const unit=scanned.find(unit=>entry.target.startsWith(`${unit.name} -> `));Object.assign(entry,scanFields(unit));}
    const allWarnings=[...warnings,...membersReview.warnings];
    if(scanBlocked('library install',opts,{...membersReview,warnings:allWarnings},plan,{library:id,members:members.length,visibility:syncVisibility([...new Set(members.flatMap(member=>resolveSyncTargets(member,validation)))])}))return;
    const preview={command:'library install',plan,warnings:allWarnings,data:{library:id,members:members.length,visibility:syncVisibility([...new Set(members.flatMap(member=>resolveSyncTargets(member,validation)))])}};
    const lines=[visibilityLine(preview.data.visibility),...plan.map(entry=>`PLAN ${entry.type}: ${entry.target} (${entry.label})`),...warnings.map(warning=>`WARN ${warning.message}`),...membersReview.notableLines];
    if(await previewOrConfirm(opts,preview,`Install only the missing safe members of ${id}?${membersReview.question}`,lines)!=='apply')return;
    const actions=[],errors=[],appliedScanWarnings=[];
    for(const member of members){
      const targets=plan.filter(entry=>['install','refresh'].includes(entry.type)&&entry.target.startsWith(`${member.manifest.name} -> `)).map(entry=>entry.harness);
      if(!targets.length)continue;
      try{
        const installed=await syncSkillToHarnesses(member,validation,targets,{command:'library install',exactTargets:true,jsonMode:!!opts.json,quietScan:true,scanOptions:opts});
        if(installed){
          actions.push({type:'install',target:member.manifest.name,result:'completed',observed:installed.observed});
          appliedScanWarnings.push(...(installed.scanWarnings||[]));
        }
      }catch(error){errors.push({code:String(error.code||'').startsWith('scan-')?error.code:'library-install-failed',message:`${member.manifest.name}: ${error.message}`});if(!opts.json)console.error(`FAIL ${member.manifest.name}: ${error.message}`);}
    }
    const installFailures=errors.length;
    if(warnings.length)errors.push({code:'library-conflicts',message:`${warnings.length} existing copies need review before installation`});
    const seen=new Set();
    const envelopeWarnings=allWarnings.concat(appliedScanWarnings).filter(warning=>{const key=JSON.stringify(warning);if(seen.has(key))return false;seen.add(key);return true;});
    report(opts,
      {command:'library install',actions,errors,warnings:envelopeWarnings,data:{library:id,members:members.length,visibility:syncVisibility([...new Set(members.flatMap(member=>resolveSyncTargets(member,validation)))])}},
      `SUMMARY ${actions.length}/${members.length} member(s) installed, ${warnings.length} skipped for review, ${installFailures} install failure(s).`
    );
    if(errors.length)process.exitCode=1;
    return;
  }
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
  if(cmd==='deactivate'){await (await import('./commands/lifecycle.mjs')).deactivateCommand(sub,argsRest,opts);return;}
  if(cmd==='activate'){await (await import('./commands/lifecycle.mjs')).activateCommand(sub,opts);return;}
  if(cmd==='trigger-audit'){(await import('./commands/audits.mjs')).triggerAuditCommand(sub,opts);return;}
  if(cmd==='duplicate-audit'){(await import('./commands/audits.mjs')).duplicateAuditCommand(sub,argsRest,opts);return;}
  if(cmd==='requests'){await (await import('./commands/requests.mjs')).requestsCommand(sub,argsRest,opts);return;}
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
async function main(){
  resetScanDisplay();
  const [cmd,...tokens]=args[0]==='--json'&&args.length===1?[undefined,'--json']:args;
  if(raw.includes('--json')){JSON_MODE=true;globalThis.__jsonCommand=cmd==='lab'&&tokens[0]&&!tokens[0].startsWith('--')?'lab '+tokens[0]:cmd||'unknown';}
  if(cmd==='lab'&&!tokens.includes('--help'))(await import('./commands/lab.mjs')).requireSkillLabEngine();
  if(cmd==='lab'&&(await import('./commands/lab.mjs')).SKILL_LAB_BRANCHES.has(tokens[0])&&!tokens.includes('--help')){
    // Forward the raw tokens: engine branches such as improve/reflect take their own --yes.
    const engineArgv=raw.filter((token,index)=>index!==raw.indexOf('lab'));
    process.exitCode=(await import('./commands/lab.mjs')).spawnSkillLab(engineArgv,{stdio:'inherit'}).status??1;
    return;
  }
  const {rest:positionals,opts}=parseArgs(tokens,cmd);
  const [sub,...commandArgs]=positionals;
  opts.yes=yes;
  if(opts.json)globalThis.__jsonCommand=!cmd?'status':['skill-files','skill-file','search'].includes(cmd)?cmd:cmd+(sub?` ${sub}`:'');
  validateRouteOptions(cmd,sub,opts,tokens);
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
    if(opts.json)return emitFailure(globalThis.__jsonCommand,[{code:'no-workspace',message:NO_WORKSPACE_MESSAGE}]);
    fail(NO_WORKSPACE_MESSAGE);
  }
  if(cmd==='ui')return (await import('./commands/ui.mjs')).uiCommand(sub,commandArgs,opts);
  await commandRouter(cmd,sub,commandArgs,opts);
}
main().catch(error=>{
  const message=String(error.message||error);
  const readable=message.startsWith('registry busy:')?`${message}. Wait for the active writer to finish (stale lock timeout: 30 seconds), then retry.`:message;
  if(JSON_MODE)emit(envelope({command:globalThis.__jsonCommand||'unknown',errors:[{code:error.code||'failed',message:readable}]}));
  else console.error(readable);
  process.exitCode=error.exitCode||1;
});
