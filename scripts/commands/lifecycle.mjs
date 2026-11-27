import {projectionPlan,refreshProjections} from './registry.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {withWorkspaceRead} from '../lib/concurrency.mjs';
import YAML from 'yaml';
import {assertManifestCurrent,writeManifest} from '../lib/manifest.mjs';
import {DISABLED_PREFIX,SKILL_NAME_PATTERN,actionLock,checkPlanReference,confirm,fail,isLegacyInstallId,isUnusableInstall,opsAppend,planReference,previewOrConfirm,records,report,requireValidWorkspace,root,skill,textPlanLines} from '../lib/cli/core.mjs';
import {bundleHash,readYaml,recordForDir,sha256,validateWorkspace} from '../lib/workspace.mjs';
import {targetScopes as installationScopes,installTargets,assertWritableTarget,directoryIdentity,harnessReadDirs,legacyHarnessDirs,scanTargetInstallations as scanHarnessInstallations,visibleHarnesses} from '../lib/harness-paths.mjs';
import {batchError,batchItem,newBatchReceipt,publicBatchReceipt,readBatchReceipt,rejectedSkillItem,saveBatchReceipt,splitSkillSelection} from '../lib/batch-receipt.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {parseMaxBatches,runReceiptBatches} from './batch-run.mjs';
import {doubleVisibilityWarnings} from '../lib/target-install.mjs';
import {hashFile,readBoundedFile,walkFiles} from '../lib/hashing.mjs';
import {MAX_DEPTH,MAX_FILES} from '../lib/skill-scan.mjs';
import {assertUnlinkedPath} from '../lib/copy-diff.mjs';
import {assertAcceptedFindings,exactScanHash,inspectSkill,scanFields,preserveScanReceipts} from '../lib/scan-state.mjs';
import {sanitizeOriginUrl} from '../lib/input-normalizer.mjs';
import {pathToFileURL} from 'node:url';
import {relPosix,withSafeOrigin} from './ingest.mjs';
import {resolveFolderTargets} from './sync.mjs';
import {validateLabels,tagVocabulary} from '../lib/labels.mjs';
import {assessFolderTarget as assessInstallTarget,installConflictGuidance,observedTargetInstall as observedInstall} from './harness.mjs';

export function activationSourceDigest(dir,{ingestedAt}={}){
  assertUnlinkedPath(dir);
  const files=[];
  walkFiles(dir,(file,entry)=>{
    if(!entry.isFile()||fs.lstatSync(file).nlink!==1)throw new Error('Activation source contains an unsupported file.');
    const digest=ingestedAt&&entry.name==='skill.yaml'
      ?sha256(readBoundedFile(file).replaceAll(ingestedAt,'<ingest-time>'))
      :hashFile(file);
    files.push([path.relative(dir,file),digest]);
  },{maxDepth:MAX_DEPTH,maxFiles:MAX_FILES+1});
  return planReference('activation-source',files.sort(([a],[b])=>a.localeCompare(b)));
}

const activationHint='Choose an Inbox or Off Skill and preview its activation.';
function activationError(code,message,hint=activationHint){
  const diagnostic=batchError(code,message,hint);
  return Object.assign(new Error(diagnostic.message),diagnostic);
}
const staleActivation=()=>activationError('plan-stale','The activation plan changed.','Preview activation again and review the current Skills.');
const isInboxRoot=record=>record.manifest?.lifecycle==='inbox'&&/^skills\/inbox\/[^/]+\/[^/]+$/.test(record.relDir);

