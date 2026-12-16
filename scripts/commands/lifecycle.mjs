import {operationCancelledExit,operationErrors,operationReceipt,operationShouldStop,operationSkipped,operationStep,trackOperation} from '../lib/operations.mjs';
import {projectionPlan,refreshProjections} from './registry.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {removePath} from '../lib/fs-safe.mjs';
import {renameWithRetry} from '../lib/concurrency.mjs';
import {saveBackup} from '../lib/safe-delete.mjs';
import {setImmediate} from 'node:timers/promises';
import YAML from 'yaml';
import {upgradeManifest} from '../lib/legacy-manifest.mjs';
import {assertManifestCurrent,writeManifest} from '../lib/manifest.mjs';
import {beginOperation,nowIso,DISABLED_PREFIX,SKILL_NAME_PATTERN,actionLock,checkPlanReference,confirm,fail,isLegacyInstallId,isUnusableInstall,opsAppend,planReference,previewOrConfirm,records,report,requireValidWorkspace,root,skill,textPlanLines} from '../lib/cli/core.mjs';
import {
  bundleHash,loadWorkspace,readYaml,recordForDir,sha256,validateWorkspace
} from '../lib/workspace.mjs';
import {unsupportedTarget,targetScopes as installationScopes,installTargets,assertWritableTarget,directoryIdentity,harnessReadDirs,legacyHarnessDirs,scanTargetInstallations as scanHarnessInstallations,visibleHarnesses} from '../lib/harness-paths.mjs';
import {
  activationReceiptResult,activationInstallNote,activationSuggestions as sharedActivationSuggestions,batchError,batchItem,formatActivationReceipt,newBatchReceipt,
  notRunActivation,publicBatchReceipt,readBatchReceipt,rejectedSkillItem,saveBatchReceipt,splitSkillSelection
} from '../lib/batch-receipt.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {parseMaxBatches,runReceiptBatches} from './batch-run.mjs';
import {uninstallTarget} from '../lib/install-source.mjs';
import {doubleVisibilityWarnings,installRestoreStep} from '../lib/target-install.mjs';
import {hashFile,readBoundedFile,walkFiles} from '../lib/hashing.mjs';
import {MAX_DEPTH,MAX_FILES} from '../lib/skill-scan.mjs';
import {assertUnlinkedPath} from '../lib/copy-diff.mjs';
import {assertAcceptedFindings,exactScanHash,inspectSkill,scanFields,preserveScanReceipts} from '../lib/scan-state.mjs';
import {isWithheldFinding,withheldFindingLocation,withheldFindingNote} from '../lib/scan-report.mjs';
import {sanitizeOriginUrl} from '../lib/input-normalizer.mjs';
import {sourceOf,sourceSelector} from '../lib/source-id.mjs';
import {pathToFileURL} from 'node:url';
import {relPosix,withSafeOrigin} from './ingest.mjs';
import {resolveFolderTargets} from './sync.mjs';
import {validateLabels,tagVocabulary} from '../lib/labels.mjs';
import {jsonErrorIndex,readLabelsMapFile} from '../lib/labels-map-file.mjs';
import {countOf,isSkillName} from '../lib/skill-name.mjs';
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

export function activeDestination(source){
  return path.join(root,'skills','active',...relPosix(source).split('/').slice(2));
}

