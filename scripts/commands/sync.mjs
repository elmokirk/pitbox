// pitbox sync | sync-all | pack: install governed Skills into harnesses through the pinned skills installer.
import fs from 'node:fs';
import path from 'node:path';
import {stripVTControlCharacters} from 'node:util';
import YAML from 'yaml';
import {withWorkspaceRead} from '../lib/concurrency.mjs';
import {SKILLS_CLI_TIMEOUT_MS,SKILL_NAME_PATTERN,actionLock,checkPlanReference,confirm,defaultTargets,fail,opsAppend,planReference,previewOrConfirm,records,registryHarnesses,report,requireValidWorkspace,root,skill,skillsCliSpec,textPlanLines} from '../lib/cli/core.mjs';
import {backupInstall,backupPlan,backupReceipt,restoreInstall,doubleVisibilityWarnings,nativeInstall,replacementDiff} from '../lib/target-install.mjs';
import {bundleHash,portableActiveSkills,sha256,validateWorkspace} from '../lib/workspace.mjs';
import {targetScopes as installationScopes,installTargets,installTargetInfo,assertWritableTarget,isOwnTarget,defaultFolderTarget,zoneFolderOf,scanTargetInstallations as scanHarnessInstallations,targetVisibility as syncVisibility,visibilityLine} from '../lib/harness-paths.mjs';
import {installerEnv,runNodeCli} from '../lib/node-cli.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {applyPack,packName,packPlan,readPacks} from '../lib/packs.mjs';
import {batchFingerprint,newBatchReceipt,readBatchReceipt} from '../lib/batch-receipt.mjs';
import {groupSyncBatches} from '../lib/sync-batch.mjs';
import {parseMaxBatches,runReceiptBatches} from './batch-run.mjs';
import {assessFolderTarget as assessInstallTarget,folderInstallationScope as installationScope,observedTargetInstall as observedInstall} from './harness.mjs';
import {listMemberDirs,relPosix} from './ingest.mjs';
import {inspectSkill,scanBlocked,scanFields,scanReview} from '../lib/scan-state.mjs';

export function resolveSyncTargets(s,v,requested=[]){
  const enabled=new Set(defaultTargets());
  // Registry-validated harnesses (validateWorkspace keeps this map authoritative).
  for(const [id,h] of Object.entries(v.harnesses||{})) if(h?.enabled!==false) enabled.add(id);
  // Explicitly requested targets are honored even when disabled (e.g. hermes),
  // as long as they are known in registry/harnesses.yaml (canonical id) or as a
  // '<id>-agent' alias (harness naming convention for agent-facing harnesses).
  const known=(t)=>t in registryHarnesses()||t.endsWith('-agent')&&t.slice(0,-6) in registryHarnesses();
  const unknown=requested.filter(t=>t!=='agents'&&!known(t));
  if(unknown.length)fail(`unknown harness target(s): ${unknown.join(', ')} (see registry/harnesses.yaml)`);
  // requested targets narrow the set; they never widen it.
  // 'sync --target codex' must install ONLY to codex, never to all enabled harnesses.
  if(requested.length){
    const declared=s.manifest.targets||[];
    return [...new Set(requested.flatMap(t=>t==='agents'?declared.filter(id=>installationScope('agents').shared_with.includes(id)):[t]).filter(t=>declared.includes(t)))];
  }
  // Skill-declared targets filter what is compatible.
  const declared=s.manifest.targets||[];
  return [...enabled].filter(t=>declared.includes(t));
}
export function resolveFolderTargets(s,v,requested=[]){
  const enabled=new Set(defaultTargets());
  for(const [id,h] of Object.entries(v.harnesses||{}))if(h?.enabled!==false)enabled.add(id);
  const declared=s.manifest.targets||[];
  const compatible=t=>t==='agents'?installTargetInfo(t).visible_to.some(id=>declared.includes(id)):declared.includes(t);
  const known=t=>!!installTargetInfo(t)||t in registryHarnesses()||t.endsWith('-agent')&&t.slice(0,-6) in registryHarnesses();
  const unknown=requested.filter(t=>!known(t)&&t!=='codex');
  if(unknown.length)fail(`unknown harness target(s): ${unknown.join(', ')} (see registry/harnesses.yaml)`);
  const targets=[...new Set((requested.length?requested.map(t=>t==='codex'?'agents':t):[...enabled].filter(t=>declared.includes(t)).map(defaultFolderTarget)).filter(compatible))];
  for(const target of targets)assertWritableTarget(target);
  for(const target of targets)if(installTargetInfo(target)?.available===false)fail(`${target} is not available; create its harness config folder first`);
  return targets;
}

