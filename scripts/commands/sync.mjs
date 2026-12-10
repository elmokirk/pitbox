import {readOperationState} from '../lib/operations.mjs';
import {operationCancelledExit,operationErrors,operationReceipt,trackOperation} from '../lib/operations.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {stripVTControlCharacters} from 'node:util';
import YAML from 'yaml';
import {withWorkspaceRead} from '../lib/concurrency.mjs';
import {SKILLS_CLI_TIMEOUT_MS,SKILL_NAME_PATTERN,actionLock,checkPlanReference,confirm,defaultTargets,fail,opsAppend,planReference,previewOrConfirm,records,registryHarnesses,report,requireValidWorkspace,root,skill,skillsCliSpec,textPlanLines} from '../lib/cli/core.mjs';
import {backupInstall,backupPlan,backupReceipt,restoreInstall,doubleVisibilityWarnings,nativeInstall,replacementDiff} from '../lib/target-install.mjs';
import {bundleHash,bundleManifestDigests,offBundleMember,portableActiveSkills,sha256,validateWorkspace} from '../lib/workspace.mjs';
import {isSyncHarnessId,unsupportedTarget,targetFolderMissing,targetScopes as installationScopes,installTargets,installTargetInfo,assertWritableTarget,isOwnTarget,defaultFolderTarget,directoryIdentity,targetDestination,zoneFolderOf,scanTargetInstallations as scanHarnessInstallations,targetVisibility as syncVisibility,visibilityLine} from '../lib/harness-paths.mjs';
import {skipSkillCopyEntry} from '../lib/hashing.mjs';
import {installerEnv,runNodeCli} from '../lib/node-cli.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {redact} from '../lib/redact.mjs';
import {applyPack,packName,packPlan,readPacks} from '../lib/packs.mjs';
import {batchError,batchFingerprint,batchItem,newBatchReceipt,publicBatchReceipt,readBatchReceipt,rejectedSkillItem,splitSkillSelection} from '../lib/batch-receipt.mjs';
import {groupSyncBatches} from '../lib/sync-batch.mjs';
import {parseMaxBatches,runReceiptBatches} from './batch-run.mjs';
import {assessFolderTarget as assessInstallTarget,folderInstallationScope as installationScope,observedTargetInstall as observedInstall} from './harness.mjs';
import {copyTree,listMemberDirs,relPosix} from './ingest.mjs';
import {sourceOf,sourceSelector} from '../lib/source-id.mjs';
import {assertAcceptedFindings,assertReviewedBytes,exactScanHash,inspectSkill,scanBlocked,scanFields,scanReview} from '../lib/scan-state.mjs';

export function resolveSyncTargets(s,v,requested=[]){
  const enabled=new Set(defaultTargets());
  for(const [id,h] of Object.entries(v.harnesses||{})) if(h?.enabled!==false&&isSyncHarnessId(id)) enabled.add(id);
  // Explicitly requested targets are honored even when disabled (e.g. hermes),
  // as long as they are known in registry/harnesses.yaml (canonical id) or as a
  // '<id>-agent' alias (harness naming convention for agent-facing harnesses).
  const known=(t)=>t in registryHarnesses()||t.endsWith('-agent')&&t.slice(0,-6) in registryHarnesses();
  const unknown=requested.filter(t=>t!=='agents'&&!known(t));
  if(unknown.length)throw unsupportedTarget(unknown);
  // requested targets narrow the set; they never widen it.
  // 'sync --target codex' must install ONLY to codex, never to all enabled harnesses.
  if(requested.length){
    const declared=s.manifest.targets||[];
    return [...new Set(requested.flatMap(t=>t==='agents'?declared.filter(id=>installationScope('agents').shared_with.includes(id)):[t]).filter(t=>declared.includes(t)))];
  }
  const declared=s.manifest.targets||[];
  return [...enabled].filter(t=>declared.includes(t));
}
export function resolveFolderTargets(s,v,requested=[]){
  const enabled=new Set(defaultTargets());
  for(const [id,h] of Object.entries(v.harnesses||{}))if(h?.enabled!==false&&isSyncHarnessId(id))enabled.add(id);
  const declared=s.manifest.targets||[];
  const compatible=t=>t==='agents'?installTargetInfo(t).visible_to.some(id=>declared.includes(id)):declared.includes(t);
  const known=t=>!!installTargetInfo(t)||t in registryHarnesses()||t.endsWith('-agent')&&t.slice(0,-6) in registryHarnesses();
  const unknown=requested.filter(t=>!known(t)&&t!=='codex');
  if(unknown.length)throw unsupportedTarget(unknown);
  const targets=[...new Set((requested.length?requested.map(t=>t==='codex'?'agents':t):[...enabled].filter(t=>declared.includes(t)).map(defaultFolderTarget)).filter(compatible))];
  for(const target of targets)assertWritableTarget(target);
  for(const target of targets)if(installTargetInfo(target)?.available===false)throw targetFolderMissing(target);
  return targets;
}