function activationPlan(name,rs,candidate=rs.find(record=>record.manifest?.name===name)){
  if(!name)throw activationError('invalid-arguments','Choose a Skill to preview activation.');
  if(!candidate)throw activationError('not-found','No registered Skill matches that name.');
  const reenable=candidate.manifest.lifecycle==='active'&&candidate.manifest.enabled===false;
  if(!reenable&&(candidate.manifest.lifecycle!=='inbox'||!/^skills\/(inbox|active)\//.test(candidate.relDir))){
    throw activationError('failed',`${name} cannot be activated from its current state.`);
  }
  const parts=candidate.relDir.split('/');
  if(parts.length!==4&&!reenable){
    // Bundle members activate with their root; name the root so CLI, MCP and UI can offer it directly.
    const rootDir=parts.slice(0,4).join('/');
    const bundle=rs.find(record=>record.relDir===rootDir)?.manifest?.name;
    if(!bundle)throw activationError('failed','Select the bundle root to activate its nested Skills.');
    const size=rs.filter(record=>record.relDir===rootDir||record.relDir.startsWith(rootDir+'/')).length;
    throw Object.assign(activationError('bundle-member',`${name} is part of the bundle ${bundle}; a bundle activates as a whole.`,
      `Activate ${bundle} to activate all ${size} Skills of the bundle together.`),{bundle_root:bundle,bundle_size:size});
  }
  const unit=reenable?[candidate]:rs.filter(r=>r.dir===candidate.dir||r.dir.startsWith(candidate.dir+path.sep));
  const destination=reenable?candidate.dir:activeDestination(candidate.dir);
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

function applyActivation(reviewed,warnings,intakeReview,workspaceRecords){
  const {unit,destination,candidate}=reviewed;
  let committed=false;
  try{
    preserveScanReceipts(unit.map(member=>({...member,afterDir:path.join(destination,path.relative(candidate.dir,member.dir))})),()=>{
      let fresh;
      try{
        fresh=workspaceRecords?reviewed:activationPlan(reviewed.plan.target,records());
        if(workspaceRecords&&activationSourceDigest(candidate.dir)!==reviewed.plan.source_sha256)throw staleActivation();
      }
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
        writes.set(member.manifestPath,upgradeManifest(next));
      }
      const approvals=fresh.unit.toReversed().map(member=>({
        skill:member.manifest.name,dir:path.join(destination,path.relative(candidate.dir,member.dir)),
        reviewed:assertAcceptedFindings(member.dir,member.manifest.name,{manifestWrites:writes,manifestPath:member.manifestPath,approvalPlan:reviewed.approvalPlan??fresh.planRef,acceptAt:reviewed.acceptAt})
      }));
      fs.mkdirSync(path.dirname(destination),{recursive:true});
      if((!inPlace&&fs.lstatSync(destination,{throwIfNoEntry:false}))||directoryIdentity(destination)!==fresh.destinationIdentity||
        activationSourceDigest(candidate.dir)!==fresh.plan.source_sha256)throw staleActivation();
      if(!inPlace)renameWithRetry(candidate.dir,destination);
      const written=[];
      try{
        for(const member of fresh.unit){
          const next=writes.get(member.manifestPath);
          if(next===undefined)continue;
          const file=path.join(destination,path.relative(candidate.dir,member.dir),'skill.yaml');
          writeManifest({...member,manifestPath:file},next,undefined,{stamp:false});
          written.push({member,file});
        }
        const affected=workspaceRecords&&fresh.unit.map(member=>recordForDir(root,
          path.join(destination,path.relative(candidate.dir,member.dir)),{withBundleHashes:false}));
        const result=validateWorkspace(root,affected||records(),{enforceBaseline:false,checkDependencies:!affected});
        if(result.errors.length)throw new Error(result.errors.join('; '));
        for(const {skill,dir,reviewed} of approvals){
          if(reviewed&&exactScanHash(dir)===reviewed.bytes_digest)opsAppend({command:'activate',skill,result:0,reviewed});
        }
      }catch(error){
        for(const {member,file} of written){
          if(fs.existsSync(file))
            writeManifest(recordForDir(root,path.dirname(file)),member.manifestText,undefined,{stamp:false,restore:true});
        }
        if(!inPlace)renameWithRetry(destination,candidate.dir);
        if(error.code==='ENOSPC'||workspaceRecords&&!error.hint)throw error;
        throw activationError('failed','Activation was rolled back.','Check workspace validation and preview activation again.');
      }
      committed=true;
    },workspaceRecords);
  }catch(error){
    if(!committed||error.code==='ENOSPC')throw error;
    warnings.push({type:'scan-stale',message:'The Skill was activated. Run pitbox scan before installing to refresh its scan receipt.'});
  }
  const {plan}=reviewed;
  opsAppend({command:'activate',skill:plan.target,result:0});
  return {type:'activate',target:plan.target,result:'active',enabled:true,members:plan.members};
}

// Intake already holds the workspace action lock and reviewed this destination.
export function activateStagedUnit(name,rs,destinationIdentity,warnings){
  const reviewed=activationPlan(name,rs);
  if(reviewed.destinationIdentity!==destinationIdentity)throw staleActivation();
  return applyActivation(reviewed,warnings,null,rs);
}

function activationItemLine({skill,source,error}){
  return `${skill??source}: ${error.message} ${error.hint}`;
}

function highActivationDiagnostic(name,error){
  return batchError('scan-high','High findings lack approval for these files.',
    `Review with pitbox scan ${error.skill??name}. Resolve the findings, or ask the owner. `
      +`On yes, run pitbox activate ${name} --accept-findings and preview again.`,{skill:name});
}

function reviewActivationFindings(reviewed){
  for(const member of reviewed.unit.toReversed()){
    assertAcceptedFindings(member.dir,member.manifest.name);
  }
  if(activationSourceDigest(reviewed.candidate.dir)!==reviewed.plan.source_sha256)throw staleActivation();
}

function activationInjectionFindings(skill,findings=[]){
  return findings.filter(isWithheldFinding)
    .map(({file,line,rule,severity})=>({type:'scan-finding',skill,file,line,rule,severity,
      note:withheldFindingNote,message:withheldFindingLocation({file,line,rule})}));
}

function activationSuggestions(result){
  const commands=sharedActivationSuggestions(root,result);
  return commands.length?['Preview installing this Skill in one folder:',...commands.map(command=>'  '+command)]:[];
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
    try{reviewActivationFindings(reviewed);}
    catch(error){
      if(error.code!=='scan-high')throw error;
      const item=batchItem({skill:name},'skipped',highActivationDiagnostic(name,error));
      const warnings=activationInjectionFindings(error.skill??name,error.findings);
      report(opts,{command:'activate',warnings,data:{plan_ref:planRef,items:[item]}},
        [...warnings.map(warning=>warning.message),activationItemLine(item)]);
      return;
    }
    const scan=scanFields(inspectSkill(reviewed.candidate.dir,name),{locations:true});
    const warnings=activationInjectionFindings(name,scan.scan.findings);
    report(opts,{command:'activate',warnings,plan:[{...plan,...scan},...projectionPlan],data:{plan_ref:planRef}},
      [`PLAN activate: ${name}: ${plan.source} -> ${plan.destination}`,`Members: ${plan.members.join(', ')}`,
        ...warnings.map(warning=>warning.message),...projectionPlan.map(item=>`PLAN projection: ${item.target}`),
        `Next: pitbox activate ${name} --yes --expect ${planRef}`]);
    return;
  }
  if(!intakeReview&&opts.expect!==planRef)throw staleActivation();
  if(!opts.json&&!await confirm(`Activate ${name} and its ${unit.length-1} nested members?`))return;
  if(!intakeReview&&!reviewed.reenable)return applyActivationBatch([name],opts,{single:true});
  const warnings=[],lock=actionLock();
  let action;
  try{
    action=applyActivation(reviewed,warnings,intakeReview);
    refreshProjections(warnings);
  }catch(error){
    if(intakeReview||error.code!=='scan-high')throw error;
    const diagnostic=highActivationDiagnostic(name,error);
    const item=batchItem({skill:name},'failed',diagnostic);
    warnings.push(...activationInjectionFindings(error.skill??name,error.findings));
    report(opts,{command:'activate',warnings,errors:[diagnostic],data:{plan_ref:planRef,items:[item]}},
      [...warnings.map(warning=>warning.message),activationItemLine(item)]);
    process.exitCode=1;
    return;
  }finally{lock.release();}
  const result={command:'activate',warnings,actions:[action],data:{plan_ref:planRef,items:[batchItem({skill:name},'succeeded')]}};
  if(intakeReview)return result;
  result.data.note=activationInstallNote(result.actions);
  const suggestions=activationSuggestions(result);
  report(opts,result,[`PASS activated ${name}.`,result.data.note,...suggestions]);
}