export function assertSyncEligible(skillRecord){
  if(portableActiveSkills([skillRecord]).length)return;
  // Name the one reason that applies, so the message carries its own next step.
  const {name,lifecycle,artifact_type:type,runtime_scope:scope}=skillRecord.manifest;
  if(lifecycle!=='active')fail(`${name} is ${lifecycle||'without a lifecycle'}, and only active Skills can be installed.\nTIP: Run pitbox activate ${name} to review the activation plan first.`);
  if(type!=='skill')fail(`${name} is a ${type||'unknown artifact'}, not a Skill, so it cannot be installed into a harness.`);
  fail(`${name} has runtime_scope ${scope||'unset'}, and only portable Skills can be installed.\nTIP: Set runtime_scope: portable in its skill.yaml after checking it does not depend on this workspace.`);
}
function installerArgs(source,names,targets,{batch=false}={}){
  return [skillsCliSpec,'add',source,...(batch?['--full-depth']:[]),'-g',batch?'-s':'--skill',...names,'-a',...targets.map(t=>t==='agents'?'codex':t),'--copy','-y'];
}
// External installers need the old copy in place while running. Verify before pruning.
function externalInstall(items,run){
  const saved=items.map(({record,target})=>{
    const name=record.manifest.name,destination=path.join(installTargetInfo(target).destination,name);
    return {record,name,target,destination,backup:backupInstall(root,name,target,destination,{copy:true})};
  });
  let result;
  try{result=run();}catch(error){result={status:1,error,stderr:error.message};}
  let current;
  try{current=scanHarnessInstallations();}catch(error){result={...result,status:1,stderr:`Install verification failed: ${error.message}`};}
  const backups=[],restoreErrors=[];
  for(const entry of saved){
    const {record,name,target,destination,backup}=entry;
    const valid=result.status===0&&assessInstallTarget(record,target,current).action==='already-installed';
    let restored=false;
    if(!valid&&backup){
      try{restoreInstall(destination,backup);restored=true;}
      catch(error){restoreErrors.push(`${name} in ${target}: ${error.message}; backup: ${relPosix(backup)}`);}
    }
    const receipt=valid?backupReceipt(root,name,target,backup):{target,backup_dir:backup?relPosix(backup):null,pruned_backups:[],restored};
    if(backup||receipt.pruned_backups.length)backups.push({skill:name,...receipt});
  }
  if(restoreErrors.length){
    const message=`Restore failed: ${restoreErrors.join('; ')}`;
    result={...result,status:1,error:new Error(message),stderr:message};
  }
  return {...result,backups};
}
export async function syncSkillToHarnesses(skillRecord,validation,requestedTargets=[],{command='sync',exactTargets=false,jsonMode=false,quietScan=false,confirmed=false,scanOptions={}}={}){
  assertSyncEligible(skillRecord);
  const review=scanReview([inspectSkill(skillRecord.dir,skillRecord.manifest.name)],scanOptions,{beforeSync:true});
  if(review.errors.length)throw Object.assign(new Error(review.errors.map(error=>error.message).join('; ')),{code:review.errors[0].code});
  if(!jsonMode&&!quietScan)for(const line of review.notableLines)console.log(line);
  const targets=exactTargets?[...new Set(requestedTargets.map(t=>zoneFolderOf(t)))]:resolveFolderTargets(skillRecord,validation,requestedTargets);
  if(!targets.length)fail(`${skillRecord.manifest.name}: no enabled compatible harness target`);
  for(const target of targets)assertWritableTarget(target);
  const scopes=installationScopes(targets);
  const installations=scanHarnessInstallations();
  const assessments=targets.map(target=>syncAssessment(skillRecord,target,installations,scanOptions));
  const blocked=assessments.filter(assessment=>assessment.action==='skip');
  if(blocked.length)fail(`${skillRecord.manifest.name} has conflicting installs: ${blocked.map(assessment=>`${assessment.target} (${assessment.reason})`).join(', ')}`);
  const installing=assessments.filter(assessment=>['install','refresh','replace-divergent'].includes(assessment.action)).map(assessment=>assessment.target);
  const requestedMode='copy';
  if(!installing.length){
    if(!jsonMode)console.log(`PASS ${skillRecord.manifest.name} already installed in ${targets.join(', ')}; no changes.`);
    return {targets,requested_mode:requestedMode,observed:targets.map(target=>({target,mode:observedInstall(target,skillRecord.manifest.name)})),already_installed:true,scanWarnings:review.warnings};
  }
  const external=installing.filter(target=>!isOwnTarget(target)&&!assessments.some(a=>a.target===target&&a.action==='replace-divergent'));
  const args=installerArgs(skillRecord.dir,[skillRecord.manifest.name],external);
  if(!jsonMode){
    if(external.length)console.log(`Will run: npx ${args.join(' ')} (requested mode: ${requestedMode})`);
    if(installing.some(target=>!external.includes(target)))console.log(`Will copy workspace files locally into: ${installing.filter(target=>!external.includes(target)).join(', ')}.`);
    for(const scope of scopes)console.log(`  ${scope.label}`);
    console.log(visibilityLine(syncVisibility(targets)));
  }
  if(!jsonMode&&!confirmed&&!await confirm(`Sync ${skillRecord.manifest.name} to ${installing.join(', ')} (${requestedMode})?${review.question}`))return;
  const backups=[];
  for(const target of installing.filter(target=>!external.includes(target))){
    const receipt=nativeInstall(skillRecord.dir,target,skillRecord.manifest.name,{workspaceRoot:root});
    if(receipt.backup_dir||receipt.pruned_backups.length)backups.push(receipt);
  }
  // The upstream installer draws a progress UI. In a terminal that is useful; in a pipe
  // or a log file its escape sequences are noise, so capture and strip them there.
  const streamed=!jsonMode&&!!process.stdout.isTTY;
  const installerResult=external.length?externalInstall(external.map(target=>({record:skillRecord,target})),()=>runNodeCli('npx',args,{timeout:SKILLS_CLI_TIMEOUT_MS,env:installerEnv(),...(streamed?{stdio:'inherit'}:{encoding:'utf8'})})):{status:0};
  if(external.length&&!jsonMode&&!streamed){
    const plain=stripVTControlCharacters(String(installerResult.stdout||'')).trimEnd();
    if(plain)console.log(plain);
    const diagnostic=stripVTControlCharacters(String(installerResult.stderr||'')).trimEnd();
    if(diagnostic)console.error(diagnostic);
  }
  backups.push(...(installerResult.backups||[]));
  const exitCode=installerResult.status??1;
  if(exitCode!==0){
    opsAppend({command,skill:skillRecord.manifest.name,harnesses:installing,result:exitCode});
    fail(`sync failed (${exitCode})${installerResult.error?`: ${installerResult.error.message}`:jsonMode?`: ${(installerResult.stderr||installerResult.stdout||'').trim().slice(-500)}`:''}; backups: ${JSON.stringify(backups)}`);
  }
  const observed=targets.map(target=>({target,mode:observedInstall(target,skillRecord.manifest.name)}));
  const current=scanHarnessInstallations();
  const incomplete=installing.filter(target=>assessInstallTarget(skillRecord,target,current).action!=='already-installed');
  opsAppend({command,skill:skillRecord.manifest.name,harnesses:installing,result:incomplete.length?1:0});
  if(incomplete.length)fail(`Installer exited 0 but ${skillRecord.manifest.name} did not match its complete installable bundle in ${incomplete.join(', ')}. Backups: ${JSON.stringify(backups)}`);
  if(!jsonMode)for(const receipt of backups)console.log(`Backup: ${receipt.backup_dir}; pruned: ${receipt.pruned_backups.join(', ')||'none'}`);
  if(!jsonMode)for(const entry of observed)console.log(`INFO ${entry.target}: installed mode ${entry.mode} (requested ${requestedMode})`);
  return {targets,requested_mode:requestedMode,observed,backups,scanWarnings:review.warnings};
}
export function loadRecord(dir){
  const mf=path.join(dir,'skill.yaml'),sf=path.join(dir,'SKILL.md');
  const mt=fs.readFileSync(mf,'utf8');
  let m=null;try{m=YAML.parse(mt);}catch{}
  const st=fs.readFileSync(sf,'utf8');
  return {dir,relDir:relPosix(dir),manifestPath:mf,skillPath:sf,manifestText:mt,manifest:m,skillText:st};
}
export function loadMembers(dest){
  return listMemberDirs(dest).map(d=>loadRecord(d));
}