export function assertSyncEligible(skillRecord,inventory=[skillRecord]){
  const off=offBundleMember(skillRecord,inventory);
  if(off){
    const {name}=skillRecord.manifest;
    throw Object.assign(new Error(`${name} cannot be installed while ${off.manifest.name} is Off.`),{
      code:'failed',hint:`Review activation for ${off.manifest.name} before retrying the install.`
    });
  }
  if(portableActiveSkills([skillRecord]).length)return;
  const {name,lifecycle,artifact_type:type,runtime_scope:scope}=skillRecord.manifest;
  if(lifecycle!=='active')fail(`${name} is ${lifecycle||'without a lifecycle'}, and only active Skills can be installed.\nTIP: Run pitbox activate ${name} to review the activation plan first.`);
  if(type!=='skill')fail(`${name} is a ${type||'unknown artifact'}, not a Skill, so it cannot be installed into a harness.`);
  fail(`${name} has runtime_scope ${scope||'unset'}, and only portable Skills can be installed.\nTIP: Set runtime_scope: portable in its skill.yaml after checking it does not depend on this workspace.`);
}
function installerArgs(source,names,targets,{batch=false}={}){
  return [skillsCliSpec,'add',source,...(batch?['--full-depth']:[]),'-g',batch?'-s':'--skill',...names,'-a',...targets.map(t=>t==='agents'?'codex':t),'--copy','-y'];
}
const redactInstaller=value=>redact(stripVTControlCharacters(String(value)),{keepLocalPaths:true,hideUrls:true});
// External installers need the old copy in place while running. Verify before pruning.
function externalInstall(items,run,{reject,batch=false}={}){
  const snapshot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-install-source-'));
  try{
    const copies=new Map(),ready=[];
    for(const item of items){
      const {record,expectedHash,expectedCopyHash}=item,name=record.manifest.name,dir=path.join(snapshot,name);
      if(!copies.has(name)){
        try{
          assertAcceptedFindings(record.dir,name,{expectedHash});
          const copyHash=expectedCopyHash??exactScanHash(record.dir,undefined,skipSkillCopyEntry);
          copyTree(record.dir,dir,{rejectSymlinks:true});
          assertReviewedBytes(record.dir,name,expectedHash);
          assertReviewedBytes(dir,name,copyHash);
          copies.set(name,copyHash);
        }catch(error){
          if(!reject||!['plan-stale','scan-high','scan-limit'].includes(error.code))throw error;
          reject(name,error);copies.set(name,false);
          fs.rmSync(dir,{recursive:true,force:true});
        }
      }
      if(copies.get(name))ready.push(item);
    }
    if(!ready.length)return {status:0,backups:[]};
    return applyExternalInstall(ready,()=>{
      let verified=ready;
      for(;;){
        const stale=new Set();
        for(const {record} of verified){
          const name=record.manifest.name;
          if(stale.has(name))continue;
          try{assertReviewedBytes(path.join(snapshot,name),name,copies.get(name));}
          catch(error){
            if(!reject||!['plan-stale','scan-limit'].includes(error.code))throw error;
            reject(name,error);
            stale.add(name);
            fs.rmSync(path.join(snapshot,name),{recursive:true,force:true});
          }
        }
        if(!stale.size)break;
        verified=verified.filter(item=>!stale.has(item.record.manifest.name));
      }
      const names=[...new Set(verified.map(item=>item.record.manifest.name))];
      return {names,result:names.length?run(names,batch?snapshot:path.join(snapshot,names[0])):{status:0}};
    });
  }finally{fs.rmSync(snapshot,{recursive:true,force:true});}
}

function applyExternalInstall(items,run){
  for(const {record,target,expectedDestinations} of items)assertSyncDestinations(record.manifest.name,[target],expectedDestinations);
  const saved=items.map(({record,target})=>{
    const name=record.manifest.name,rootPath=targetDestination(target);
    const [identity]=syncDestinationIdentities(name,[target]);
    const destination=path.join(identity.directory.fileId===null?rootPath:fs.realpathSync.native(rootPath),name);
    return {record,name,target,identity,destination,backup:backupInstall(root,name,target,destination,{copy:true})};
  });
  let result,names;
  try{({result,names}=run());}
  catch(error){
    if(error.code==='plan-stale'||error.code==='scan-limit')return {status:1,error,backups:[]};
    result={status:1,error,stderr:error.message};
  }
  let current;
  try{current=scanHarnessInstallations();}catch(error){result={...result,status:1,stderr:`Install verification failed: ${error.message}`};}
  const backups=[],restoreErrors=[];
  let changedName,changedRestoreFailed=false;
  for(const entry of saved){
    const {record,name,target,identity,destination,backup}=entry;
    if(names&&!names.includes(name))continue;
    const changed=installedDestinationChanged(name,target,identity);
    if(changed)changedName??=name;
    const valid=!changed&&result.status===0&&assessInstallTarget(record,target,current).action==='already-installed';
    let restored=false,restoreCause='';
    if(!valid&&backup){
      try{
        const directory=fs.statSync(path.dirname(destination),{bigint:true,throwIfNoEntry:false});
        if(fileIdentity(directory)===identity.directory.fileId){restoreInstall(destination,backup,root);restored=true;}
      }catch(error){restoreCause=redactInstaller(error?.message??error);}
      if(!restored){
        if(changed)changedRestoreFailed=true;
        else restoreErrors.push(`${name} in ${target}${restoreCause?': '+restoreCause:''}; backup: ${relPosix(backup)}`);
      }
    }
    const receipt=valid?backupReceipt(root,name,target,backup):{target,backup_dir:backup?relPosix(backup):null,pruned_backups:[],restored};
    if(backup||receipt.pruned_backups.length)backups.push({skill:name,...receipt});
  }
  if(changedName){
    const error=staleDestinationPlan(changedName,changedRestoreFailed
      ?'Install destination changed during copying. The backup was kept because the original copy could not be restored.'
      :'Install destination changed during copying.');
    return {...result,status:1,error,stderr:`${error.message} TIP: ${error.hint}`,backups};
  }
  if(restoreErrors.length){
    const message=`Restore failed: ${restoreErrors.join('; ')}`;
    result={...result,status:1,error:new Error(message),stderr:message};
  }
  return {...result,backups};
}
const fileIdentity=entry=>entry?`${entry.dev}:${entry.ino}`:null;
const sameDestinationDirectory=(before,after)=>before.realpath===after.realpath&&
  (before.fileId===null||before.fileId===after.fileId);