function activationPlan(name,rs){
  if(!name)throw activationError('invalid-arguments','Choose a Skill to preview activation.');
  const candidate=rs.find(record=>record.manifest?.name===name);
  if(!candidate)throw activationError('not-found','No registered Skill matches that name.');
  const reenable=candidate.manifest.lifecycle==='active'&&candidate.manifest.enabled===false;
  if(!reenable&&(candidate.manifest.lifecycle!=='inbox'||!/^skills\/(inbox|active)\//.test(candidate.relDir))){
    throw activationError('failed',`${name} cannot be activated from its current state.`);
  }
  const parts=candidate.relDir.split('/');
  if(parts.length!==4&&!reenable)throw activationError('failed','Select the bundle root to activate its nested Skills.');
  const unit=reenable?[candidate]:rs.filter(r=>r.dir===candidate.dir||r.dir.startsWith(candidate.dir+path.sep));
  const destination=reenable?candidate.dir:path.join(root,'skills','active',...parts.slice(2));
  const inPlace=path.resolve(candidate.dir)===path.resolve(destination);
  if(unit.some(r=>r.manifest?.lifecycle!=='inbox'&&!(inPlace&&r.manifest?.lifecycle==='active')))throw activationError('failed','A nested Skill has a conflicting status.');
  if(!inPlace&&fs.lstatSync(destination,{throwIfNoEntry:false}))throw activationError('failed','The active destination already exists.','Review the existing active copy before previewing activation again.');
  let sourceHash;
  try{sourceHash=activationSourceDigest(candidate.dir);}
  catch(error){
    if(error.code==='ENOSPC')throw error;
    if(error.code==='scan-limit')throw activationError('scan-limit',error.message,'Reduce the Skill size or directory depth and preview again.');
    throw activationError('failed','The activation source could not be verified.','Check the Skill files and preview activation again.');
  }
  const destinationIdentity=directoryIdentity(destination);
  const plan={type:'activate',target:name,source:candidate.relDir,destination:relPosix(destination),members:unit.map(r=>r.manifest.name).sort(),...(reenable?{detail:'Turn on without installing',enabled:true}:{}),source_sha256:sourceHash};
  const planRef=planReference('activate',{plan,destinationIdentity});
  return {plan,planRef,unit,candidate,destination,destinationIdentity,inPlace,reenable};
}

function applyActivation(reviewed,warnings,intakeReview){
  const {unit,destination,candidate}=reviewed;
  let committed=false;
  try{
    preserveScanReceipts(unit.map(member=>({...member,afterDir:path.join(destination,path.relative(candidate.dir,member.dir))})),()=>{
      let fresh;
      try{fresh=activationPlan(reviewed.plan.target,records());}
      catch(error){
        if(error.code==='ENOSPC')throw error;
        throw staleActivation();
      }
      if(fresh.planRef!==reviewed.planRef||intakeReview&&(
        fresh.plan.source_sha256!==intakeReview.digest||fresh.candidate.dir!==intakeReview.source||
        fresh.destination!==intakeReview.destination||fresh.destinationIdentity!==intakeReview.destinationIdentity
      ))throw staleActivation();
      const {inPlace,reenable}=fresh;
      const writes=new Map();
      for(const member of fresh.unit){
        if(inPlace&&member.manifest.lifecycle==='active'&&member.dir!==candidate.dir)continue;
        const text=member.manifestText;
        let next=text.replace(/^lifecycle:\s*inbox[ \t]*$/m,'lifecycle: active');
        if(reenable||member.manifest.enabled===false||next===text){
          const manifest=YAML.parseDocument(text);
          manifest.set('lifecycle','active');
          manifest.set('enabled',true);
          next=String(manifest);
        }
        writes.set(member.manifestPath,next);
      }
      const approvals=fresh.unit.toReversed().map(member=>({
        skill:member.manifest.name,dir:path.join(destination,path.relative(candidate.dir,member.dir)),
        reviewed:assertAcceptedFindings(member.dir,member.manifest.name,{manifestWrites:writes,approvalPlan:fresh.planRef})
      }));
      fs.mkdirSync(path.dirname(destination),{recursive:true});
      if((!inPlace&&fs.lstatSync(destination,{throwIfNoEntry:false}))||directoryIdentity(destination)!==fresh.destinationIdentity||
        activationSourceDigest(candidate.dir)!==fresh.plan.source_sha256)throw staleActivation();
      if(!inPlace)fs.renameSync(candidate.dir,destination);
      const written=[];
      try{
        for(const member of fresh.unit){
          const next=writes.get(member.manifestPath);
          if(next===undefined)continue;
          const file=path.join(destination,path.relative(candidate.dir,member.dir),'skill.yaml');
          writeManifest({...member,manifestPath:file},next,undefined,{stamp:false});
          written.push({member,file});
        }
        const result=validateWorkspace(root,records(),{enforceBaseline:false});
        if(result.errors.length)throw new Error(result.errors.join('; '));
        for(const {skill,dir,reviewed} of approvals){
          if(reviewed&&exactScanHash(dir)===reviewed.bytes_digest)opsAppend({command:'activate',skill,result:0,reviewed});
        }
      }catch(error){
        for(const {member,file} of written){
          if(fs.existsSync(file))writeManifest(recordForDir(root,path.dirname(file)),member.manifestText,undefined,{stamp:false});
        }
        if(!inPlace)fs.renameSync(destination,candidate.dir);
        if(error.code==='ENOSPC')throw error;
        throw activationError('failed','Activation was rolled back.','Check workspace validation and preview activation again.');
      }
      committed=true;
    });
  }catch(error){
    if(!committed||error.code==='ENOSPC')throw error;
    warnings.push({type:'scan-stale',message:'The Skill was activated. Run pitbox scan before installing to refresh its scan receipt.'});
  }
  const {plan}=reviewed;
  opsAppend({command:'activate',skill:plan.target,result:0});
  return {type:'activate',target:plan.target,result:'active',enabled:true,members:plan.members};
}

export async function activateCommand(name,opts,intakeReview=null){
  const rs=records();
  requireValidWorkspace(validateWorkspace(root,rs,{enforceBaseline:false}),opts.json);
  if(name&&!SKILL_NAME_PATTERN.test(name))throw activationError('invalid-name','The selected Skill name has an invalid format.');
  let reviewed;
  try{reviewed=activationPlan(name,rs);}
  catch(error){
    if(intakeReview&&error.code!=='ENOSPC')throw staleActivation();
    throw error;
  }
  const {plan,planRef,unit}=reviewed;
  if(!opts.yes){
    report(opts,{command:'activate',plan:[{...plan,...scanFields(inspectSkill(reviewed.candidate.dir,name),{locations:true})},...projectionPlan],data:{plan_ref:planRef}},[`PLAN activate: ${name}: ${plan.source} -> ${plan.destination}`,`Members: ${plan.members.join(', ')}`,...projectionPlan.map(item=>`PLAN projection: ${item.target}`),`Next: pitbox activate ${name} --yes --expect ${planRef}`]);
    return;
  }
  if(!intakeReview&&opts.expect!==planRef)throw staleActivation();
  if(!opts.json&&!await confirm(`Activate ${name} and its ${unit.length-1} nested members?`))return;
  const warnings=[],lock=actionLock();
  let action;
  try{
    action=applyActivation(reviewed,warnings,intakeReview);
    refreshProjections(warnings);
  }catch(error){
    if(intakeReview||error.code!=='scan-high')throw error;
    const diagnostic=batchError(error.code,error.message,error.hint,{skill:name});
    report(opts,{command:'activate',errors:[diagnostic],data:{plan_ref:planRef,items:[batchItem({skill:name},'failed',diagnostic)]}},
      [`${name}: ${diagnostic.code}: ${diagnostic.message}`,`TIP: ${diagnostic.hint}`]);
    process.exitCode=1;
    return;
  }finally{lock.release();}
  const result={command:'activate',warnings,actions:[action],data:{plan_ref:planRef,items:[batchItem({skill:name},'succeeded')]}};
  if(intakeReview)return result;
  report(opts,result,`PASS activated ${name}. Review a separate sync plan before installing.`);
}

export function activateBatchCommand(names,opts){
  const library=opts.library;
  if(library!==undefined&&(names.length||!SKILL_NAME_PATTERN.test(library)))throw activationError('invalid-arguments',
    'Choose Skill names or one valid library ID.','Preview with pitbox activate <name...> or pitbox activate --library <id>.');
  if(opts.yes)return withWorkspaceRead(root,()=>reviewActivationBatch(names,opts));
  return reviewActivationBatch(names,opts);
}

function reviewActivationBatch(names,opts){
  const library=opts.library,rs=records();
  requireValidWorkspace(validateWorkspace(root,rs,{enforceBaseline:false}),opts.json);
  const candidates=new Set(rs.map(record=>record.manifest?.name));
  const selected=library===undefined?[...new Set(names)]:rs.filter(record=>isInboxRoot(record)&&record.manifest.library===library)
    .map(record=>record.manifest.name).sort();
  if(!selected.length)throw activationError('not-found','This library has no Skills to activate.','Check the library ID and choose a library with Skills in Inbox.');
  const entries=selected.map(name=>{
    if(!SKILL_NAME_PATTERN.test(name))return {item:rejectedSkillItem(name,value=>SKILL_NAME_PATTERN.test(value))};
    if(!candidates.has(name)){
      const identity={source:'Selected Skill'};
      return {item:batchItem(identity,'failed',batchError('not-found','No registered Skill matches a selected name.',activationHint,identity))};
    }
    try{return {reviewed:activationPlan(name,rs)};}
    catch(error){
      if(error.code==='ENOSPC')throw error;
      return {item:batchItem({skill:name},'failed',batchError(error.hint?error.code:'failed',
        error.hint?error.message:'The Skill cannot be reviewed for activation.',error.hint||activationHint,{skill:name}))};
    }
  });
  const plan=entries.flatMap(({reviewed})=>reviewed?[reviewed.plan]:[]);
  const receiptPlan=entries.map(({reviewed,item})=>reviewed?.plan||item);
  const planRef=planReference('activate',{library,selection:selected,entries:entries.map(({reviewed,item})=>reviewed?.planRef||item)});
  if(!opts.yes){
    const items=entries.flatMap(({item})=>item?[item]:[]);
    const scope=library===undefined?plan.map(step=>step.target).join(' '):`--library ${library}`;
    report(opts,{command:'activate',plan:[...plan,...(plan.length?projectionPlan:[])],data:{plan_ref:planRef,items}},
      [...plan.map(step=>`PLAN activate: ${step.target}`),...items.map(item=>`${item.error.code}: ${item.error.message} ${item.error.hint}`),
        ...(items.length?['Request the same preview with --json to copy its plan reference.']:scope?[`Next: pitbox activate ${scope} --yes --expect ${planRef}`]:[])]);
    return;
  }
  if(opts.expect!==planRef)throw staleActivation();
  const warnings=[],actions=[];
  const receipt={...newBatchReceipt(receiptPlan,planRef,[],plan.map(step=>step.target)),kind:'activate'};
  saveBatchReceipt(root,receipt);
  for(const [index,{reviewed,item}] of entries.entries()){
    let outcome=item;
    if(reviewed){
      const identity={skill:reviewed.plan.target};
      try{
        actions.push(applyActivation(reviewed,warnings));
        outcome=batchItem(identity,'succeeded');
      }catch(error){
        if(error.code==='ENOSPC')throw error;
        outcome=batchItem(identity,'failed',batchError(error.hint?error.code:'failed',
          error.hint?error.message:'Pitbox could not activate this Skill.',error.hint||activationHint,identity));
      }
    }
    receipt.outcomes[index]=outcome;
    saveBatchReceipt(root,receipt);
  }
  if(actions.length)refreshProjections(warnings);
  const items=publicBatchReceipt(readBatchReceipt(root,receipt.id,'activate')).outcomes;
  const errors=items.flatMap(item=>item.error?[item.error]:[]);
  if(errors.length)process.exitCode=1;
  report(opts,{command:'activate',actions,warnings,errors,data:{plan_ref:planRef,run_id:receipt.id,items}},
    [`Activated ${actions.length} Skills. ${errors.length} need attention.`,
      ...errors.map(error=>`${error.code}: ${error.message} ${error.hint}`),
      ...warnings.map(warning=>batchError('failed',warning.message,activationHint).message)]);
}
export function readYamlSafe(file){
  try{return readYaml(file);}catch{return null;}
}
function deactivationRef(record,plan,installed,requestedHarness){
  const copies=Object.entries(installed).sort(([a],[b])=>a.localeCompare(b)).map(([id,entry])=>{
    let hash=null;
    try{if(entry.realpath)hash=bundleHash(entry.realpath,{raw:true});}catch{hash='unreadable';}
    return {id,kind:entry.kind,realpath:entry.realpath,hash};
  });
  return planReference('deactivate',{name:record.manifest.name,manifest_sha256:record.manifestSha256,content_sha256:record.contentSha256,requested_harness:requestedHarness,plan,copies});
}
export async function deactivateCommand(name,rest,opts){
  return deactivate(name,rest,opts);
}
// Only selected read-only planning supplies an inventory. Public/apply calls
// always reload it, including every step under the batch installation lock.
function deactivate(name,rest,opts,planning){
  if(!name)fail('Usage: pitbox deactivate <name> [--harness <id>] [--yes] [--json]');
  const readOnlyPlanning=!opts.yes&&opts.json&&(opts.batch||opts.planOnly)?planning:null;
  const recordsInWorkspace=readOnlyPlanning?.records||records();
  const validation=readOnlyPlanning?.validation||validateWorkspace(root,recordsInWorkspace,{enforceBaseline:false});
  requireValidWorkspace(validation,opts.json);
  const record=skill(name,recordsInWorkspace),installs=scanHarnessInstallations();
  const installed=installs.get(name)?.perHarness||{};
  const requestedHarness=opts.harness?String(opts.harness).trim():null;
  if(!requestedHarness&&record.manifest.lifecycle!=='active')fail('Only active Skills can be turned off. Use --harness to remove installed copies without changing lifecycle.');
  if(!requestedHarness){
    const copies=recordsInWorkspace.flatMap(other=>{
      const relatedName=other.manifest?.name;
      if(!relatedName||other.dir===record.dir)return [];
      const ancestor=record.dir.startsWith(other.dir+path.sep);
      if(!ancestor&&!other.dir.startsWith(record.dir+path.sep))return [];
      return Object.entries(installs.get(relatedName)?.perHarness||{})
        .filter(([,entry])=>!ancestor||entry.realpath&&fs.existsSync(path.join(entry.realpath,path.relative(other.dir,record.dir),'SKILL.md')))
        .map(([target])=>({name:relatedName,target}));
    });
    if(copies.length){
      const labels=copies.map(copy=>copy.name+' on '+copy.target).join(', ');
      const removals=copies.map(copy=>isLegacyInstallId(copy.target)
        ? 'review manual removal of '+copy.name+' from '+copy.target
        : 'run pitbox deactivate '+copy.name+' --harness '+copy.target);
      throw Object.assign(new Error(name+' cannot be turned off while related copies are installed: '+labels+'.'),{
        code:'nested-copies-present',hint:'Review these removals first: '+removals.join('; ')+'. Then preview deactivation again.'
      });
    }
  }
  const declared=resolveFolderTargets(record,validation);
  const installedTargets=Object.keys(installed).filter(id=>installTargets().some(t=>t.id===id));
  if(!requestedHarness){
    const unrelated=installedTargets.filter(id=>!installTargets().find(t=>t.id===id).visible_to.some(id=>record.manifest.targets?.includes(id)));
    if(unrelated.length)fail(`${name} has same-name installations outside its declared targets (${unrelated.join(', ')}). Review ownership before deactivation; these copies will not be removed.`);
  }
  const requested=requestedHarness?requestedHarness.split(',').map(t=>t.trim()):null;
  const targets=requested?[...new Set(requested.map(t=>t==='codex'?'agents':t))]:[...new Set([...declared,...installedTargets])];
  for(const target of targets){
    assertWritableTarget(target);
    const info=installTargets().find(t=>t.id===target);
    if(!info)fail(`Unknown install target: ${target}`);
    if(!info.visible_to.some(id=>record.manifest.targets?.includes(id)))fail(`${target} is not a declared target for ${name}`);
  }
  const divergent=installedTargets.filter(id=>targets.includes(id)&&assessInstallTarget(record,id,installs).action!=='already-installed');
  if(divergent.length)fail(`${name} has unverifiable or divergent same-name installs.\n${installConflictGuidance(record,divergent,installs,`pitbox deactivate ${name}${requestedHarness?` --harness ${requestedHarness}`:''} --yes`)}`);
  const allScopes=installationScopes(targets);
  if(requestedHarness){
    const omitted=installTargets().filter(t=>!t.linked_to&&!targets.includes(t.id)&&allScopes.some(s=>s.real_destination===directoryIdentity(t.destination)));
    if(requested?.includes('codex')||omitted.length){
      const error=new Error(`${requestedHarness} shares its destination with other targets; review the whole shared group with: pitbox deactivate ${name} --harness agents; or all targets with: pitbox deactivate ${name}`);
      error.code='shared-destination';throw error;
    }
  }
  const scopes=allScopes.filter(scope=>installed[scope.target]);
  const legacy=Object.keys(installed).filter(isLegacyInstallId);
  if(!requestedHarness&&legacy.length)fail(legacyHarnessDirs().filter(([id])=>legacy.includes(id)).map(([,dir])=>`Move or delete ${path.join(dir,name)} yourself after review (Pitbox never moves it), then run pitbox deactivate ${name}`).join('. '));
  const invalid=Object.entries(installed).filter(([id,entry])=>targets.includes(id)&&isUnusableInstall(entry.kind));
  if(invalid.length)fail(`${name} has broken or incomplete installs in ${invalid.map(([id])=>id).join(', ')}. Review them before removal.`);
  const enabledChanged=!requestedHarness&&record.manifest.enabled!==false;
  const directories=[...new Set(scopes.map(scope=>scope.destination))];
  const leftoverPaths=allScopes.map(scope=>scope.destination).map(directory=>path.join(directory,`${DISABLED_PREFIX}${name}`));
  const inspect=location=>{try{return fs.lstatSync(location);}catch(error){if(error.code==='ENOENT')return null;throw error;}};
  if(leftoverPaths.some(location=>inspect(location)))fail(`${name} already has a _disabled- leftover. Review it before deactivation; existing files are never purged blindly.`);
  const plan=[...allScopes.map(scope=>({type:observedInstall(scope.target,name)==='missing'?'already-absent':requestedHarness?'unsync':'deinstall',target:`${name} -> ${scope.target}`,label:scope.label,destination:scope.destination,real_destination:scope.real_destination,shared_with:scope.shared_with,path:path.join(scope.destination,name),leftover_path:path.join(scope.destination,`${DISABLED_PREFIX}${name}`)})),...(enabledChanged?[{type:'lifecycle',target:name,detail:'Turn off after verified removal',enabled:false},...projectionPlan]:[])];
  const warnings=[...(requestedHarness&&record.manifest.lifecycle==='active'&&record.manifest.enabled!==false?[{type:'temporary-unsync',message:'A future sync-all can reinstall this active Skill into the selected harness.'}]:[]),...doubleVisibilityWarnings(name,[],installs,{remove:targets})];
  const touched=new Set(directories.map(directoryIdentity));
  const remainingDirs=Object.values(harnessReadDirs()).flat().filter(dir=>!touched.has(directoryIdentity(dir))&&fs.existsSync(path.join(dir,name,'SKILL.md')));
  const visibility={removed_from:visibleHarnesses(directories),still_visible_to:visibleHarnesses(remainingDirs)};
  const planRef=deactivationRef(record,plan,installed,requestedHarness);
  checkPlanReference(opts,planRef);
  if(opts.json&&!opts.yes&&(opts.batch||opts.planOnly))return {plan,warnings,visibility,plan_ref:planRef};
  const preview={command:'deactivate',plan,warnings,data:{plan_ref:planRef,visibility}};
  const lines=plan.map(action=>`PLAN ${action.type}: ${action.target}${action.label?` (${action.label})`:''}${action.detail?`: ${action.detail}`:''}`);
  lines.push(`After removal, still visible to: ${visibility.still_visible_to.join(', ')||'none'}.`);
  return (async()=>{
  if(!(opts.json&&opts.yes)&&await previewOrConfirm(opts,preview,`Apply ${plan.length} deactivation action(s)?`,lines)!=='apply')return;
  let lock=null,workspaceLock=null;
  try{
    if(!opts.batch)lock=actionLock('sync-runs/install.lock');
    if(!requestedHarness||opts.batch)workspaceLock=actionLock();
    const fresh=deactivate(name,rest,{json:true,planOnly:true,harness:requestedHarness});
    if(fresh.plan_ref!==planRef)throw Object.assign(new Error(`${name}: the deactivation plan changed.`),{
      code:'failed',hint:`Run pitbox deactivate ${name} again to review the current plan.`
    });
  const installedBefore=new Set(scopes.filter(scope=>fs.existsSync(path.join(scope.destination,name))).map(scope=>scope.real_destination));
  // The upstream remover also cleans legacy/canonical paths outside the selected
  // destination. Remove only the reviewed entries; rm unlinks a junction itself.
  for(const scope of scopes){
    assertWritableTarget(scope.target);
    const location=path.join(scope.destination,name);
    if(directoryIdentity(scope.destination)!==scope.real_destination)fail('Removal destination changed; preview again');
    try{fs.rmSync(location,{recursive:true,force:true});}
    catch(error){fail(`Removal failed at ${location}; lifecycle unchanged: ${error.message}`);}
  }
  const remaining=targets.filter(target=>observedInstall(target,name)!=='missing');
  if(remaining.length)fail(`${name} remains in ${remaining.join(', ')}. Lifecycle unchanged.`);
  if(enabledChanged)preserveScanReceipts([record],()=>{
    const manifest=YAML.parseDocument(record.manifestText);
    manifest.set('enabled',false);
    writeManifest(record,String(manifest),undefined,{stamp:false});
  });
  if(enabledChanged)refreshProjections(warnings);
  opsAppend({command:requestedHarness?'unsync':'deactivate',skill:name,harnesses:targets,result:0});
  const actions=[...scopes.map(scope=>({type:requestedHarness?'unsync':'deinstall',target:`${name} -> ${scope.target}`,result:installedBefore.has(scope.real_destination)?'removed':'already-absent'})),...(enabledChanged?[{type:'lifecycle',target:name,result:'off',enabled:false}]:[])];
  const data={skill:name,affectedHarnesses:targets,lifecycleChanged:false,...(!requestedHarness?{enabled:false,enabledChanged}:{})};
  if(opts.batch)return {actions,warnings,data};
  report(opts,
    {command:'deactivate',actions,warnings,data},
    `PASS ${requestedHarness?'unsynced':'deactivated'} ${name}: ${actions.length} action(s).`
  );
  }finally{lock?.release();workspaceLock?.release();}
  })();
}
function deactivationItems(results){
  return results.map(({name,result,diagnostic})=>{
    if(result==='completed')return batchItem({skill:name},'succeeded');
    const failed=result==='failed';
    const error=diagnostic||batchError('deactivation-failed',
      failed?'Pitbox could not finish removing this Skill.':
        result==='not-attempted'?'This Skill has not been attempted.':'This Skill needs review before removal.',
      'Preview removal again and review the current copy and target.',{skill:name});
    return batchItem({skill:name},failed?'failed':'skipped',error);
  });
}
export async function deactivateSelectedCommand(opts){
  if(opts.status){
    if(opts.skills||opts.resume||opts.expect||opts.maxBatches||opts.harness)fail('--status cannot be combined with selection or execution options');
    const receipt=publicBatchReceipt(readBatchReceipt(root,opts.status,'deactivate-selected',{status:true}));
    const skillResults=receipt.selection.map((name,i)=>receipt.outcomes[i]||{name,result:'not-attempted'});
    report(opts,{command:'deactivate-selected status',data:Object.assign(receipt,{completed:receipt.outcomes.filter(o=>o?.result==='completed').length,skill_results:skillResults,items:[...deactivationItems(skillResults),...(receipt.selection_items||[])]})},JSON.stringify(receipt,null,2));
    return;
  }
  const max=parseMaxBatches(opts.maxBatches);
  const previous=opts.resume?readBatchReceipt(root,opts.resume,'deactivate-selected'):null;
  const harness=opts.harness||previous?.harness||null;
  if(harness)for(const target of String(harness).split(',').map(target=>target.trim()))assertWritableTarget(target==='codex'?'agents':target);
  if(previous&&opts.harness&&opts.harness!==previous.harness)fail('Resume target differs from saved batch');
  const input=opts.skills!==undefined?String(opts.skills).split(',').map(s=>s.trim()):null;
  if(!input&&!previous)fail('--skills requires unique governed names');
  const rs=records(),v=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(v,opts.json);
  const selected=input?splitSkillSelection(input,rs,name=>SKILL_NAME_PATTERN.test(name)):null;
  const names=selected?.accepted??previous.selection;
  const rejected=selected?.rejected??previous?.selection_items??[];
  const selectionErrors=rejected.map(item=>item.error);
  if(new Set(names).size!==names.length)fail('--skills requires unique governed names');
  if(previous&&input&&(JSON.stringify(names)!==JSON.stringify(previous.selection)||
    JSON.stringify(rejected)!==JSON.stringify(previous.selection_items||[])))fail('Resume selection differs from saved batch');
  if(!names.length){
    process.exitCode=1;
    report(opts,{command:'deactivate-selected',errors:selectionErrors,data:{items:rejected}},selectionErrors.map(error=>error.message));
    return;
  }
  const chosen=names.map(name=>skill(name,rs));
  const notActive=chosen.filter((rec,i)=>rec.manifest.lifecycle!=='active'&&previous?.outcomes[i]?.result!=='completed');
  if(!harness&&notActive.length)fail(`Only active Skills can be turned off. Not active: ${notActive.map(rec=>rec.manifest.name).join(', ')}. Use --harness to remove installed copies without changing lifecycle.`);
  for(const rec of chosen)if(chosen.some(other=>other!==rec&&rec.dir.startsWith(other.dir+path.sep)))fail(`Selection overlaps a bundle root: ${rec.manifest.name}`);
  const plans=[];
  for(const rec of chosen){
    if(previous?.outcomes[plans.length]?.result==='completed'){plans.push(previous.plan[plans.length]);continue;}
    try{
      const preview=await deactivate(rec.manifest.name,[],{json:true,batch:true,harness},{records:rs,validation:v});
      plans.push({name:rec.manifest.name,manifest_sha256:rec.manifestSha256,steps:preview.plan,warnings:preview.warnings,plan_ref:preview.plan_ref});
    }catch(error){
      if(error.code==='nested-copies-present')throw error;
      plans.push({name:rec.manifest.name,manifest_sha256:rec.manifestSha256,steps:[],skip_reason:String(error.message)});
    }
  }
  const fingerprint=sha256(JSON.stringify(rejected.length?[plans,rejected]:plans));
  if(previous&&previous.fingerprint!==fingerprint)fail('Deactivation plan changed since saved receipt; preview a new selection');
  if(!opts.yes){
    const skipWarnings=p=>p.skip_reason?[{type:'deactivation-skip',message:`${p.name}: ${p.skip_reason}`}]:[];
    const warnings=plans.flatMap(p=>[...(p.warnings||[]),...skipWarnings(p)]);
    const data={plan_ref:fingerprint,selection:names,resume_id:previous?.id||null,items:rejected};
    if(selectionErrors.length)process.exitCode=1;
    const preview={command:'deactivate-selected',errors:selectionErrors,plan:plans.map(p=>({type:p.skip_reason?'skip':'deactivate',target:p.name,reason:p.skip_reason,steps:p.steps,detail:p.skip_reason||p.steps.map(step=>step.type+' '+step.target).join('; ')})),warnings,data};
    report(opts,{...preview,plan:plans},textPlanLines(preview));
    return;
  }
  if(!previous&&opts.expect!==fingerprint)fail('Deactivation plan changed or --expect missing; preview again');
  if(!opts.json&&!await confirm(`Deactivate ${names.length} selected Skills?`))return;
  const step=async i=>{
    const name=names[i];
    if(plans[i].skip_reason)return {name,result:'skipped',reason:plans[i].skip_reason};
    try{
      const result=await deactivateCommand(name,[],{yes:true,json:true,batch:true,harness,expect:plans[i].plan_ref});
      return {name,result:'completed',actions:result.actions,warnings:result.warnings};
    }catch(error){
      if(error.code==='nested-copies-present')throw error;
      const stale=error.code==='plan-stale'||String(error.message).startsWith('Plan changed');
      const diagnostic=batchError(stale?'plan-stale':'deactivation-failed',
        stale?'The reviewed removal plan changed.':'Pitbox could not finish removing this Skill.',
        'Preview removal again and review the current copy and target.',{skill:name});
      return {name,result:'failed',error:diagnostic.message,diagnostic};
    }
  };
  const run=await runReceiptBatches({
    previous,maxBatches:max,step,
    createReceipt:()=>({...newBatchReceipt(plans,fingerprint,[],names),kind:'deactivate-selected',harness,...(rejected.length?{selection_items:rejected}:{})}),
    lockMessage:reason=>`Another sync-all run is active (${reason})`
  });
  const receipt=publicBatchReceipt(run.receipt);
  const outcomes=receipt.outcomes.filter(Boolean);
  const warnings=outcomes.flatMap(o=>o.warnings||[]);
  const skillResults=names.map((name,i)=>receipt.outcomes[i]||{name,result:'not-attempted'});
  const items=[...deactivationItems(skillResults),...rejected];
  const errors=items.filter(item=>item.status==='failed').map(item=>item.error);
  if(opts.json){
    const data={run_id:receipt.id,pending:receipt.plan.length-outcomes.length,selection:names,skill_results:skillResults,items};
    emit(envelope({command:'deactivate-selected',actions:outcomes,errors,warnings,data}));
  }else console.log(`Deactivation ${receipt.id}: ${outcomes.length} attempted, ${errors.length} failed.`);
  if(errors.length||run.interrupted)process.exitCode=1;
}
export function provenanceList(opts){
  const rs=records();
  const rows=[];
  for(const r of rs.filter(r=>r.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name))){
    const pm=r.manifest.provenance_meta||{};
    const layer=pm.layer||'',origin=pm.origin||'',handle=pm.author_handle||'';
    const untagged=!layer&&!origin;
    if(opts.untagged&&!untagged)continue;
    if(opts.layer&&layer!==opts.layer)continue;
    if(opts.origin&&origin!==opts.origin)continue;
    if(opts.handle&&handle!==opts.handle)continue;
    rows.push(r);
  }
  if(opts.json){emit(envelope({command:'provenance list',data:{skills:rows.map(record=>({name:record.manifest.name,author:record.manifest.author,provenance:record.manifest.provenance_meta||{}}))}}));return;}
  for(const r of rows){
    const pm=r.manifest.provenance_meta||{};
    console.log(`${r.manifest.name.padEnd(44)} ${(pm.layer||'-').padEnd(10)} ${(pm.origin||'-').padEnd(14)} ${(pm.author_handle||'-').padEnd(10)} ${r.manifest.author||'-'}`);
  }
  console.log(`\n${rows.length} skill(s)${opts.untagged?' (untagged only)':''}`);
}
function normalizeLabels(values,vocabulary){
  try{return validateLabels(values,vocabulary);}catch(error){fail(error.message);}
}
// --labels-map '{"skill-a":["x"],"skill-b":[]}' sets each listed Skill's tags in one reviewed plan.
function parseLabelsMap(value,vocabulary){
  let map;
  try{map=JSON.parse(String(value));}catch{fail('--labels-map needs a JSON object of Skill name to tag list.');}
  if(!map||typeof map!=='object'||Array.isArray(map)||!Object.keys(map).length||Object.values(map).some(labels=>!Array.isArray(labels)))fail('--labels-map needs a JSON object of Skill name to tag list.');
  if(Object.keys(map).length>500)fail('--labels-map accepts at most 500 Skills per plan.');
  return Object.fromEntries(Object.entries(map).map(([name,labels])=>{
    const normalized=normalizeLabels(labels,vocabulary);
    vocabulary.push(...normalized.map(label=>({label,count:0})));
    return [name,normalized];
  }));
}
export async function provenanceSet(argsRest,opts){
  if(opts.publication!==undefined&&!opts.json&&!opts.yes)fail('--publication needs a --json preview, then --yes --expect <plan_ref>');
  const allRecords=records();
  const vocabulary=tagVocabulary(allRecords.filter(record=>record.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name)).map(record=>({labels:record.manifest.provenance_meta?.labels||[]})));
  const labelsMap=opts.labelsMap!==undefined?parseLabelsMap(opts.labelsMap,vocabulary):null;
  if(labelsMap&&opts.labels!==undefined)fail('Use either --labels or --labels-map, not both.');
  const scopeCount=[Boolean(argsRest[0]),Boolean(opts.all),Boolean(opts.library),Boolean(opts.group),Boolean(labelsMap)].filter(Boolean).length;
  if(scopeCount!==1)fail('Choose exactly one provenance scope: a name, --all, --library, --group or --labels-map.');
  const selected=argsRest[0]|| (opts.all?'--all':opts.library?'--library':opts.group?'--group':labelsMap?'--labels-map':null);
  if(!selected)fail('Usage: pitbox provenance set <name|--all|--library L|--group P> [--layer L] [--labels a,b]');
  requireValidWorkspace(validateWorkspace(root,allRecords,{enforceBaseline:false}),opts.json);
  const chosen=labelsMap?Object.keys(labelsMap).map(name=>skill(name,allRecords))
    :selected==='--all'?allRecords.filter(record=>record.manifest?.name)
    :opts.library?allRecords.filter(record=>record.manifest?.library===opts.library)
      :opts.group?allRecords.filter(record=>record.manifest?.name?.startsWith(opts.group))
        :[skill(selected,allRecords)];
  if(!chosen.length)fail('no matching skills');
  const names={layer:'layer',origin:'origin',tool:'origin_tool',handle:'author_handle',url:'origin_url',ref:'origin_ref',labels:'labels',custom:'custom'};
  const updates=Object.entries(opts).filter(([key])=>key in names||key==='publication')
    .map(([key,value])=>{
      if(key!=='url')return [key,value];
      const source=sanitizeOriginUrl(value,{allowLocalPath:true});
      return [key,/[?#]/.test(source)?pathToFileURL(source).href:source];
    });
  if(!updates.length&&!labelsMap)fail('Provide at least one provenance field to update.');
  if(opts.layer&&!['internal','external','official'].includes(opts.layer))fail(`Invalid layer: ${opts.layer}`);
  if(opts.publication!==undefined&&!['private','eligible','published'].includes(opts.publication))fail('Invalid publication: choose private, eligible or published');
  if(opts.custom&&!/^[a-z][a-z0-9_-]*=/.test(opts.custom))fail('Custom metadata requires a key=value pair with a safe key.');
  const prepared=chosen.map(record=>{
    const original=fs.readFileSync(record.manifestPath,'utf8');
    const manifest=YAML.parse(original);
    if(!manifest||manifest.name!==record.manifest.name)fail(`Cannot update invalid manifest: ${record.relDir}`);
    const provenance={...(manifest.provenance_meta||{})};
    for(const [key,value] of updates){
      if(key==='publication'){manifest.publication=value;continue;}
      if(key==='labels'){provenance.labels=normalizeLabels(String(value).split(','),vocabulary);continue;}
      if(key==='custom'){
        const separator=value.indexOf('=');
        provenance.custom={...(provenance.custom||{}),[value.slice(0,separator)]:value.slice(separator+1)};
        continue;
      }
      provenance[names[key]]=value;
    }
    if(labelsMap)provenance.labels=labelsMap[record.manifest.name];
    manifest.provenance_meta=provenance;
    return {record,original,next:YAML.stringify(withSafeOrigin(manifest),{sortMapEntries:true,lineWidth:0})};
  });
  const changedFields=Object.fromEntries(updates);
  if(opts.labels!==undefined)changedFields.labels=normalizeLabels(String(opts.labels).split(','),vocabulary).join(',');
  const plan=[...prepared.map(({record})=>({type:'provenance',target:record.manifest.name,fields:labelsMap?{labels:labelsMap[record.manifest.name]}:changedFields})),...projectionPlan];
  const planRef=planReference('provenance set',{plan,originals:prepared.map(entry=>sha256(entry.original))});
  checkPlanReference(opts,planRef);
  if(opts.publication!==undefined&&opts.yes&&opts.expect!==planRef)fail('Plan changed or --expect missing; request a fresh JSON preview');
  const warnings=chosen.length>50?[{type:'bulk',message:`${chosen.length} skills affected`}]:[];
  const intro=`Will update ${chosen.length} manifest(s): ${labelsMap?'tags per Skill':JSON.stringify(changedFields)}`;
  if(await previewOrConfirm(opts,{command:'provenance set',plan,warnings,data:{plan_ref:planRef}},'Apply provenance updates?',[intro])!=='apply')return;
  const backups=path.join(root,'private','local');fs.mkdirSync(backups,{recursive:true});
  const backupDirectory=fs.mkdtempSync(path.join(backups,'provenance-'));
  const lock=actionLock();
  let preserveBackup=false;
  try{
    for(const [index,entry] of prepared.entries())fs.writeFileSync(path.join(backupDirectory,`${index}.yaml`),entry.original);
    const applied=[];
    try{
      preserveScanReceipts(chosen,()=>{
        for(const entry of prepared)assertManifestCurrent(entry.record);
        for(const entry of prepared){writeManifest(entry.record,YAML.parse(entry.next));applied.push(entry);}
        const validation=validateWorkspace(root,records(),{enforceBaseline:false});
        if(validation.errors.length)throw new Error(validation.errors.join('; '));
      });
    }catch(error){
      const failed=[];
      for(const entry of applied.reverse())try{writeManifest(recordForDir(root,entry.record.dir),entry.original,undefined,{stamp:false});}catch(restoreError){failed.push(`${entry.record.manifest.name}: ${restoreError.message}`);}
      if(failed.length){preserveBackup=true;throw new Error(`Provenance update failed; backups preserved at ${backupDirectory}: ${failed.join('; ')}`,{cause:error});}
      throw error;
    }
    const projections=refreshProjections(warnings);
    opsAppend({command:'provenance set',skill:selected,harnesses:[],result:0});
    report(opts,
      {command:'provenance set',actions:[...plan.filter(entry=>entry.type!=='projection').map(entry=>({...entry,result:'updated'})),...projections.actions],warnings,data:{updated:prepared.length}},
      `PASS updated ${prepared.length} manifest(s).`
    );
  }finally{lock.release();if(!preserveBackup)fs.rmSync(backupDirectory,{recursive:true,force:true});}
}