async function activateBatchCommand(names,opts){
  if(opts.source!==undefined){
    if(names.length||opts.cleanInbox)throw activationError('invalid-arguments',
      'Choose one activation scope: names, --source or --clean-inbox.','Usage: pitbox activate <name...> | --source <id> | --clean-inbox');
    opts={...opts,source:sourceSelector(opts.source)};
  }
  if(opts.cleanInbox&&names.length)throw activationError('invalid-arguments',
    'Use --clean-inbox without names.');
  if(opts.acceptFindings&&(opts.cleanInbox||opts.source!==undefined))throw activationError('invalid-arguments',
    'Accept findings only for Skills you name and review.','Usage: pitbox activate <name...> --accept-findings');
  if(!opts.cleanInbox&&!opts['selection-stdin']&&opts.source===undefined&&names.length<=1&&!opts.acceptFindings)return activateCommand(names[0],opts);
  if(!opts.yes)return reviewActivationBatch(names,opts);
  return applyActivationBatch(names,opts);
}

async function applyActivationBatch(names,opts,{single=false}={}){
  const supervised=typeof process.send==='function';
  let cancelled=false;
  const cancel=message=>{if(message==='cancel-activation')cancelled=true;};
  if(supervised)process.on('message',cancel);
  let lock,receipt;
  try{
    lock=actionLock('ui-actions.lock',{structured:true});
    const shouldStop=supervised?()=>cancelled||(!process.connected&&process.env.PITBOX_UI_BRIDGE!=='1'):undefined;
    receipt=await reviewActivationBatch(names,opts,{shouldStop,single,lock});
  }finally{
    process.off('message',cancel);
    lock?.release();
  }
  const result=formatActivationReceipt(receipt);
  const suggestions=activationSuggestions(result);
  const {actions,errors}=result;
  const items=result.data.items.filter(item=>item.error);
  const skipped=items.filter(item=>item.status==='skipped').length;
  const highSkipped=items.filter(item=>item.status==='skipped'&&item.error.code==='scan-high').length;
  const failed=items.length-skipped;
  const failures=errors.filter(error=>error.code!=='not-run');
  const refused=!actions.length&&skipped>0;
  operationErrors(failures);
  operationSkipped(result.data.items.filter(item=>item.status==='skipped'&&item.error?.code!=='not-run').map(item=>item.skill));
  if(receipt.cancelled)operationCancelledExit();
  else if(errors.length||refused)process.exitCode=1;
  const headline=[
    `Activated ${actions.length} ${actions.length===1?'Skill':'Skills'}`,
    ...(highSkipped?[`${highSkipped} skipped (High findings)`]:[]),
    ...(skipped>highSkipped?[`${skipped-highSkipped} skipped`]:[]),
    ...(failed?[`${failed} failed`]:[])
  ].join(', ')+'.';
  const lines=single
    ?[actions.length?`PASS activated ${names[0]}.`:headline,`Activation receipt ${receipt.id}`]
    :[headline];
  report(opts,{...result,command:'activate',ok:!receipt.cancelled&&!refused},[...lines,...items.map(activationItemLine),
    ...(opts.cleanInbox&&highSkipped?[`See pitbox activate --status ${receipt.id}.`]:[]),
    ...result.warnings.map(warning=>warning.message),...(result.data.note?[result.data.note]:[]),...suggestions]);
}