export function syncDestinationIdentities(name,targets){
  const identity=(directory,stat)=>{
    const entry=stat(directory,{bigint:true,throwIfNoEntry:false});
    return {realpath:directoryIdentity(directory),fileId:fileIdentity(entry)};
  };
  return [...new Set(targets)].sort().map(target=>{
    const destination=targetDestination(target);
    return {target,directory:identity(destination,fs.statSync),skill:identity(path.join(destination,name),fs.lstatSync)};
  });
}

function installedDestinationChanged(name,target,before){
  try{
    const [after]=syncDestinationIdentities(name,[target]);
    return !sameDestinationDirectory(before.directory,after.directory)||
      after.skill.realpath!==path.join(after.directory.realpath,name);
  }catch{return true;}
}

function staleDestinationPlan(name,message='Plan changed because the install destination changed.'){
  return Object.assign(new Error(message),{code:'plan-stale',hint:`Run pitbox sync ${name} to review the current destinations.`});
}

function assertSyncDestinations(name,targets,expectedDestinations){
  const current=syncDestinationIdentities(name,targets);
  if(expectedDestinations.length!==current.length||expectedDestinations.some(({target,directory,skill},index)=>{
    const next=current[index];
    return target!==next.target||!sameDestinationDirectory(directory,next.directory)||
      skill.realpath!==next.skill.realpath||skill.fileId!==next.skill.fileId;
  }))throw staleDestinationPlan(name);
}