function syncAssessment(rec,target,installed,opts={}){
  const assessment=assessInstallTarget(rec,target,installed);
  const entry=installed.get(rec.manifest.name)?.perHarness[target];
  const replaceable=entry?.kind==='copy'||entry?.kind==='invalid'&&!fs.lstatSync(path.join(installTargetInfo(target).destination,rec.manifest.name)).isSymbolicLink();
  if(opts.replaceDivergent&&assessment.divergent&&replaceable){
    return {target,action:'replace-divergent',diff:replacementDiff(entry.realpath,rec.dir),backup_dir:backupPlan(rec.manifest.name,target)};
  }
  return {...assessment,...(assessment.action==='refresh'?{backup_dir:entry?.kind==='copy'?backupPlan(rec.manifest.name,target):null,backup_note:entry?.kind==='copy'?'Preserve installed copy before overwrite.':'Links are not backed up.'}:{})};
}
function singleSyncPlan(rec,validation,targets,opts={}){
  const installed=scanHarnessInstallations();
  const plan=installationScopes(targets).map(scope=>{
    const target=scope.target;
    const assessment=syncAssessment(rec,target,installed,opts);
    return {type:assessment.action,...scope,target:`${rec.manifest.name} -> ${scope.target}`,...(assessment.reason?{reason:assessment.reason}:{}),...(assessment.diff?{diff:assessment.diff}:{}),...(assessment.backup_dir!==undefined?{backup_dir:assessment.backup_dir,backup_note:assessment.backup_note}:{})};
  });
  const observedTargets=targets;
  const observed=observedTargets.map(target=>{
    const entry=installed.get(rec.manifest.name)?.perHarness?.[target];
    let hash=null;
    try{if(entry?.realpath)hash=bundleHash(entry.realpath);}catch{hash='unreadable';}
    return {target,kind:entry?.kind||'missing',realpath:entry?.realpath||null,hash};
  });
  const requestedMode='copy';
  const installing=targets.filter(target=>!isOwnTarget(target)&&['install','refresh'].includes(assessInstallTarget(rec,target,installed).action));
  const invocation=installing.length?['npx',...installerArgs(rec.dir,[rec.manifest.name],installing)]:[];
  const ref=planReference('sync',{name:rec.manifest.name,manifest_sha256:rec.manifestSha256,content_sha256:rec.contentSha256,targets,plan,observed,requested_mode:requestedMode});
  return {plan,plan_ref:ref,invocation,visibility:syncVisibility(targets),requested_mode:requestedMode,warnings:[...plan.filter(action=>action.type==='skip').map(action=>({type:'install-conflict',message:`${action.target}: ${action.reason}`})),...doubleVisibilityWarnings(rec.manifest.name,targets,installed)]};
}
export function syncTargetOptions(allowed){
  return installTargets().filter(target=>target.available&&target.visible_to.some(id=>allowed.includes(id))).map(target=>({value:target.id,label:target.label}));
}
export async function syncCommand(name,opts){
  // Explicit --yes has no human prompt: keep one ownership interval from the
  // first canonical read through plan revalidation and the completed copy.
  if(!opts.yes||!name||!opts.target)return runSyncCommand(name,opts);
  let installLock,workspaceLock;
  try{
    installLock=actionLock('sync-runs/install.lock');
    workspaceLock=actionLock();
    return await runSyncCommand(name,opts,true);
  }finally{workspaceLock?.release();installLock?.release();}
}
async function runSyncCommand(name,opts,locksHeld=false){
  if(opts.replaceDivergent&&opts.yes&&!opts.expect)fail('--replace-divergent requires --expect on apply; preview again');
  if(String(opts.target||'').split(',').includes('codex'))console.error('Codex has no own global Skills folder; using agents (General agents).');
  const rs=records();
  const v=validateWorkspace(root,rs.filter(record=>!record.invalid||record.manifest?.name===name));
  requireValidWorkspace(v,opts.json);
  const interactive=!!(process.stdin.isTTY&&process.stdout.isTTY&&!opts.json&&!opts.yes&&!opts['no-interactive']);
  let prompts;
  const choose=async(message,choices,searchable=false)=>{
    prompts??=await import('@clack/prompts');
    const options=choices.map(value=>typeof value==='string'?{value,label:value}:value);
    const selected=searchable
      ?await prompts.autocompleteMultiselect({message,options,required:true,placeholder:'Type to filter skills...',maxItems:10})
      :await prompts.multiselect({message,options,required:true});
    if(prompts.isCancel(selected)){prompts.cancel('Sync cancelled.');process.exitCode=130;return null;}
    return selected;
  };
  const names=name?[name]:interactive?await choose('Search and select skills (Space to select, Enter to continue)',rs.filter(r=>r.manifest?.lifecycle==='active').map(r=>r.manifest.name).sort(),true):null;
  if(!names||!names.length){if(process.exitCode===130)return;fail('A skill is required. Use pitbox sync <name> --target <harness>, or run pitbox sync in a terminal.');}
  if(opts.requirePlan&&(!name||!opts.target))fail('A UI sync requires one named Skill and explicit --target');
  for(const chosen of (Array.isArray(names)?names:[names])){
    const rec=skill(chosen,rs);
    assertSyncEligible(rec);
    const allowed=rec.manifest.targets||[];
    let targets=opts.target?String(opts.target).split(',').map(x=>x.trim()).filter(Boolean):null;
    if(!targets){
      if(!interactive)fail(`Target required for ${chosen}. Use --target <harness>, or use pitbox sync-all --yes to select all enabled targets explicitly. Compatible targets: ${allowed.join(', ')||'none'}.`);
      targets=await choose(`Select target folders for ${chosen} (Space to select)`,syncTargetOptions(allowed));
      if(!targets)return;
    }
    const requested=targets;
    targets=resolveFolderTargets(rec,v,requested);
    if(!targets.length||requested.some(t=>!resolveFolderTargets(rec,v,[t]).length))fail(`${chosen} does not declare these targets: ${requested.join(', ')}. Compatible: ${allowed.join(', ')||'none'}.`);
    const {preview,scanned,review}=withWorkspaceRead(root,()=>{
      const preview=singleSyncPlan(rec,v,targets,opts);
      const scanned=inspectSkill(rec.dir,chosen),review=scanReview([scanned],opts,{beforeSync:true});
      return {preview,scanned,review};
    });
    preview.warnings.push(...rs.filter(record=>record.loadError).map(record=>({type:'scan-limit',message:record.loadError.message})));
    preview.plan=preview.plan.map(entry=>({...entry,...scanFields(scanned)}));
    preview.warnings.push(...review.warnings);
    preview.plan_ref=planReference('sync scan',{plan_ref:preview.plan_ref,hash:scanned.hash,warnings:review.warnings});
    if(scanBlocked('sync',opts,review,preview.plan,{plan_ref:preview.plan_ref}))return;
    checkPlanReference(opts,preview.plan_ref);
    if(opts.json&&!opts.yes){
      emit(envelope({command:'sync',plan:preview.plan,warnings:preview.warnings,data:{install_targets:installTargets(),skill:chosen,targets,visibility:preview.visibility,requested_mode:preview.requested_mode,invocation:preview.invocation,plan_ref:preview.plan_ref}}));
      continue;
    }
    if(await previewOrConfirm(opts,{command:'sync',plan:preview.plan,warnings:preview.warnings,data:{plan_ref:preview.plan_ref}},'Sync '+chosen+'?'+review.question,[visibilityLine(preview.visibility),...review.notableLines,'Next: pitbox sync '+chosen+' --target '+targets.join(',')+(opts.replaceDivergent?' --replace-divergent':'')+(opts.strict?' --strict':opts.noStrict?' --no-strict':'')+' --yes --expect '+preview.plan_ref])!=='apply')continue;
    let lock=null,workspaceLock=null,result;
    try{
      if(!locksHeld){
        lock=actionLock('sync-runs/install.lock');
        workspaceLock=actionLock();
      }
      const fresh=records(),validation=validateWorkspace(root,fresh.filter(record=>!record.invalid||record.manifest?.name===chosen));
      requireValidWorkspace(validation,opts.json);
      const current=skill(chosen,fresh);
      assertSyncEligible(current);
      resolveFolderTargets(current,validation,targets);
      if(resolveFolderTargets(current,validation,targets).length!==targets.length)fail('Sync target scope changed');
      const currentScan=inspectSkill(current.dir,chosen),currentReview=scanReview([currentScan],opts,{beforeSync:true});
      const currentRef=planReference('sync scan',{plan_ref:singleSyncPlan(current,validation,targets,opts).plan_ref,hash:currentScan.hash,warnings:currentReview.warnings});
      if(currentRef!==preview.plan_ref)fail('Plan changed; request a fresh preview');
      checkPlanReference(opts,currentRef);
      result=await syncSkillToHarnesses(current,validation,targets,{jsonMode:!!opts.json,confirmed:true,scanOptions:opts});
    }finally{workspaceLock?.release();lock?.release();}
    if(!result)return;
    if(opts.json)emit(envelope({command:'sync',actions:result.already_installed?[]:[{type:'sync',target:chosen,result:'completed',...(result.backups?.length?{backups:result.backups}:{})}],warnings:[...review.warnings,...result.observed.filter(o=>o.mode==='unverified'||o.mode==='copy'&&result.requested_mode!=='copy').map(o=>({type:o.mode==='unverified'?'installation-unverified':'mode-mismatch',message:`${o.target}: observed ${o.mode}, requested ${result.requested_mode}`}))],data:{install_targets:installTargets(),skill:chosen,...result}}));
  }
}
export async function packCommand(sub,args,opts){
  if(sub==='list'){
    if(args.length)fail('Usage: pitbox pack list --json');
    const store=readPacks(root);
    report(opts,{command:'pack list',data:store},JSON.stringify(store,null,2));
    return;
  }
  const name=args[0];
  if(!name||args.length!==1)fail('Usage: pitbox pack show|create|update|delete <name>');
  packName(name);
  if(sub==='show'){
    const store=readPacks(root),pack=store.packs.find(p=>p.name===name);
    if(!pack)fail(`Unknown Pack: ${name}`);
    const known=new Set(records().map(r=>r.manifest?.name));
    const detail={...pack,missing_members:pack.members.filter(m=>!known.has(m))};
    report(opts,{command:'pack show',data:{pack:detail,revision:store.revision}},JSON.stringify(detail,null,2));
    return;
  }
  if(!['create','update','delete'].includes(sub))fail('Usage: pitbox pack list|show|create|update|delete');
  if(sub==='delete'&&(opts.members!==undefined||opts.description!==undefined))fail('Delete accepts no Pack content');
  if(sub!=='delete'&&opts.members===undefined)fail(`--members is required: provide comma-separated skill names.\nTIP: Example: pitbox pack ${sub} ${name} --members your-skill,another-skill`);
  const currentDescription=sub==='update'?readPacks(root).packs.find(p=>p.name===name)?.description||'':'';
  const input=sub==='delete'?{}:{members:String(opts.members).split(',').map(s=>s.trim()).filter(Boolean),description:String(opts.description??currentDescription)};
  const rs=records(),plan=packPlan(root,sub,name,input,rs);
  if(!plan.changed){
    const reason='Pack unchanged: members and description are identical.';
    report(opts,{command:`pack ${sub}`,data:{changed:false,reason}},reason);
    return;
  }
  if(!opts.yes){
    const warnings=plan.missing_members.map(member=>({type:'missing-member',message:`${member} is not in the workspace`}));
    const preview={command:`pack ${sub}`,plan:[plan],warnings,data:{plan_ref:plan.plan_ref}};
    report(opts,preview,textPlanLines(preview,plan.pack?[`Members: ${plan.pack.members.join(', ')||'(none)'}`,`Description: ${plan.pack.description}`]:[]));
    return;
  }
  if(!opts.expect)fail('Apply requires --expect <plan_ref> from a fresh preview');
  if(!opts.json&&!await confirm(`${sub} Pack ${name}?`))return;
  const result=applyPack(root,sub,name,input,records(),opts.expect);
  opsAppend({command:`pack ${sub}`,skill:name,result:0});
  report(opts,
    {command:`pack ${sub}`,actions:[{type:`pack-${sub}`,target:name,result:'completed'}],data:result},
    `PASS Pack ${name} ${sub}d`
  );
}
function assessSyncBatch(batch,recordsByName){
  const installations=scanHarnessInstallations();
  return batch.skills.map(name=>({name,...syncAssessment(recordsByName.get(name),batch.target,installations)}));
}
function syncSkillResults(receipt){
  return receipt.plan.flatMap((batch,i)=>batch.skills.map(name=>{
    const outcome=receipt.outcomes[i];
    const skipped=outcome?.skipped?.find(item=>item.name===name);
    const backups=outcome?.backups?.filter(backup=>backup.skill===name)||[];
    const result=!outcome?'not-attempted':outcome.applied?.includes(name)?'completed':skipped?.action==='already-installed'?'already-installed':skipped?.action==='skip'?'skipped':'failed';
    return {name,target:batch.target,result,...(backups.length?{backups}:{}),...(skipped?.reason?{reason:skipped.reason}:{}),...(result==='failed'?{reason:outcome.error}:{})};
  }));
}
export async function syncAllCommand(opts){
  if(opts.status){
    const receipt=readBatchReceipt(root,opts.status);
    const completed=receipt.outcomes.filter(o=>o?.result==='completed').length;
    const failed=receipt.outcomes.filter(o=>o?.result==='failed').length;
    const pending=receipt.plan.length-completed-failed;
    report(opts,
      {command:'sync-all status',data:{...receipt,completed,failed,pending,skill_results:syncSkillResults(receipt)}},
      `Batch ${receipt.id}: ${completed} completed, ${failed} failed, ${pending} pending.\nTIP: Resume: pitbox sync-all --resume ${receipt.id} --yes`
    );
    return;
  }
  const previous=opts.resume?readBatchReceipt(root,opts.resume):null;
  const maxBatches=parseMaxBatches(opts.maxBatches);
  if(String(opts.target||'').split(',').includes('codex'))console.error('Codex has no own global Skills folder; using agents (General agents).');
  const rs=records();
  const v=validateWorkspace(root,rs.filter(record=>!record.invalid));
  requireValidWorkspace(v,opts.json);
  const selection=opts.skills?String(opts.skills).split(',').map(s=>s.trim()):previous?.selection||null;
  if(selection&&!opts.target&&!previous)fail('Selected sync requires --target <harness,...>');
  if(selection&&(!selection.length||selection.some(s=>!s||!SKILL_NAME_PATTERN.test(s))||new Set(selection).size!==selection.length))fail('--skills requires unique comma-separated governed names');
  if(previous&&opts.skills&&JSON.stringify([...selection].sort())!==JSON.stringify([...(previous.selection||[])].sort()))fail('Resume selection differs from saved batch');
  if(selection){
    const chosen=selection.map(name=>skill(name,rs));
    for(const rec of chosen)assertSyncEligible(rec);
    for(const rec of chosen)if(chosen.some(other=>other!==rec&&rec.dir.startsWith(other.dir+path.sep)))fail(`Selection overlaps a bundle root: ${rec.manifest.name}`);
  }
  const list=portableActiveSkills(rs).filter(r=>!selection||selection.includes(r.manifest.name));
  const requested=opts.target?String(opts.target).split(',').map(t=>t.trim()).filter(Boolean):previous?.requested||[];
  if(previous&&opts.target&&JSON.stringify(requested)!==JSON.stringify(previous.requested))fail('Resume target differs from the saved plan. Omit --target or use the original target list.');
  if(requested.length){
    const known=registryHarnesses();
    const unknown=requested.filter(t=>t!=='agents'&&!(t in known));
    if(unknown.length)fail(`Unknown target(s): ${unknown.join(', ')}.`);
  }
  const scanned=[],scanErrors=[],limited=new Set();
  for(const record of list){
    try{
      if(record.loadError)throw Object.assign(new Error(record.loadError.message),record.loadError);
      scanned.push(inspectSkill(record.dir,record.manifest.name));
    }catch(error){
      if(error.code!=='scan-limit')throw error;
      limited.add(record.manifest.name);
      scanErrors.push({code:'scan-limit',message:error.message});
    }
  }
  if(scanErrors.length)process.exitCode=1;
  const skills=list.filter(record=>!limited.has(record.manifest.name)).map(r=>({name:r.manifest.name,dir:r.dir,version:r.manifest.version,contentSha256:r.contentSha256,manifestSha256:r.manifestSha256,targets:resolveFolderTargets(r,v,requested)})).filter(s=>s.targets.length);
  if(selection&&skills.length+limited.size!==selection.length)fail('Some selected skills do not declare the requested targets; choose a compatible scope');
  if(!skills.length){
    if(scanErrors.length){report(opts,{command:'sync-all',errors:scanErrors},scanErrors.map(error=>`ERROR ${error.message}`));return;}
    fail('No eligible active skills for these targets.');
  }
  const review=scanReview(scanned.filter(unit=>skills.some(entry=>entry.name===unit.name)),opts,{beforeSync:true});
  if(review.errors.length&&scanBlocked('sync-all',opts,{...review,errors:[...scanErrors,...review.errors]},scanned.map(unit=>({type:'scan',target:unit.name,...scanFields(unit)}))))return;
  const recordsByName=new Map(rs.map(record=>[record.manifest?.name,record]));
  const batches=groupSyncBatches(skills);
  const plan=batches.map(({source,target,skills:names})=>({type:'sync-batch',target,source,...installationScope(target),label:installationScopes([target])[0].label,skills:names}));
  const visiblePlan=plan.map(batch=>{
    const assessments=assessSyncBatch(batch,recordsByName);
    const pending=assessments.filter(item=>['install','refresh'].includes(item.action)).map(item=>item.name);
    const invocation=pending.length&&!isOwnTarget(batch.target)?['npx',...installerArgs(batch.source,pending,[batch.target],{batch:true})]:[];
    return {...batch,assessments,invocation,scans:scanned.filter(unit=>batch.skills.includes(unit.name)).map(unit=>({name:unit.name,...scanFields(unit)}))};
  });
  const warnings=[...review.warnings,...skills.flatMap(s=>doubleVisibilityWarnings(s.name,s.targets,scanHarnessInstallations())),...visiblePlan.flatMap(batch=>batch.assessments.filter(assessment=>assessment.action==='skip').map(assessment=>({type:'install-conflict',message:`${assessment.name} -> ${batch.target}: ${assessment.reason}`})))];
  const linkKind='copy';
  const fingerprint=batchFingerprint(plan,skills,linkKind,selection);
  const planRef=sha256(JSON.stringify([fingerprint,visiblePlan]));
  if(previous&&(previous.fingerprint!==fingerprint||JSON.stringify(previous.plan)!==JSON.stringify(plan)))fail('Batch plan changed since the saved receipt. Start a new sync-all after reviewing the new preview.');
  const preview={command:'sync-all',errors:scanErrors,plan:visiblePlan.filter((_,i)=>previous?.outcomes[i]?.result!=='completed'),warnings,data:{install_targets:installTargets(),skills:skills.length,batches:batches.length,resume_id:previous?.id||null,batch_limit:Number.isFinite(maxBatches)?maxBatches:null,selection,requested_mode:linkKind,visibility:syncVisibility([...new Set(batches.map(batch=>batch.target))]),plan_ref:planRef}};
  if(opts.json&&!opts.yes){emit(envelope(preview));return;}
  if(opts.yes&&selection&&!previous&&opts.expect!==planRef)fail('Selected sync plan changed or --expect missing; preview again');
  if(!opts.json){
    for(const error of scanErrors)console.error(`ERROR ${error.message}`);
    console.log(`Will sync ${skills.length} active portable skills across ${batches.length} source/target batches${previous?` (resuming ${previous.id})`:''}.`);
    for(const scope of installationScopes([...new Set(batches.map(batch=>batch.target))])){
      const assessments=visiblePlan.filter(batch=>batch.real_destination===scope.real_destination).flatMap(batch=>batch.assessments);
      console.log(`  ${scope.label}: ${assessments.filter(item=>['install','refresh'].includes(item.action)).length} to install/refresh, ${assessments.filter(item=>item.action==='skip').length} need review`);
    }
    console.log(visibilityLine(syncVisibility([...new Set(batches.map(batch=>batch.target))])));
    for(const warning of warnings.filter(w=>!w.type.startsWith('scan-')))console.log(`WARN ${warning.message}`);
    for(const line of review.notableLines)console.log(line);
    if(await previewOrConfirm(opts,preview,'Continue?'+review.question)!=='apply')return;
  }
  const step=async i=>{
    const batch=batches[i];
    const freshReview=scanReview(batch.skills.map(name=>inspectSkill(recordsByName.get(name).dir,name)),opts,{beforeSync:true});
    if(freshReview.errors.length)throw Object.assign(new Error(freshReview.errors.map(error=>error.message).join('; ')),{code:freshReview.errors[0].code});
    const assessments=assessSyncBatch(batch,recordsByName);
    const pendingNames=assessments.filter(assessment=>['install','refresh','replace-divergent'].includes(assessment.action)).map(assessment=>assessment.name);
    const conflicting=assessments.filter(assessment=>assessment.action==='skip');
    if(!opts.json)console.log(`[${i+1}/${batches.length}] ${plan[i].label}: ${pendingNames.length} to apply, ${conflicting.length} need review`);
    const started=Date.now();
    let result={status:0};const backups=[];
    if(pendingNames.length){
      const cli=installerArgs(batch.source,pendingNames,[batch.target],{batch:true});
      const env=installerEnv();
      try{
        if(isOwnTarget(batch.target))for(const name of pendingNames){
          const receipt=nativeInstall(recordsByName.get(name).dir,batch.target,name,{workspaceRoot:root});
          if(receipt.backup_dir||receipt.pruned_backups.length)backups.push({skill:name,...receipt});
        }
        else result=externalInstall(pendingNames.map(name=>({record:recordsByName.get(name),target:batch.target})),()=>runNodeCli('npx',cli,{encoding:'utf8',timeout:SKILLS_CLI_TIMEOUT_MS,env}));
      }
      catch(error){result={status:1,stderr:error.message};}
    }
    const code=result.status??1;
    const observedModes={};
    for(const name of batch.skills){
      const mode=observedInstall(batch.target,name);
      observedModes[mode]=(observedModes[mode]||0)+1;
    }
    const verified=assessSyncBatch(batch,recordsByName);
    const applied=pendingNames.filter(name=>verified.find(item=>item.name===name)?.action==='already-installed');
    const missing=pendingNames.filter(name=>!applied.includes(name));
    const outcome={
      type:'sync-batch',target:batch.target,source:batch.source,skills:batch.skills,applied,backups:[...backups,...(result.backups||[])],
      skipped:assessments.filter(assessment=>assessment.action==='already-installed'||assessment.action==='skip'),
      result:code===0&&!missing.length&&!conflicting.length?'completed':'failed',
      duration_ms:Date.now()-started,observed_modes:observedModes
    };
    if(code!==0)outcome.error=String(result.stderr||result.error?.message||result.stdout||`installer exited ${code}`).trim().slice(-1200);
    else if(missing.length)outcome.error=`Installer exited 0 but these skills did not match their complete installable bundles: ${missing.join(', ')}`;
    else if(conflicting.length)outcome.error=`${conflicting.map(entry=>entry.name).join(', ')} need existing-copy review before installation`;
    for(const name of pendingNames)opsAppend({command:'sync-all',skill:name,harnesses:[batch.target],result:applied.includes(name)?0:1});
    if(opts.json)return outcome;
    if(outcome.result!=='completed')console.error(`FAIL ${plan[i].label}: ${outcome.error}`);
    else console.log(`PASS ${plan[i].label} (${outcome.duration_ms} ms; installed modes: ${JSON.stringify(outcome.observed_modes)})`);
    return outcome;
  };
  const run=await runReceiptBatches({
    previous,maxBatches,step,
    createReceipt:()=>newBatchReceipt(plan,fingerprint,requested,selection),
    lockMessage:reason=>`Another sync-all run is active (${reason}). Retry after it finishes.`
  });
  const receipt=run.receipt;
  const actions=receipt.outcomes.filter(Boolean);
  const errors=[...scanErrors,...actions.filter(a=>a.result==='failed').map(a=>({code:'sync-batch-failed',message:`${a.target} / ${a.source}: ${a.error}`}))];
  const finalWarnings=[...review.warnings,...actions.flatMap(batch=>batch.skipped.filter(item=>item.action==='skip').map(item=>({type:'install-conflict',message:`${item.name} -> ${batch.target}: ${item.reason}`})))];
  const pending=receipt.plan.length-actions.length;
  const paused=Number.isFinite(maxBatches)&&run.processed>=maxBatches&&pending>0;
  if(opts.json){
    const data={install_targets:installTargets(),run_id:receipt.id,skills:skills.length,batches:batches.length,pending,paused,requested_mode:linkKind,skill_results:syncSkillResults(receipt)};
    emit(envelope({command:'sync-all',actions,errors,warnings:finalWarnings,data}));
  }else{
    const summary=`${actions.filter(action=>action.result==='completed').length}/${batches.length} batches succeeded, ${actions.filter(action=>action.result==='failed').length} failed, ${scanErrors.length} Skill(s) exceeded scan limits, ${pending} pending${paused?' (paused by batch limit)':''}`;
    console.log(`Batch ${receipt.id}: ${summary}.\nTIP: Resume: pitbox sync-all --resume ${receipt.id} --yes`);
  }
  if(errors.length)process.exitCode=1;
  else if(run.interrupted)process.exitCode=130;
  else if(pending&&!paused)process.exitCode=1;
}