export function activationStatus(opts){
  const result=activationReceiptResult(root,opts.status);
  const suggestions=activationSuggestions(result);
  report(opts,{...result,command:'activate status',errors:[]},[`Activation receipt ${result.data.run_id}${result.data.pending?' (applying)':''}`,
    ...result.data.items.map(item=>item.error?activationItemLine(item):`${item.skill}: ${item.status}`),
    ...(result.data.note?[result.data.note]:[]),...suggestions]);
}

function* activationChunks(items){
  const size=100;
  for(let offset=0;offset<items.length;offset+=size)yield {offset,items:items.slice(offset,offset+size)};
}

async function reviewActivationBatch(names,opts,{shouldStop,single=false,lock}={}){
  const {source}=opts,rs=loadWorkspace(root,{withBundleHashes:false});
  const validation=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(validation,opts.json);
  const inScope=record=>opts.cleanInbox||sourceOf(record).source_id===source;
  const selected=!opts.cleanInbox&&source===undefined?[...new Set(names)]:rs.filter(record=>isInboxRoot(record)&&inScope(record))
    .map(record=>record.manifest.name).sort();
  if(!selected.length&&opts.cleanInbox)throw activationError('not-found','Inbox is empty','Add a Skill to Inbox and preview activation again.');
  if(!selected.length&&source!==undefined)throw activationError('not-found','This Source has no Skills in the Inbox.',
    'Check the source_id in pitbox inbox --json, or add the Source first. Usage: pitbox add <source>');
  if(!selected.length)throw activationError('not-found','Name at least one Skill.',
    'Usage: pitbox activate <name...> | --source <id> | --clean-inbox');
  const injectionWarnings=[];
  const reviewName=name=>{
    if(!SKILL_NAME_PATTERN.test(name))return {item:rejectedSkillItem(name,value=>SKILL_NAME_PATTERN.test(value))};
    const candidate=validation.byName.get(name);
    if(!candidate){
      const identity={skill:name};
      return {item:batchItem(identity,'failed',batchError('not-found','No registered Skill matches this name.',activationHint,identity))};
    }
    try{
      const reviewed=activationPlan(name,rs,candidate);
      if(!single){
        try{reviewActivationFindings(reviewed);}
        catch(error){
          if(error.code!=='scan-high')throw error;
          if(!opts.acceptFindings){
            injectionWarnings.push(...activationInjectionFindings(error.skill??name,error.findings));
            throw error;
          }
          // The owner accepts exactly these findings; plan_ref binds them through the reviewed source digest.
          const {scan}=scanFields(inspectSkill(reviewed.candidate.dir,name),{locations:true});
          return {reviewed:{...reviewed,accept:true,plan:{...reviewed.plan,accept_findings:true,
            scan:{summary:scan.summary,findings:scan.findings.filter(finding=>finding.severity==='high')}}}};
        }
      }
      return {reviewed};
    }
    catch(error){
      if(error.code==='ENOSPC')throw error;
      if(error.code==='scan-high')return {item:batchItem({skill:name},'skipped',highActivationDiagnostic(name,error))};
      const bundle=error.bundle_root?{bundle_root:error.bundle_root,bundle_size:error.bundle_size}:{};
      return {item:batchItem({skill:name},'failed',batchError(error.hint?error.code:'failed',
        error.hint?error.message:'Pitbox could not prepare the activation plan.',error.hint||activationHint,{skill:name,...bundle}))};
    }
  };
  const entries=[];
  for(const {offset,items} of activationChunks(selected)){
    if(offset)await setImmediate();
    entries.push(...items.map(reviewName));
  }
  const plan=entries.flatMap(({reviewed})=>reviewed?[reviewed.plan]:[]);
  // --clean-inbox spans Sources; the preview names each one and the plan reference binds the list.
  const bySource=new Map();
  if(opts.cleanInbox)selected.forEach((name,index)=>{
    const {source_id,source_label}=sourceOf(validation.byName.get(name)),row=bySource.get(source_id)??{source_id,source_label,eligible:0,blocked:0};
    row[entries[index].reviewed?'eligible':'blocked']++;bySource.set(source_id,row);
  });
  const sources=[...bySource.values()].sort((a,b)=>a.source_label.localeCompare(b.source_label)||a.source_id.localeCompare(b.source_id));
  const receiptPlan=entries.map(({reviewed,item})=>reviewed?.plan||item);
  const planRef=single?entries[0].reviewed?.planRef:
    planReference('activate',{...(source!==undefined?{source}:{}),...(opts.cleanInbox?{cleanInbox:true,sources}:{}),...(opts.acceptFindings?{acceptFindings:true}:{}),selection:selected,entries:entries.map(({reviewed,item})=>reviewed?.planRef||item)});
  const scope=opts.cleanInbox?'--clean-inbox':source!==undefined?'--source '+source:
    selected.every(name=>SKILL_NAME_PATTERN.test(name))?selected.join(' ')+(opts.acceptFindings?' --accept-findings':''):null;
  // Leave room for the review reference and wrapper on Windows command lines.
  const usableScope=scope&&scope.length<=7000?scope:null;
  if(!opts.yes){
    const items=entries.flatMap(({item})=>item?[item]:[]);
    const blockedLines=(opts.cleanInbox?items.slice(0,10):items).map(activationItemLine);
    const data={plan_ref:planRef,items,...(opts.cleanInbox?{eligible:plan.length,blocked:items.length,sources}:{})};
    const lines=opts.cleanInbox?[`${plan.length} eligible, ${items.length} blocked.`,
      ...sources.map(row=>`SOURCE ${row.source_label}: ${row.eligible} eligible, ${row.blocked} blocked`)]
      :plan.flatMap(step=>[`PLAN activate: ${step.target}`,...(step.accept_findings?
        [`ACCEPT ${countOf(step.scan.summary.high,'High finding')} for these bytes:`,...step.scan.findings.map(finding=>
          '  '+(isWithheldFinding(finding)?withheldFindingLocation(finding):`${finding.rule} ${finding.file}:${finding.line}`))]:[])]);
    report(opts,{command:'activate',warnings:injectionWarnings,plan:[...plan,...(plan.length?projectionPlan:[])],data},
      [...lines,...blockedLines,
        ...injectionWarnings.map(warning=>warning.message),
        ...(opts.cleanInbox&&items.length>10?[`Showing 10 of ${items.length} blocked. Use --json for the full list.`]:[]),
        ...(plan.length?[usableScope?`Next: pitbox activate ${usableScope} --yes --expect ${planRef}`:
          scope?'Choose a valid Source or the clean Inbox. Usage: pitbox activate --source <id> | --clean-inbox'
            :'Remove invalid Skill names and preview again.']:[])]);
    return;
  }
  if(opts.expect!==planRef)throw staleActivation();
  const warnings=injectionWarnings,acceptAt=nowIso();
  if(!single){
    beginOperation('activate','Activate Skills',plan.length,{...opts,operationItems:plan.map(step=>step.target),recoveryPreview:usableScope?'pitbox activate '+usableScope:undefined},lock);
  }
  const receipt={...newBatchReceipt(receiptPlan,planRef,[],plan.map(step=>step.target)),kind:'activate',pid:process.pid};
  for(const [index,{item}] of entries.entries())if(item)receipt.outcomes[index]=item;
  saveBatchReceipt(root,receipt);
  if(!single)operationReceipt(receipt.id);
  if(process.connected)process.send({activationReceipt:receipt.id},()=>{});
  let applied=false,diskFull=false;
  let receiptSaveError;
  try{
    applyChunks: for(const {offset,items} of activationChunks(entries)){
      if(offset&&!shouldStop)await setImmediate();
      for(const [position,{reviewed}] of items.entries()){
        const index=offset+position;
        if(!reviewed)continue;
        if(!single&&operationShouldStop()){receipt.cancelled=true;break applyChunks;}
        if(shouldStop){
          await setImmediate();
          if(shouldStop()){receipt.cancelled=true;break applyChunks;}
        }
        const identity={skill:reviewed.plan.target};
        if(!single)operationStep(identity.skill);
        try{
          applyActivation(reviewed.accept?{...reviewed,acceptAt,approvalPlan:planRef}:reviewed,warnings,undefined,rs);
          applied=true;
          receipt.outcomes[index]=batchItem(identity,'succeeded');
        }catch(error){
          diskFull=error.code==='ENOSPC';
          if(error.code==='scan-high')warnings.push(...activationInjectionFindings(error.skill??identity.skill,error.findings));
          const diagnostic=diskFull
            ?batchError('failed','There is not enough disk space to activate this Skill.','Free disk space and retry',identity)
            :error.code==='scan-high'?highActivationDiagnostic(identity.skill,error)
            :batchError(error.hint?error.code:'failed',
              error.hint?error.message:'Pitbox could not activate this Skill.',error.hint||activationHint,identity);
          receipt.outcomes[index]=batchItem(identity,'failed',diagnostic);
          if(diskFull||!error.hint)break applyChunks;
        }
        saveBatchReceipt(root,receipt);
        if(!single)operationStep(identity.skill,1,receipt.outcomes[index].status==='succeeded'?[identity.skill]:[]);
      }
    }
  }finally{
    if(applied)refreshProjections(warnings,{quiet:true});
    delete receipt.pid;
    receipt.warnings=warnings;
    receipt.outcomes=receiptPlan.map((entry,index)=>receipt.outcomes[index]||notRunActivation(entry));
    try{saveBatchReceipt(root,receipt);}
    catch(error){receiptSaveError=error;}
  }
  if(receiptSaveError){
    if(!diskFull||receiptSaveError.code!=='ENOSPC')throw receiptSaveError;
    warnings.push({type:'receipt-save-failed',message:'Pitbox could not save the final activation receipt.',
      hint:'Keep this result and free disk space before retrying.'});
  }
  if(!single)operationReceipt(receipt.id,receipt.cancelled?'cancelled':undefined);
  return receipt;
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
    if(!info)throw unsupportedTarget([target]);
    if(!info.visible_to.some(id=>record.manifest.targets?.includes(id)))fail(`${target} is not a declared target for ${name}`);
  }
  const divergent=installedTargets.filter(id=>targets.includes(id)&&assessInstallTarget(record,id,installs).action!=='already-installed');
  if(divergent.length){
    const retry=`pitbox deactivate ${name}${requestedHarness?` --harness ${requestedHarness}`:''}`;
    const guidance=installConflictGuidance(record,divergent,installs,retry);
    fail(`${name} has unverifiable or divergent same-name installs.\n${guidance}`);
  }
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
    workspaceLock=actionLock();
    const fresh=deactivate(name,rest,{json:true,planOnly:true,harness:requestedHarness});
    if(fresh.plan_ref!==planRef)throw Object.assign(new Error(`${name}: the deactivation plan changed.`),{
      code:'failed',hint:`Run pitbox deactivate ${name} again to review the current plan.`
    });
  const restore=[],removed=new Set();
  for(const scope of scopes){
    if(directoryIdentity(scope.destination)!==scope.real_destination)fail('Removal destination changed; preview again');
    try{
      const receipt=uninstallTarget(root,name,scope.target);
      if(receipt.removed){
        removed.add(scope.real_destination);
        restore.push(installRestoreStep(receipt.origin,receipt.backup_dir,{root}));
      }
    }catch(error){
      const diagnostic=batchError('deactivation-failed',
        `Removal failed, lifecycle unchanged: ${error.message}`,
        'Review the affected target and retry deactivation.',{skill:name});
      if(opts.batch)return {actions:[],warnings,data:{restore},error:diagnostic};
      if(!restore.length)fail(diagnostic.message);
      process.exitCode=1;
      report(opts,{command:'deactivate',errors:[diagnostic],warnings,data:{restore}},
        [diagnostic.message,...restore.map(step=>step.command)]);
      return;
    }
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
  const actions=scopes.map(scope=>({
    type:requestedHarness?'unsync':'deinstall',target:`${name} -> ${scope.target}`,
    result:removed.has(scope.real_destination)?'removed':'already-absent'
  }));
  if(enabledChanged)actions.push({type:'lifecycle',target:name,result:'off',enabled:false});
  const data={skill:name,affectedHarnesses:targets,lifecycleChanged:false,restore,...(!requestedHarness?{enabled:false,enabledChanged}:{})};
  if(opts.batch)return {actions,warnings,data};
  report(opts,
    {command:'deactivate',actions,warnings,data},
    [`PASS ${requestedHarness?'unsynced':'deactivated'} ${name}: ${actions.length} action(s).`,...restore.map(step=>step.command)]
  );
  }finally{lock?.release();workspaceLock?.release();}
  })();
}
function deactivationItems(results){
  return results.map(({name,result,diagnostic,restore})=>{
    const item={skill:name,...(restore?.length?{restore}:{})};
    if(result==='completed')return batchItem(item,'succeeded');
    const failed=result==='failed';
    const error=diagnostic||batchError('deactivation-failed',
      failed?'Pitbox could not finish removing this Skill.':
        result==='not-attempted'?'This Skill has not been attempted.':'This Skill needs review before removal.',
      'Preview removal again and review the current copy and target.',{skill:name});
    return batchItem(item,failed?'failed':'skipped',error);
  });
}
async function deactivateSelectedCommand(opts){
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
      const restore=result.data.restore;
      if(result.error)return {name,result:'failed',error:result.error.message,diagnostic:result.error,restore};
      return {name,result:'completed',actions:result.actions,warnings:result.warnings,restore};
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
    previous,maxBatches:max,step,opts:{...opts,operationTargets:harness?.split(','),recoveryPreview:'pitbox deactivate-selected --skills '+names.join(',')+(harness?' --harness '+harness:'')},kind:'deactivate-selected',label:'Remove Skills',
    createReceipt:()=>({...newBatchReceipt(plans,fingerprint,[],names),kind:'deactivate-selected',harness,...(rejected.length?{selection_items:rejected}:{})}),
    lockMessage:reason=>`Another sync-all run is active (${reason})`
  });
  const receipt=publicBatchReceipt(run.receipt);
  const outcomes=receipt.outcomes.filter(Boolean);
  operationReceipt(receipt.id,run.interrupted?'cancelled':outcomes.length<receipt.plan.length&&!run.cancelled?'partial':undefined);
  const warnings=outcomes.flatMap(o=>o.warnings||[]);
  const skillResults=names.map((name,i)=>receipt.outcomes[i]||{name,result:'not-attempted'});
  const items=[...deactivationItems(skillResults),...rejected];
  const errors=items.filter(item=>item.status==='failed').map(item=>item.error);
  operationErrors(errors);
  if(opts.json){
    const data={run_id:receipt.id,pending:receipt.plan.length-outcomes.length,selection:names,skill_results:skillResults,items};
    emit(envelope({command:'deactivate-selected',actions:outcomes,errors,warnings,data}));
  }else{
    console.log(`Deactivation ${receipt.id}: ${outcomes.length} attempted, ${errors.length} failed.`);
    for(const outcome of outcomes)for(const step of outcome.restore??[])console.log(step.command);
  }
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
function labelsMapError(code,message,hint='Review the labels map and preview again.'){
  return Object.assign(new Error(message),{code,hint});
}
function parseLabelsMap(text,vocabulary,byteOffset){
  let map;
  const invalid=message=>labelsMapError('labels-map-invalid',message);
  try{map=JSON.parse(text);}catch(error){
    const offset=byteOffset(jsonErrorIndex(text,error));
    throw invalid('Invalid labels map JSON at byte offset '+offset+'.');
  }
  const entries=map&&typeof map==='object'&&!Array.isArray(map)?Object.entries(map):[];
  if(!entries.length)throw invalid('Provide a JSON object mapping Skill names to tag lists.');
  if(entries.length>600)throw invalid('A labels map accepts at most 600 Skills per plan.');
  return new Map(entries.map(([name,labels])=>{
    if(!isSkillName(name)||name==='constructor')throw invalid('The labels map contains an invalid Skill name.');
    if(!Array.isArray(labels)||labels.some(label=>typeof label!=='string'))throw invalid('Each Skill must have a list of tag strings.');
    let normalized;
    try{normalized=validateLabels(labels,vocabulary);}catch{
      throw invalid('A Skill can have up to 20 tags. Use up to 40 letters, digits, spaces, _ . / -, starting with a letter or digit.');
    }
    vocabulary.push(...normalized.map(label=>({label,count:0})));
    return [name,normalized];
  }));
}
export async function provenanceSet(argsRest,opts){
  const fromFile=opts.labelsMapFile!==undefined;
  if(fromFile&&opts.labelsMap!==undefined)throw labelsMapError('labels-map-conflict','Choose either --labels-map or --labels-map-file.');
  const input=fromFile?readLabelsMapFile(opts.labelsMapFile):opts.labelsMap!==undefined?
    {text:opts.labelsMap,byteOffset:index=>Buffer.byteLength(opts.labelsMap.slice(0,index))}:null;
  if(opts.publication!==undefined&&!opts.json&&!opts.yes)fail('--publication needs a --json preview, then --yes --expect <plan_ref>');
  const allRecords=records();
  const vocabulary=tagVocabulary(allRecords.filter(record=>record.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name)).map(record=>({labels:record.manifest.provenance_meta?.labels||[]})));
  const labelsMap=input?parseLabelsMap(input.text,vocabulary,input.byteOffset):null;
  if(labelsMap&&opts.labels!==undefined)fail('Choose either --labels or a labels map.');
  const scopeCount=[Boolean(argsRest[0]),Boolean(opts.all),Boolean(opts.group),Boolean(labelsMap)].filter(Boolean).length;
  if(scopeCount!==1)fail('Choose exactly one provenance scope: a name, --all, --group or a labels map.');
  const selected=argsRest[0]|| (opts.all?'--all':opts.group?'--group':labelsMap?'--labels-map':null);
  if(!selected)fail('Usage: pitbox provenance set <name|--all|--group P> [--layer L] [--labels a,b]');
  requireValidWorkspace(validateWorkspace(root,allRecords,{enforceBaseline:false}),opts.json);
  const chosen=labelsMap?[...labelsMap.keys()].map(name=>skill(name,allRecords))
    :selected==='--all'?allRecords.filter(record=>record.manifest?.name)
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
    if(labelsMap)provenance.labels=labelsMap.get(record.manifest.name);
    manifest.provenance_meta=provenance;
    return {record,original,next:YAML.stringify(withSafeOrigin(manifest),{sortMapEntries:true,lineWidth:0})};
  });
  const changedFields=Object.fromEntries(updates);
  if(opts.labels!==undefined)changedFields.labels=normalizeLabels(String(opts.labels).split(','),vocabulary).join(',');
  const changes=prepared.map(({record})=>({
    type:'provenance',target:record.manifest.name,
    fields:labelsMap?{...changedFields,labels:labelsMap.get(record.manifest.name)}:changedFields
  }));
  const plan=[...changes,...projectionPlan];
  const planRef=planReference('provenance set',{plan,originals:prepared.map(entry=>sha256(entry.original))});
  checkPlanReference(opts,planRef);
  if(opts.publication!==undefined&&opts.yes&&opts.expect!==planRef)fail('Plan changed or --expect missing; request a fresh JSON preview');
  const warnings=chosen.length>50?[{type:'bulk',message:`${countOf(chosen.length,'Skill')} affected`}]:[];
  const intro=`Will update ${chosen.length} manifest(s): ${labelsMap?'tags per Skill':JSON.stringify(changedFields)}`;
  const lines=labelsMap?[intro,...changes.map(({target,fields})=>'PLAN provenance: '+target+' '+JSON.stringify(fields))]:[intro];
  if(await previewOrConfirm(opts,{command:'provenance set',plan,warnings,data:{plan_ref:planRef}},'Apply provenance updates?',lines)!=='apply')return;
  const backups=path.join(root,'private','local');fs.mkdirSync(backups,{recursive:true});
  const backupDirectory=fs.mkdtempSync(path.join(backups,'provenance-'));
  const lock=actionLock();
  let preserveBackup=false;
  try{
    for(const [index,entry] of prepared.entries())fs.writeFileSync(path.join(backupDirectory,`${index}.yaml`),entry.original);
    // Each Skill folder is saved before its manifest changes (plan 0.1.1 statement 1); no backup, no write.
    const restore=prepared.map(({record})=>{
      const step=saveBackup(root,{path:record.dir,name:record.manifest.name,label:'workspace'});
      return step&&{...step,origin:record.relDir,command:`${step.command} --replace`};
    });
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
      for(const entry of applied.reverse())try{writeManifest(recordForDir(root,entry.record.dir),entry.original,undefined,{stamp:false,restore:true});}catch(restoreError){failed.push(`${entry.record.manifest.name}: ${restoreError.message}`);}
      if(failed.length){preserveBackup=true;throw new Error(`Provenance update failed; backups preserved at ${backupDirectory}: ${failed.join('; ')}`,{cause:error});}
      throw error;
    }
    const projections=refreshProjections(warnings);
    opsAppend({command:'provenance set',skill:selected,harnesses:[],result:0});
    report(opts,
      {command:'provenance set',actions:[...plan.filter(entry=>entry.type!=='projection').map(entry=>({...entry,result:'updated'})),...projections.actions],warnings,
        data:{updated:prepared.length,...(prepared.length===1?{restore:restore.filter(Boolean)}
          :{items:prepared.map(({record},index)=>({skill:record.manifest.name,status:'succeeded',restore:restore[index]?[restore[index]]:[]}))})}},
      [`PASS updated ${prepared.length} manifest(s).`,...restore.filter(Boolean).map(step=>`RESTORE ${step.origin}: ${step.command}`)]
    );
  }finally{lock.release();if(!preserveBackup)removePath(backupDirectory,{recursive:true,force:true});}
}

const trackedActivateBatchCommand=trackOperation(activateBatchCommand);

const trackedDeactivateSelectedCommand=trackOperation(deactivateSelectedCommand);
export {trackedActivateBatchCommand as activateBatchCommand};
export {trackedDeactivateSelectedCommand as deactivateSelectedCommand};