export async function syncSkillToHarnesses(skillRecord,validation,requestedTargets=[],{command='sync',exactTargets=false,jsonMode=false,quietScan=false,confirmed=false,scanOptions={},expectedDestinations,expectedHash=exactScanHash(skillRecord.dir),copyHashes}={}){
  assertSyncEligible(skillRecord,validation.records);
  const review=scanReview([inspectSkill(skillRecord.dir,skillRecord.manifest.name)],scanOptions,{beforeSync:true});
  if(review.errors.length){
    const diagnostic=review.errors[0];
    throw Object.assign(new Error(diagnostic.message),diagnostic);
  }
  if(!jsonMode&&!quietScan)for(const line of review.notableLines)console.log(line);
  const targets=exactTargets?[...new Set(requestedTargets.map(t=>zoneFolderOf(t)))]:resolveFolderTargets(skillRecord,validation,requestedTargets);
  if(!targets.length)fail(`${skillRecord.manifest.name}: no enabled compatible harness target`);
  for(const target of targets)assertWritableTarget(target);
  const name=skillRecord.manifest.name;
  const destinations=expectedDestinations??syncDestinationIdentities(name,targets);
  if(expectedDestinations)assertSyncDestinations(name,targets,destinations);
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
  assertSyncDestinations(name,targets,destinations);
  const backups=[];
  for(const target of installing.filter(target=>!external.includes(target))){
    const hash=copyHashes?.[target]??expectedHash;
    const receipt=nativeInstall(skillRecord.dir,target,name,{workspaceRoot:root,checkCopy:staging=>assertAcceptedFindings(staging,name,{expectedHash:hash}),
      beforeWrite:staging=>assertReviewedBytes(staging,name,hash)});
    if(receipt.backup_dir||receipt.pruned_backups.length)backups.push(receipt);
  }
  const installerResult=external.length?externalInstall(external.map(target=>({
    record:skillRecord,target,expectedHash,expectedCopyHash:copyHashes?.[target],expectedDestinations:destinations.filter(entry=>entry.target===target)
  })),(names,source)=>runNodeCli('npx',installerArgs(source,names,external),{timeout:SKILLS_CLI_TIMEOUT_MS,env:installerEnv(),encoding:'utf8'})):{status:0};
  if(external.length&&!jsonMode){
    const plain=redactInstaller(installerResult.stdout||'').trimEnd();
    if(plain)console.log(plain);
    const diagnostic=redactInstaller(installerResult.stderr||'').trimEnd();
    if(diagnostic&&installerResult.error?.code!=='plan-stale')console.error(diagnostic);
  }
  backups.push(...(installerResult.backups||[]));
  const exitCode=installerResult.status??1;
  if(exitCode!==0){
    opsAppend({command,skill:skillRecord.manifest.name,harnesses:installing,result:exitCode});
    if(installerResult.error?.code==='plan-stale')throw installerResult.error;
    fail(`sync failed (${exitCode})${installerResult.error?`: ${redactInstaller(installerResult.error.message)}`:jsonMode?`: ${redactInstaller(installerResult.stderr||installerResult.stdout||'').trim().slice(-500)}`:''}; backups: ${JSON.stringify(backups)}`);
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
function singleSyncPlan(rec,inventory,targets,opts={}){
  const destinations=syncDestinationIdentities(rec.manifest.name,targets);
  const installed=scanHarnessInstallations();
  const copyHashes={};
  let nativeHash,externalHash;
  const plan=installationScopes(targets).map(scope=>{
    const target=scope.target;
    const assessment=syncAssessment(rec,target,installed,opts);
    copyHashes[target]=isOwnTarget(target)||assessment.action==='replace-divergent'
      ? (nativeHash??=exactScanHash(rec.dir))
      : (externalHash??=exactScanHash(rec.dir,undefined,skipSkillCopyEntry));
    return {type:assessment.action,...scope,target:`${rec.manifest.name} -> ${scope.target}`,...(assessment.reason?{reason:assessment.reason}:{}),...(assessment.diff?{diff:assessment.diff}:{}),...(assessment.backup_dir!==undefined?{backup_dir:assessment.backup_dir,backup_note:assessment.backup_note}:{})};
  });
  const observedTargets=targets;
  const observed=observedTargets.map(target=>{
    const entry=installed.get(rec.manifest.name)?.perHarness?.[target];
    let hash=null;
    try{if(entry?.realpath)hash=bundleHash(entry.realpath,{raw:true});}catch{hash='unreadable';}
    return {target,kind:entry?.kind||'missing',realpath:entry?.realpath||null,hash};
  });
  const requestedMode='copy';
  const installing=targets.filter(target=>!isOwnTarget(target)&&['install','refresh'].includes(assessInstallTarget(rec,target,installed).action));
  const invocation=installing.length?['npx',...installerArgs(rec.dir,[rec.manifest.name],installing)]:[];
  const manifest_digests=bundleManifestDigests(rec.dir,inventory);
  const ref=planReference('sync',{name:rec.manifest.name,copyHashes,manifest_digests,targets,plan,observed,destinations,requested_mode:requestedMode});
  return {plan,plan_ref:ref,copyHashes,destinations,invocation,visibility:syncVisibility(targets),requested_mode:requestedMode,warnings:[...plan.filter(action=>action.type==='skip').map(action=>({type:'install-conflict',message:`${action.target}: ${action.reason}`})),...doubleVisibilityWarnings(rec.manifest.name,targets,installed)]};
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
  const names=name?[name]:interactive?await choose('Search and select skills (Space to select, Enter to continue)',portableActiveSkills(rs).map(r=>r.manifest.name).sort(),true):null;
  if(!names||!names.length){if(process.exitCode===130)return;fail('A skill is required. Use pitbox sync <name> --target <harness>, or run pitbox sync in a terminal.');}
  if(opts.requirePlan&&(!name||!opts.target))fail('A UI sync requires one named Skill and explicit --target');
  for(const chosen of (Array.isArray(names)?names:[names])){
    const rec=rs.find(record=>record.manifest?.name===chosen);
    if(!rec){
      const item=rejectedSkillItem(chosen,value=>SKILL_NAME_PATTERN.test(value));
      const {code,message,hint}=item.error;
      process.exitCode=1;
      report(opts,{command:item.skill?'sync '+item.skill:'sync',errors:[{code,message,hint}],data:{items:[item]}},[message,hint]);
      continue;
    }
    assertSyncEligible(rec,rs);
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
      const preview=singleSyncPlan(rec,rs,targets,opts);
      const scanned=inspectSkill(rec.dir,chosen),review=scanReview([scanned],opts,{beforeSync:true});
      return {preview,scanned,review};
    });
    preview.warnings.push(...rs.filter(record=>record.loadError).map(record=>({type:'scan-limit',message:record.loadError.message})));
    preview.plan=preview.plan.map(entry=>({...entry,...scanFields(scanned)}));
    preview.warnings.push(...review.warnings);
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
      const expectedHash=exactScanHash(rec.dir);
      const fresh=records(),validation=validateWorkspace(root,fresh.filter(record=>!record.invalid||record.manifest?.name===chosen));
      requireValidWorkspace(validation,opts.json);
      const current=skill(chosen,fresh);
      assertSyncEligible(current,fresh);
      resolveFolderTargets(current,validation,targets);
      if(resolveFolderTargets(current,validation,targets).length!==targets.length)fail('Sync target scope changed');
      const currentRef=singleSyncPlan(current,fresh,targets,opts).plan_ref;
      checkPlanReference({...opts,yes:true,expect:preview.plan_ref},currentRef);
      result=await syncSkillToHarnesses(current,validation,targets,{jsonMode:!!opts.json,confirmed:true,scanOptions:opts,expectedDestinations:preview.destinations,expectedHash,copyHashes:preview.copyHashes});
    }catch(error){
      if(!['scan-high','plan-stale','scan-limit'].includes(error.code))throw error;
      const diagnostic=batchError(error.code,error.message,error.hint,{skill:chosen});
      report(opts,{command:'sync',errors:[diagnostic],warnings:review.warnings,
        data:{items:targets.map(target=>batchItem({skill:chosen,target},'failed',diagnostic))}},
        [`${chosen}: ${diagnostic.code}: ${diagnostic.message}`,`TIP: ${diagnostic.hint}`]);
      process.exitCode=1;
      continue;
    }finally{workspaceLock?.release();lock?.release();}
    if(!result)return;
    report(opts,{command:'sync',actions:result.already_installed?[]:[{type:'sync',target:chosen,result:'completed',...(result.backups?.length?{backups:result.backups}:{})}],warnings:[...review.warnings,...result.observed.filter(o=>o.mode==='unverified'||o.mode==='copy'&&result.requested_mode!=='copy').map(o=>({type:o.mode==='unverified'?'installation-unverified':'mode-mismatch',message:`${o.target}: observed ${o.mode}, requested ${result.requested_mode}`}))],data:{install_targets:installTargets(),skill:chosen,...result}},[]);
  }
}
export async function packCommand(sub,args,opts){
  if(sub==='list'){
    if(args.length)fail('Usage: pitbox pack list [--json]');
    const store=readPacks(root);
    const lines=store.packs.length?store.packs.map(pack=>`${pack.name.padEnd(16)} ${pack.members.length} ${pack.members.length===1?'Skill':'Skills'}  ${pack.description||''}`.trimEnd())
      :['No Packs yet. Create one: pitbox pack create <name> --members a,b'];
    report(opts,{command:'pack list',data:{...store,...readOperationState(root)}},lines);
    return;
  }
  const name=args[0];
  if(!name||args.length!==1)fail('Usage: pitbox pack show|create|update|delete <name>');
  packName(name);
  if(sub==='show'){
    const store=readPacks(root),pack=store.packs.find(p=>p.name===name);
    if(!pack)throw Object.assign(new Error('Unknown Pack. Run pitbox pack list to see available Packs.'),{
      code:'not-found',hint:'Choose a Pack from pitbox pack list and run pitbox pack show again.'
    });
    const known=new Set(records().map(r=>r.manifest?.name));
    const detail={...pack,missing_members:pack.members.filter(m=>!known.has(m))};
    report(opts,{command:'pack show',data:{pack:detail,revision:store.revision,...readOperationState(root)}},JSON.stringify(detail,null,2));
    return;
  }
  if(!['create','update','delete'].includes(sub))fail('Usage: pitbox pack list|show|create|update|delete|export|publish');
  // --skills reads as --members, the word agents reach for first.
  if(opts.skills!==undefined){if(opts.members!==undefined)fail('Choose --members or --skills, not both.');opts={...opts,members:opts.skills};}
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
function staleSyncPlan(name,off){
  return Object.assign(new Error(off
    ? name+' is no longer eligible for sync because '+off.manifest.name+' is Off.'
    : name+' changed since the sync plan was reviewed.'),{
    code:'plan-stale',hint:'Run pitbox sync-all to preview again.'
  });
}
function assessSyncBatch(batch,recordsByName){
  const installations=scanHarnessInstallations();
  return batch.skills.map(name=>({name,...syncAssessment(recordsByName.get(name),batch.target,installations)}));
}
function syncSkillResults(receipt, map=(row)=>row){
  return receipt.plan.flatMap((batch,i)=>batch.skills.map(name=>{
    const outcome=receipt.outcomes[i];
    const skipped=outcome?.skipped?.find(item=>item.name===name);
    const backups=outcome?.backups?.filter(backup=>backup.skill===name)||[];
    const result=!outcome?'not-attempted':outcome.applied?.includes(name)?'completed':skipped?.action==='already-installed'?'already-installed':skipped?.action==='skip'?'skipped':'failed';
    return map({name,target:batch.target,result,...(backups.length?{backups}:{}),...(skipped?.reason?{reason:skipped.reason}:{}),...(result==='failed'?{reason:outcome.error}:{})},outcome);
  }));
}
function syncItems(receipt,cancelled=false){
  return syncSkillResults(receipt,({name,target,result,reason},outcome)=>{
    if(cancelled&&result==='not-attempted')return batchItem({skill:name,target},'not-run');
    const status=result==='completed'?'succeeded':result==='failed'?'failed':'skipped';
    const rejected=outcome?.items?.find(item=>item.skill===name);
    if(rejected)return rejected;
    const error=status==='succeeded'?undefined:batchError(
      outcome?.code==='plan-stale'?'plan-stale':status==='failed'?'sync-batch-failed':'selection-conflict',
      result==='already-installed'?'The installed copy already matches the workspace.':
        result==='not-attempted'?'This item has not been attempted.':
          status==='failed'&&outcome?.code!=='plan-stale'?'The installer did not complete a verified copy.':reason||'The installed copy needs review.',
      outcome?.hint||(result==='already-installed'?'No action is needed. Preview sync again after changing the source.':
        'Open Installations, check the affected agent copy, then preview sync again.'),{skill:name});
    return batchItem({skill:name,target},status,error);
  });
}
async function syncAllCommand(opts){
  if(opts.status){
    const receipt=publicBatchReceipt(readBatchReceipt(root,opts.status,'sync-all'));
    const completed=receipt.outcomes.filter(o=>o?.result==='completed').length;
    const failed=receipt.outcomes.filter(o=>o?.result==='failed').length;
    const pending=receipt.plan.length-completed-failed;
    report(opts,
      {command:'sync-all status',data:Object.assign(receipt,{completed,failed,pending,skill_results:syncSkillResults(receipt),items:[...syncItems(receipt),...(receipt.scan_items||[])]})},
      `Batch ${receipt.id}: ${completed} completed, ${failed} failed, ${pending} pending.\nTIP: Resume: pitbox sync-all --resume ${receipt.id} --yes`
    );
    return;
  }
  const previous=opts.resume?readBatchReceipt(root,opts.resume,'sync-all'):null;
  const maxBatches=parseMaxBatches(opts.maxBatches);
  if(String(opts.target||'').split(',').includes('codex'))console.error('Codex has no own global Skills folder; using agents (General agents).');
  const rs=records();
  const v=validateWorkspace(root,rs.filter(record=>!record.invalid));
  requireValidWorkspace(v,opts.json);
  if(opts.source!==undefined){
    // A Source scope becomes the sorted selection of its Active roots; the plan reference binds that list.
    const id=sourceSelector(opts.source);
    const names=portableActiveSkills(rs).filter(r=>/^skills\/active\/[^/]+\/[^/]+$/.test(r.relDir)&&r.manifest.enabled!==false&&sourceOf(r).source_id===id).map(r=>r.manifest.name).sort();
    if(!names.length)throw Object.assign(new Error('This Source has no Active Skills to install.'),{code:'not-found',
      hint:`Activate its Inbox Skills first with pitbox activate --source ${id}, then preview again.`});
    opts={...opts,skills:names.join(',')};
  }
  const input=opts.skills!==undefined?String(opts.skills).split(',').map(s=>s.trim()):null;
  const selected=input?splitSkillSelection(input,rs,name=>SKILL_NAME_PATTERN.test(name)):null;
  const selection=selected?.accepted??previous?.selection??null;
  const savedItems=previous?.scan_items||[];
  const savedRejected=savedItems.filter(item=>!String(item.error?.code||'').startsWith('scan-'));
  const rejected=selected?.rejected??savedRejected;
  if(selection&&!opts.target&&!previous)fail('Selected sync requires --target <harness,...>');
  if(selection&&new Set(selection).size!==selection.length)fail('--skills requires unique governed names');
  if(previous&&input&&(JSON.stringify([...selection].sort())!==JSON.stringify([...(previous.selection||[])].sort())||
    JSON.stringify(rejected)!==JSON.stringify(savedRejected)))fail('Resume selection differs from saved batch');
  if(selection){
    const chosen=selection.map(name=>skill(name,rs));
    for(const rec of chosen){
      const off=offBundleMember(rec,rs);
      if((opts.expect||previous)&&off)throw staleSyncPlan(rec.manifest.name,off);
      assertSyncEligible(rec,rs);
    }
    for(const rec of chosen)if(chosen.some(other=>other!==rec&&rec.dir.startsWith(other.dir+path.sep)))fail(`Selection overlaps a bundle root: ${rec.manifest.name}`);
  }
  const list=portableActiveSkills(rs).filter(r=>!selection||selection.includes(r.manifest.name));
  const requested=opts.target?String(opts.target).split(',').map(t=>t.trim()).filter(Boolean):previous?.requested||[];
  if(previous&&opts.target&&JSON.stringify(requested)!==JSON.stringify(previous.requested))fail('Resume target differs from the saved plan. Omit --target or use the original target list.');
  if(requested.length){
    const known=registryHarnesses();
    const unknown=requested.filter(t=>t!=='agents'&&!(t in known));
    if(unknown.length)throw unsupportedTarget(unknown);
  }
  const scanned=[],scanErrors=rejected.map(item=>item.error),limited=new Set();
  for(const record of list){
    try{
      if(record.loadError)throw Object.assign(new Error(record.loadError.message),record.loadError);
      scanned.push(inspectSkill(record.dir,record.manifest.name));
    }catch(error){
      if(error.code!=='scan-limit')throw error;
      limited.add(record.manifest.name);
      scanErrors.push(batchError('scan-limit',error.message,'Reduce the source size or depth, then preview sync again.',{skill:record.manifest.name}));
    }
  }
  const scanItems=[...rejected,...scanErrors.slice(rejected.length).map(error=>batchItem({skill:error.skill},'skipped',error))];
  if(scanErrors.length)process.exitCode=1;
  const reviewedSkills=list.filter(record=>!limited.has(record.manifest.name)).map(r=>({name:r.manifest.name,dir:r.dir,version:r.manifest.version,contentSha256:r.contentSha256,manifestSha256:r.manifestSha256,targets:resolveFolderTargets(r,v,requested)})).filter(s=>s.targets.length);
  if(selection&&reviewedSkills.length+limited.size!==selection.length)fail('Some selected skills do not declare the requested targets; choose a compatible scope');
  if(!reviewedSkills.length){
    if(scanErrors.length){report(opts,{command:'sync-all',errors:scanErrors,data:{items:scanItems}},scanErrors.map(error=>`ERROR ${error.message}`));return;}
    fail('No eligible active skills for these targets.');
  }
  const review=scanReview(scanned.filter(unit=>reviewedSkills.some(entry=>entry.name===unit.name)),opts,{beforeSync:true});
  const blocks=new Map(savedItems.filter(item=>item.error?.code.startsWith('scan-')&&item.status==='failed')
    .map(item=>[item.skill,item.error]));
  for(const error of review.errors)if(!blocks.has(error.skill))blocks.set(error.skill,error);
  for(const [skill,error] of blocks)scanItems.push(batchItem({skill},'failed',error));
  const skills=reviewedSkills.filter(({name})=>!blocks.has(name));
  if(!skills.length){
    scanBlocked('sync-all',opts,{...review,errors:[...scanErrors,...blocks.values()]},[],{items:scanItems});
    return;
  }
  const recordsByName=new Map(rs.map(record=>[record.manifest?.name,record]));
  const reviewedHashes=new Map(reviewedSkills.map(({name,dir})=>[name,exactScanHash(dir)]));
  const batches=groupSyncBatches(skills);
  const reviewedDestinations=batches.map(({target,skills:names})=>new Map(
    names.map(name=>[name,syncDestinationIdentities(name,[target])])
  ));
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
  const planRef=sha256(JSON.stringify([fingerprint,visiblePlan,[...reviewedHashes],reviewedDestinations.map(entries=>[...entries]),scanItems]));
  if(previous&&(previous.fingerprint!==fingerprint||JSON.stringify(previous.plan)!==JSON.stringify(plan)))fail('Batch plan changed since the saved receipt. Start a new sync-all after reviewing the new preview.');
  const preview={command:'sync-all',errors:scanErrors,plan:visiblePlan.filter((_,i)=>previous?.outcomes[i]?.result!=='completed'),warnings,data:{items:scanItems,install_targets:installTargets(),skills:skills.length,batches:batches.length,resume_id:previous?.id||null,batch_limit:Number.isFinite(maxBatches)?maxBatches:null,selection,requested_mode:linkKind,visibility:syncVisibility([...new Set(batches.map(batch=>batch.target))]),plan_ref:planRef}};
  if(opts.json&&!opts.yes){emit(envelope(preview));return;}
  if(opts.yes&&selection&&!previous&&opts.expect!==planRef)throw Object.assign(
    new Error('Selected sync plan changed or --expect missing; preview again'),{
      code:'plan-stale',hint:'Run the same sync-all command without --yes to review the current plan.'
    });
  if(opts.yes&&!selection&&!previous&&opts.expect!==undefined)checkPlanReference(opts,planRef);
  if(!opts.json){
    for(const {error} of scanItems)console.error(`ERROR ${error.skill||'Selection'}: ${error.code}: ${error.message}\nTIP: ${error.hint}`);
    console.log(`Will sync ${skills.length} active portable skills across ${batches.length} source/target batches${previous?` (resuming ${previous.id})`:''}.`);
    for(const scope of installationScopes([...new Set(batches.map(batch=>batch.target))])){
      const assessments=visiblePlan.filter(batch=>batch.real_destination===scope.real_destination).flatMap(batch=>batch.assessments);
      console.log(`  ${scope.label}: ${assessments.filter(item=>['install','refresh'].includes(item.action)).length} to install/refresh, ${assessments.filter(item=>item.action==='skip').length} need review`);
    }
    console.log(visibilityLine(syncVisibility([...new Set(batches.map(batch=>batch.target))])));
    for(const warning of warnings.filter(w=>!w.type.startsWith('scan-')))console.log(`WARN ${warning.message}`);
    for(const line of review.notableLines)console.log(line);
    if(await previewOrConfirm(opts,preview,'Continue?')!=='apply')return;
  }
  const step=i=>{
    let workspaceLock;
    try{
    workspaceLock=actionLock('ui-actions.lock',{structured:true});
    const batch=batches[i];
    const inventory=records();
    const freshByName=new Map(inventory.map(record=>[record.manifest?.name,record]));
    for(const name of batch.skills){
      const fresh=freshByName.get(name),reviewed=recordsByName.get(name);
      const off=fresh&&offBundleMember(fresh,inventory);
      if(off)throw staleSyncPlan(name,off);
      if(!fresh||fresh.invalid||!portableActiveSkills([fresh]).length||fresh.dir!==reviewed.dir||
        fresh.manifestSha256!==reviewed.manifestSha256||fresh.contentSha256!==reviewed.contentSha256){
        throw staleSyncPlan(name);
      }
    }
    const freshReview=scanReview(batch.skills.map(name=>inspectSkill(freshByName.get(name).dir,name)),opts,{beforeSync:true});
    const scanBlocks=new Map([...freshReview.errors].reverse().map(error=>[error.skill,error]));
    const assessments=assessSyncBatch(batch,freshByName);
    const pendingNames=assessments.filter(assessment=>['install','refresh','replace-divergent'].includes(assessment.action)).map(assessment=>assessment.name);
    const conflicting=assessments.filter(assessment=>assessment.action==='skip');

    const started=Date.now();
    let result={status:0};const backups=[],items=[];
    const reject=(name,error)=>items.push(batchItem({skill:name,target:batch.target},'failed',
      batchError(error.code,error.hint?error.message:'The Skill could not be verified before installation.',
        error.hint||'Review the source and preview sync again.',{skill:name})));
    const eligible=pendingNames.filter(name=>{
      const error=scanBlocks.get(name);
      if(error)reject(name,error);
      return !error;
    });
    if(!opts.json)console.log(`[${i+1}/${batches.length}] ${plan[i].label}: ${eligible.length} to apply, ${conflicting.length+items.length} need review`);
    const expectedDestinations=reviewedDestinations[i];
    try{
      for(const name of batch.skills)assertSyncDestinations(name,[batch.target],expectedDestinations.get(name));
      if(eligible.length){
        if(isOwnTarget(batch.target))for(const name of eligible){
          assertSyncDestinations(name,[batch.target],expectedDestinations.get(name));
          let receipt;
          try{receipt=nativeInstall(freshByName.get(name).dir,batch.target,name,{workspaceRoot:root,
            checkCopy:staging=>assertAcceptedFindings(staging,name,{expectedHash:reviewedHashes.get(name)}),
            beforeWrite:staging=>assertReviewedBytes(staging,name,reviewedHashes.get(name))});}
          catch(error){if(!['plan-stale','scan-high','scan-limit'].includes(error.code))throw error;reject(name,error);continue;}
          if(receipt.backup_dir||receipt.pruned_backups.length)backups.push({skill:name,...receipt});
          if(installedDestinationChanged(name,batch.target,expectedDestinations.get(name)[0]))throw staleDestinationPlan(name,'Install destination changed during copying.');
        }
        else{
          result=externalInstall(eligible.map(name=>({
            record:freshByName.get(name),target:batch.target,expectedHash:reviewedHashes.get(name),expectedDestinations:expectedDestinations.get(name)
          })),(names,source)=>runNodeCli('npx',installerArgs(source,names,[batch.target],{batch:true}),
            {encoding:'utf8',timeout:SKILLS_CLI_TIMEOUT_MS,env:installerEnv()}),{reject,batch:true});
        }
      }
    }catch(error){result={status:1,error,stderr:error.message};}
    const code=result.status??1;
    const stale=result.error?.code==='plan-stale';
    const observedModes={};
    for(const name of batch.skills){
      const mode=observedInstall(batch.target,name);
      observedModes[mode]=(observedModes[mode]||0)+1;
    }
    const verified=stale?[]:assessSyncBatch(batch,freshByName);
    const applied=pendingNames.filter(name=>!items.some(item=>item.skill===name)&&verified.find(item=>item.name===name)?.action==='already-installed');
    const missing=pendingNames.filter(name=>!applied.includes(name));
    const outcome={
      type:'sync-batch',target:batch.target,source:batch.source,skills:batch.skills,applied,backups:[...backups,...(result.backups||[])],
      ...(items.length?{items}:{}),
      skipped:stale?[]:assessments.filter(assessment=>assessment.action==='already-installed'||assessment.action==='skip'),
      result:code===0&&!missing.length&&!conflicting.length?'completed':'failed',
      duration_ms:Date.now()-started,observed_modes:observedModes
    };
    if(stale){
      outcome.code='plan-stale';
      outcome.error=result.error.message;
      outcome.hint='Run pitbox sync-all to preview the current destinations.';
    }else if(code!==0)outcome.error='The installer exited before completing verified copies.';
    else if(items.length&&missing.length===items.length)outcome.error='Installation was blocked for the reported Skills.';
    else if(missing.length)outcome.error=`Installer exited 0 but these skills did not match their complete installable bundles: ${missing.join(', ')}`;
    else if(conflicting.length)outcome.error=`${conflicting.map(entry=>entry.name).join(', ')} need existing-copy review before installation`;
    for(const name of stale?batch.skills:pendingNames)opsAppend({command:'sync-all',skill:name,harnesses:[batch.target],result:applied.includes(name)?0:1});
    if(opts.json)return outcome;
    for(const {skill,error} of items)console.error(`${skill}: ${error.code}: ${error.message}\nTIP: ${error.hint}`);
    if(stale)console.error(`plan-stale: ${outcome.error}\nTIP: ${outcome.hint}`);
    else if(outcome.result!=='completed')console.error(`FAIL ${plan[i].label}: ${outcome.error}\nTIP: Review the failed items and preview sync again.`);
    else console.log(`PASS ${plan[i].label} (${outcome.duration_ms} ms; installed modes: ${JSON.stringify(outcome.observed_modes)})`);
    return outcome;
    }catch(error){
      if(error.code!=='plan-stale')throw error;
      if(!opts.json)console.error(`plan-stale: ${error.message}\nTIP: ${error.hint}`);
      return {type:'sync-batch',target:batches[i].target,source:batches[i].source,skills:batches[i].skills,
        applied:[],skipped:[],result:'failed',code:error.code,error:error.message,hint:error.hint};
    }finally{workspaceLock?.release();}
  };
  const run=await runReceiptBatches({
    previous,maxBatches,step,opts,kind:'sync-all',label:'Sync Skills',
    createReceipt:()=>({...newBatchReceipt(plan,fingerprint,requested,selection),scan_items:scanItems}),
    lockMessage:reason=>`Another sync-all run is active (${reason}). Retry after it finishes.`
  });
  const receipt=publicBatchReceipt(run.receipt);
  const actions=receipt.outcomes.filter(Boolean);
  const errors=[...scanErrors,...blocks.values(),...actions.flatMap(a=>a.items?.map(item=>item.error)||[]),
    ...actions.filter(a=>a.result==='failed'&&(!a.items||a.skills.length>a.items.length+a.applied.length+a.skipped.length)).map(a=>a.code==='plan-stale'
    ?{code:a.code,message:a.error,hint:a.hint}
    :batchError('sync-batch-failed',a.error||'The installer did not complete all copies for this target.','Review the failed items and preview sync again.',{source:a.target}))];
  const finalWarnings=[...review.warnings,...actions.flatMap(batch=>batch.skipped.filter(item=>item.action==='skip').map(item=>({type:'install-conflict',message:`${item.name} -> ${batch.target}: ${item.reason}`})))];
  const pending=receipt.plan.length-actions.length;
  const cancelled=run.cancelled||run.interrupted;
  operationErrors(errors);
  operationReceipt(receipt.id,run.interrupted?'cancelled':pending&&!run.cancelled?'partial':undefined);
  const paused=Number.isFinite(maxBatches)&&run.processed>=maxBatches&&pending>0;
  if(opts.json){
    const data={install_targets:installTargets(),run_id:receipt.id,skills:skills.length,batches:batches.length,pending,paused,requested_mode:linkKind,skill_results:syncSkillResults(receipt),items:[...syncItems(receipt,cancelled),...scanItems],...(cancelled&&{cancelled:true})};
    emit(envelope({command:'sync-all',actions,errors,warnings:finalWarnings,data,ok:!cancelled}));
  }else{
    const summary=`${actions.filter(action=>action.result==='completed').length}/${batches.length} batches succeeded, ${actions.filter(action=>action.result==='failed').length} failed, ${scanItems.length} Skill(s) blocked or skipped before installation, ${pending} pending${paused?' (paused by batch limit)':''}`;
    console.log(`Batch ${receipt.id}: ${summary}.`);
    if(!actions.some(action=>action.code==='plan-stale'))console.log(`TIP: Resume: pitbox sync-all --resume ${receipt.id} --yes`);
  }
  if(cancelled)operationCancelledExit();
  else if(errors.length)process.exitCode=1;
  else if(pending&&!paused&&!run.cancelled)process.exitCode=1;
}

const trackedSyncAllCommand=trackOperation(syncAllCommand);
export {trackedSyncAllCommand as syncAllCommand};
