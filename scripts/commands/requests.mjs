import {projectionPlan,refreshProjections} from './registry.mjs';
// Approving a request applies it in one reviewed step: a proposal writes its files, a lifecycle request runs its command,
// an install-source request runs add --install. A deny records the decision only.
import fs from 'node:fs';
import {copyPath,removePath} from '../lib/fs-safe.mjs';
import os from 'node:os';
import path from 'node:path';
import {stampManifest,writeManifest,assertManifestCurrent} from '../lib/manifest.mjs';
import {CONFIRMATION_ENV,confirmationChannel,isInteractive,resolveActor,resolveVia} from '../lib/actor.mjs';
import {childConfirmation,ownerCommand} from '../lib/review-gate.mjs';
import {unknownInstallTargetIds} from '../lib/harness-paths.mjs';
import {scanReport} from '../lib/scan-report.mjs';
import {installSourceInput,sourceIdFor} from '../lib/source-id.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {SKILL_NAME_PATTERN,actionLock,checkPlanReference,confirm,fail,nowIso,opsAppend,planReference,previewOrConfirm,records,
  report,root,textPlanLines,
  skill} from '../lib/cli/core.mjs';
import {atomicWriteFile,withWorkspaceRead} from '../lib/concurrency.mjs';
import {envelope,emit} from '../lib/json-envelope.mjs';
import {parseRequest,triagePlan,applyDecision,sortForTriage,staleness,requestCompleted} from '../lib/requests.mjs';
import {CATEGORIES,sha256,validateWorkspace,writeYaml,syncMirrors,recordForDir} from '../lib/workspace.mjs';
import {assertAcceptedFindings,exactScanHash,findingsApprovals,inspectSkill,withScanFingerprint,recordScans,scanBlocked,
  scanFields,scanReview,scanStrict} from '../lib/scan-state.mjs';
import {validateProposal} from '../lib/proposal-paths.mjs';
import {scanHarnessInstallations} from '../lib/harness-paths.mjs';
import {assertUnlinkedPath,compareSides,directorySide,inMemorySide} from '../lib/copy-diff.mjs';
import {materialSourceDiffFromMaps} from '../lib/source-diff.mjs';
import {loadRecord} from './sync.mjs';
import {copyTree,manifestTemplate,normalizedCandidate,candidateUnit,inspectUnit,stageUnits,withSafeOrigin} from './ingest.mjs';
import {sanitizeFolder} from '../lib/naming.mjs';
import {walkFiles} from '../lib/hashing.mjs';
import {replaceDirectoryFromCopy} from '../lib/directory-swap.mjs';
import {saveBackup} from '../lib/safe-delete.mjs';
import {batchError} from '../lib/batch-receipt.mjs';
import {MAX_FILES,MAX_DEPTH} from '../lib/skill-scan.mjs';

export const isProposal=request=>request.kind==='propose_skill'||request.action==='propose';

function proposalEntries(request){
  if(!Array.isArray(request.files)||request.files.length>30||request.files.some(file=>typeof file?.path!=='string'||typeof file.content!=='string'||file.content.length>256*1024))fail('Invalid proposal files; expected at most 30 bounded path/content entries.');
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(request.skill)||request.skill.length>128)fail('Invalid proposal Skill name');
  return validateProposal(request.skill,request.files).map((rel,index)=>[rel,Buffer.from(request.files[index].content,'utf8')]);
}

// Diff shape shared with pitbox diff: proposed files versus the Skill's current workspace copy.
// A proposal replaces only the files it names, so workspace-only files never show up as removed here.
export function proposalDiff(request){
  const entries=proposalEntries(request);
  const rs=records();
  const rec=rs.find(record=>record.manifest?.name===request.skill);
  const workspace=rec?directorySide(rec.dir):{files:new Map(),truncated:false};
  const result=compareSides(workspace,inMemorySide(entries));
  const proposed=new Map(entries.map(([rel])=>[rel,true]));
  const files=result.files.filter(file=>proposed.has(file.path));
  const counts={added:0,removed:0,changed:0,same:0};
  for(const file of files)counts[file.status]++;
  return {
    rec,
    diff:{
      skill:request.skill,
      workspace:rec?{path:rec.dir}:{path:null},
      compared:{request:request.id},
      newer:result.newer,
      total_changed_lines:result.total_changed_lines,
      counts,
      files,
      truncated:result.truncated,
      hunks_omitted:result.hunks_omitted
    }
  };
}

// A high scan finding blocks applying a proposal unless the owner records a review reason.
export function proposalScanGuard(unit,opts){
  const errors=[],warnings=[];
  const high=unit?.scan.summary.high||0;
  if(opts.allowFindings!==undefined&&(!String(opts.allowFindings).trim()||String(opts.allowFindings).length>1000))fail('--allow-findings requires a review reason (1 to 1000 characters)');
  if(!high)return {errors,warnings};
  if(opts.allowFindings===undefined){
    errors.push(batchError('scan-high','This proposal has High findings.',
      'Review the findings and supply --allow-findings <reason> to approve these bytes.',{skill:unit.name}));
    return {errors,warnings};
  }
  const reason=String(opts.allowFindings);
  if(!reason.trim()||reason.length>1000)fail('--allow-findings requires a review reason (1 to 1000 characters)');
  warnings.push({type:'scan-override',message:'The supplied reason records explicit acceptance of the High findings.'});
  return {errors,warnings};
}

export function nextCommandFor(request){
  const targets=(request.targets||[]).filter(Boolean);
  switch(request.action){
    case 'activate':return `pitbox activate ${request.skill}`;
    case 'deactivate':return `pitbox deactivate ${request.skill}`;
    case 'remove':return `pitbox remove ${request.skill}`;
    case 'sync':return targets.length?`pitbox sync ${request.skill} --target ${targets.join(',')}`:`pitbox sync ${request.skill}`;
    case 'install-source':return `pitbox add ${installSourceInput(request.source)} --install ${targets.join(',')}`;
    case 'unsync':return targets.length?targets.map(target=>`pitbox deactivate ${request.skill} --harness ${target}`).join('\n'):'Ask the agent to re-request with targets; reject this request.';
    default:return `run the approved ${request.action} action yourself`;
  }
}

function nextPatch(version){
  const match=/^(\d+)\.(\d+)\.(\d+)/.exec(String(version));
  return match?`${match[1]}.${match[2]}.${Number(match[3])+1}`:String(version);
}

const proposalCategory=request=>CATEGORIES.includes(request.category)?request.category:'misc';
const proposalActor=request=>request.actor?.startsWith('mcp:')?resolveActor({client:request.actor.slice(4)}):resolveActor({client:''});
const proposalProvenance=request=>({layer:'external',origin:'agent-proposal',origin_url:null,origin_ref:'',source_id:sourceIdFor({kind:'agent',label:proposalActor(request).slice(4)}),updated_by:proposalActor(request),origin_note:`applied from approved request ${request.id}; source path withheld`});
const proposalScanOptions=opts=>({...opts,strict:false,noStrict:true});

// Build the exact normalized candidate before any workspace mutation. The scan includes
// existing files, and every destination is checked for links before it can be replaced.
function prepareProposal(request){
  const entries=proposalEntries(request),rs=records();
  const rec=rs.find(record=>record.manifest?.name===request.skill);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-proposal-'));
  try{
    const sourceDir=rec?temp:path.join(temp,'source');
    const originalHash=rec?exactScanHash(rec.dir):null;
    let dir=sourceDir,version=null;
    const ingestedAt=nowIso();
    if(rec){
      assertUnlinkedPath(rec.dir);
      for(const [rel] of entries)assertUnlinkedPath(path.join(rec.dir,...rel.split('/')));
      copyTree(rec.dir,temp,{rejectSymlinks:true});
      if(exactScanHash(rec.dir)!==originalHash){
        const error=batchError('plan-stale','The Skill changed during proposal review.','Preview the proposal again.',{skill:request.skill});
        throw Object.assign(new Error(error.message),error);
      }
    }
    const oldMap=new Map();
    for(const [rel,bytes] of entries){
      const dest=path.join(sourceDir,...rel.split('/'));
      if(fs.existsSync(dest))oldMap.set(rel,fs.readFileSync(dest));
      fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes);
    }
    if(rec){
      version=materialSourceDiffFromMaps(oldMap,new Map(entries)).changed?nextPatch(rec.manifest.version):String(rec.manifest.version);
      writeYaml(path.join(temp,'skill.yaml'),withSafeOrigin({...rec.manifest,version}));
      const candidate=loadRecord(temp);
      syncMirrors({...candidate,manifest:stampManifest(candidate.manifest,proposalActor(request),ingestedAt)});
      const validation=validateWorkspace(root,rs.map(record=>record.dir===rec.dir?{...recordForDir(root,temp),relDir:rec.relDir}:record));
      if(validation.errors.length)fail(`Invalid proposal: ${validation.errors.join('; ')}`);
    }else{
      const normalized=normalizedCandidate({dir:sourceDir,name:request.skill},{category:proposalCategory(request),prov:proposalProvenance(request),tpl:manifestTemplate(),ingestedAt});
      try{dir=candidateUnit({dir:sourceDir,name:request.skill},normalized).dir;copyPath(dir,path.join(temp,'normalized'),{recursive:true});}
      finally{removePath(normalized,{recursive:true,force:true});}
      dir=path.join(temp,'normalized');
    }
    return {temp,dir,sourceDir,rec,entries,version,ingestedAt,originalHash,unit:inspectUnit({dir,name:request.skill})};
  }catch(error){removePath(temp,{recursive:true,force:true});throw error;}
}

// Only called with the candidate prepared under writeRequestDecision's still-held writer lock.
function applyProposal(request,opts,prepared,acceptance){
  const {dir,sourceDir,rec,entries,version,ingestedAt,originalHash,unit}=prepared;
  const guard=proposalScanGuard(unit,opts);if(guard.errors.length)fail(guard.errors[0].message);
  const installed=scanHarnessInstallations().has(request.skill);
  if(!rec){
    const [staged]=stageUnits([{dir:sourceDir,reviewDir:dir,name:request.skill}],{
      category:proposalCategory(request),tpl:manifestTemplate(),rs:records(),provenance:proposalProvenance(request),
      ledgerOrigin:'agent-proposal',idPrefix:'request',idSource:request.id,ingestedAt,scanOptions:proposalScanOptions(opts),
      acceptance:acceptance?{...acceptance,hashes:new Map([[unit.name,exactScanHash(dir)]])}:null
    });
    return {target:staged.targetRel,files:entries.map(([rel])=>rel),new_skill:true,lifecycle:'inbox',installed_copies_older:installed};
  }
  assertManifestCurrent(rec);
  // External editors do not take our lock. Retained paths must still be safe,
  // and the selected source must still match the candidate's original input.
  walkFiles(rec.dir,(file,entry)=>{
    if(entry.isSymbolicLink())fail('Links and junctions are blocked');
    assertUnlinkedPath(file);
  },{maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH,skip:entry=>['node_modules','.git','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc')});
  const manifest=loadRecord(dir).manifest;
  manifest.provenance_meta=withScanFingerprint(manifest.provenance_meta,unit);
  delete manifest.provenance_meta.reviewed.approved_at;
  delete manifest.provenance_meta.reviewed.via;
  if(acceptance)Object.assign(manifest.provenance_meta.reviewed,
    {approved_at:acceptance.approved_at,via:confirmationChannel()||resolveVia()});
  const nextManifest=stampManifest(manifest,proposalActor(request),ingestedAt);
  writeManifest(loadRecord(dir),nextManifest,undefined,{stamp:false});
  const approvals=acceptance?findingsApprovals(unit,acceptance):[];
  if(exactScanHash(rec.dir)!==originalHash){
    const error=batchError('plan-stale','Proposal source changed meanwhile; preview again.','Preview the proposal again.',{skill:request.skill});
    throw Object.assign(new Error(error.message),error);
  }
  const stagingRoot=path.join(root,'private','local','swaps');
  assertUnlinkedPath(stagingRoot);
  const files=new Set([...entries.map(([relative])=>relative),'SKILL.md','skill.yaml']);
  // The folder is saved before the proposal replaces it (plan 0.1.1 statement 1); no backup, no write.
  const saved=saveBackup(root,{path:rec.dir,name:request.skill,label:'workspace'});
  const restore=saved?[{...saved,origin:rec.relDir,command:`${saved.command} --replace`}]:[];
  replaceDirectoryFromCopy({
    source:dir,destination:rec.dir,stagingRoot,readRoot:root,
    copy(source,destination){
      copyPath(rec.dir,destination,{recursive:true,verbatimSymlinks:true});
      for(const relative of files){
        const target=path.join(destination,...relative.split('/'));
        assertUnlinkedPath(target);
        fs.mkdirSync(path.dirname(target),{recursive:true});
        fs.copyFileSync(path.join(source,...relative.split('/')),target);
      }
    },
    beforeSwap(){
      if(exactScanHash(rec.dir)!==originalHash)throw Object.assign(new Error('Proposal source changed meanwhile; preview again.'),{code:'plan-stale'});
    },
    afterSwap(){
      recordScans([inspectSkill(rec.dir,request.skill)]);
      for(const approval of approvals)opsAppend(approval);
    }
  });
  return {target:rec.relDir,files:entries.map(([rel])=>rel),new_skill:false,lifecycle:rec.manifest.lifecycle,version_from:String(rec.manifest.version),version_to:version,installed_copies_older:installed,restore};
}

function approvalScan(request,opts){
  return withWorkspaceRead(root,()=>readApprovalScan(request,opts));
}

function readApprovalScan(request,opts){
  if(request.kind==='sync_request'||request.action==='sync'){
    const record=skill(request.skill,records());
    const units=[inspectSkill(record.dir,record.manifest.name)];
    return {units,review:scanReview(units,opts,{beforeSync:true})};
  }
  if(!isProposal(request))return {units:[],review:scanReview([],opts)};
  const prepared=prepareProposal(request);
  try{return preparedApprovalScan(prepared,opts);}
  finally{removePath(prepared.temp,{recursive:true,force:true});}
}

function preparedApprovalScan({rec,unit,originalHash},opts){
  // Bind the source read during preparation, not a later external edit.
  // An absent marker makes a concurrently created Skill invalidate the preview.
  const units=[{...unit,hash:rec?planReference('proposal-workspace',{exact:originalHash}):'absent'}];
  return {units,review:scanReview(units,proposalScanOptions(opts))};
}

export const REQUESTS_DIR=()=>path.join(root,'registry','_requests');

export function readRequests(){
  const dir=REQUESTS_DIR();
  if(!fs.existsSync(dir))return [];
  const out=[];
  for(const f of fs.readdirSync(dir)){
    if(!f.endsWith('.json'))continue;
    try{const r=parseRequest(fs.readFileSync(path.join(dir,f),'utf8'),f);if(r)out.push(r);}catch{}
  }
  return out;
}

export function requireRequestId(id){if(!/^[a-z0-9-]+$/.test(String(id)))fail('invalid request ID');}

export function readRequestDraft(id){
  requireRequestId(id);
  const file=path.join(REQUESTS_DIR(),id+'.json');
  if(!fs.existsSync(file)||!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink())fail(`unknown request: ${id}`);
  if(fs.statSync(file).size>1024*1024)fail('request exceeds local detail limit (1 MiB)');
  const text=fs.readFileSync(file,'utf8');
  let request;
  try{request=JSON.parse(text);}catch{fail(`corrupt request file: ${id}`);}
  if(!request||Array.isArray(request)||typeof request!=='object'||request.id!==id||!request.skill||!request.action)fail(`corrupt request file: ${id}`);
  return {request,text};
}

export function requestDecisionRef(id,decision,text,answers,reason,skillHash=null,allowFindings=null){
  return planReference('requests decision',{id,decision,request_sha256:sha256(text),answers,reason,allowFindings,...(skillHash?{skill_scan:skillHash}:{})});
}

export function writeRequestDecision(id,decision,answers=[],reason='',opts={}){
  requireRequestId(id);
  const lock=opts.decisionLock||actionLock('request-decisions.lock');
  let workspaceLock=null,prepared=null;
  try{
    if(decision==='approved')workspaceLock=actionLock();
    const {request,text}=readRequestDraft(id);
    if(request.status!=='pending')fail(`request ${id} is already ${request.status}`);
    if(opts.alreadyActive&&activeActivationRef(request)!==opts.alreadyActive)throw staleApproval();
    if(decision==='approved'&&request.action==='unsync'&&!request.targets?.length)fail('Ask the agent to re-request with targets; reject this request.');
    if(decision==='approved'&&isProposal(request))prepared=prepareProposal(request);
    const {units,review}=prepared?preparedApprovalScan(prepared,opts):decision==='approved'?approvalScan(request,opts):{units:[],review:scanReview([],opts)};
    const guard=decision==='approved'&&isProposal(request)?proposalScanGuard(units[0],opts):{errors:[],warnings:[]};
    const planRef=requestDecisionRef(id,decision,text,answers,reason,units[0]?.hash,opts.allowFindings);
    checkPlanReference(opts,planRef);
    if(review.errors.length)throw Object.assign(new Error(review.errors.map(error=>error.message).join('; ')),{code:review.errors[0].code});
    if(guard.errors.length)throw Object.assign(new Error(guard.errors[0].message),{code:guard.errors[0].code,hint:'review or supply --allow-findings <reason>'});
    // Files first, decision second: a failed apply leaves the request pending and retryable.
    const acceptance=prepared?.unit.scan.summary.high&&opts.allowFindings!==undefined?
      {command:'requests approve',plan_ref:planRef,approved_at:nowIso()}:null;
    const applied=prepared?applyProposal(request,opts,prepared,acceptance):null;
    const d={...applyDecision(request,decision,{answers,decided_by:'workspace-owner',reason}),...opts.decisionFields,
      ...(applied?{completed:true,result:'applied'}:{})};
    if(applied&&opts.allowFindings!==undefined)d.findings_override=String(opts.allowFindings).trim();
    atomicWriteFile(path.join(REQUESTS_DIR(),id+'.json'),JSON.stringify(d,null,2));
    // Resolved requests free pending slots; their filenames retain the daily quota.
    atomicWriteFile(path.join(REQUESTS_DIR(),id+'.resolved'),'');
    const warnings=[];
    if(applied)refreshProjections(warnings);
    opsAppend({command:'requests '+(decision==='approved'?'approve':'deny'),skill:request.skill,harnesses:[],result:0,
      ...(applied?{actor:proposalActor(request)}:{}),request_id:id});
    return {decision:d,applied,warnings};
  }finally{
    try{if(prepared)removePath(prepared.temp,{recursive:true,force:true});}
    finally{try{workspaceLock?.release();}finally{if(!opts.decisionLock)lock.release();}}
  }
}

const CLI=fileURLToPath(new URL('../skillctl.mjs',import.meta.url));
const staleApproval=()=>Object.assign(new Error('The approval plan changed.'),
  {code:'plan-stale',hint:'Preview the approval again and review the current plan.'});
// Runs one reviewed Pitbox command as a child process. The parent holds no workspace lock meanwhile (no nested lock).
// An apply child gets --yes --expect <its previewed plan> and a one-time confirmation token for exactly that plan,
// which carries this run's channel and the request id (lib/actor.mjs).
function runChild(args,{requestId,planRef}={}){
  const env={...process.env,PITBOX_ROOT:root,PITBOX_OUTPUT:'normal'};
  delete env[CONFIRMATION_ENV];
  const token=planRef?childConfirmation(root,planRef,{requestId}):null;
  try{
    const argv=planRef?[...args,'--yes','--expect',planRef]:args;
    const run=spawnSync(process.execPath,[CLI,...argv,'--json'],{cwd:root,env:{...env,...token?.env},encoding:'utf8',
      timeout:15*60*1000,maxBuffer:64*1024*1024,shell:false});
    try{return {status:run.status,result:JSON.parse(run.stdout)};}
    catch{fail('The reviewed change did not return a result. Preview the approval again.');}
  }finally{token?.dispose();}
}
function ownerApprovalLine(){
  const command=ownerCommand();
  return command?`Next: Ask the owner to run ${command} in a terminal and confirm.`
    :'Ask the owner to repeat the preview in a terminal and confirm.';
}

// In a terminal the owner sees the plan and answers once; scripts and agents use --yes --expect <plan_ref>.
async function approvalDecision(opts,lines,planRef,question){
  if(opts.yes){
    if(opts.expect!==planRef)throw staleApproval();
    return true;
  }
  if(opts.json||!isInteractive()){
    const preview=opts.acceptFindings?[...lines,ownerApprovalLine()]:textPlanLines(opts.result,lines);
    report(opts,opts.result,preview);
    return false;
  }
  for(const line of lines)console.log(line);
  return confirm(question);
}
function reportBlockedApproval(opts,errors,{plan=[],warnings=[],request}={}){
  const findings=warnings.filter(warning=>warning.type==='scan-finding'&&warning.severity==='high');
  report(opts,{command:'requests approve',errors,plan,warnings,...(request?{data:{request}}:{})},
    [...(findings.length?scanReport(findings,opts).lines:[]),
      ...errors.map(error=>`${error.code}: ${error.message}${error.hint?'\nTIP: '+error.hint:''}`)]);
  process.exitCode=1;
}

// The owner's approval runs the reviewed add --install plan; High findings need --accept-findings here, never in the request (S8).
// When not every Skill installs, the request reads approved with completed: false and result: partial, and lists installed.
async function approveInstallSource(pending,text,answers,opts){
  const source=installSourceInput(pending.source),targets=pending.targets||[];
  if(!source||!targets.length)fail('This install-source request has no valid GitHub source or targets; deny it.');
  const args=['add',source,'--install',targets.join(','),...(opts.acceptFindings?['--accept-findings']:[])];
  const {result:preview}=runChild(args);
  if(!preview.ok)return reportBlockedApproval(opts,preview.errors,{plan:preview.plan,warnings:preview.warnings});
  const planRef=requestDecisionRef(pending.id,'approved',text,answers,opts.reason||'',preview.data.plan_ref,
    opts.acceptFindings?'accept-findings':null);
  const request={id:pending.id,skill:pending.skill,action:pending.action,source,targets,reason:pending.reason};
  const risky=preview.plan.filter(step=>step.will_skip==='scan-high').map(step=>step.target);
  const findings=preview.warnings.filter(warning=>warning.type==='scan-finding'&&warning.severity==='high')
    .map(({skill,rule,file,line})=>`  ${skill}: ${rule} ${file}:${line}`);
  if(risky.length){
    const error=batchError('scan-high',`${risky.length} Skill${risky.length===1?' has':'s have'} High findings: ${risky.join(', ')}.`,
      'Ask the owner to review the findings and approve in a terminal with --accept-findings, or deny the request.');
    return reportBlockedApproval(opts,[error],{plan:preview.plan,warnings:preview.warnings,request});
  }
  const result={command:'requests approve',plan:preview.plan,warnings:preview.warnings,data:{plan_ref:planRef,request}};
  const lines=[`Approve ${pending.id}: install ${source} in ${targets.join(', ')}.`,
    ...preview.plan.filter(step=>['stage','install'].includes(step.type)).map(step=>`PLAN ${step.type}: ${step.target}`),
    ...(opts.acceptFindings&&findings.length?['ACCEPT High findings for these bytes:',...findings]:[])];
  const question=`Approve and install now?${opts.acceptFindings&&findings.length?' This accepts the High findings above.':''}`;
  if(!await approvalDecision({...opts,result},lines,planRef,question))return;
  const {status,result:applied}=runChild(args,{requestId:pending.id,planRef:preview.data.plan_ref});
  const items=applied.data?.items||[];
  const {warnings,suggestions}=applied;
  const notices=appliedNoticeLines(warnings,suggestions);
  if(status!==0||!applied.ok){
    const errors=applied.errors.length?applied.errors
      :[batchError('failed','The installation did not finish.','Review the result and preview the approval again.')];
    report(opts,{command:'requests approve',actions:applied.actions,errors,warnings,suggestions,data:{request,items}},
      [...errors.map(error=>`${error.code}${error.skill?' '+error.skill:''}: ${error.message}`),...notices]);
    process.exitCode=1;
    return;
  }
  const installed=items.filter(item=>item.status==='succeeded').map(item=>item.skill);
  const complete=installed.length>0&&installed.length===items.length;
  const {decision:d}=writeRequestDecision(pending.id,'approved',answers,opts.reason||'',
    {decisionFields:{installed,...(complete?{completed:true,result:'applied'}:{completed:false,result:'partial'})}});
  report(opts,{command:'requests approve',actions:[{type:'decision',target:pending.id,result:d.status},...applied.actions],
    warnings,suggestions,data:{request:d,items}},
    [`PASS ${pending.id} -> approved`,
      `PASS installed ${installed.length} Skill${installed.length===1?'':'s'} from ${source} in ${targets.join(', ')}.`,...notices]);
}

// The commands an approved lifecycle request runs; unsync removes one target folder per command.
function lifecycleCommands({action,skill:name,targets=[]},opts){
  // A hand-edited request must not turn its Skill name or targets into options of the child command.
  if(!SKILL_NAME_PATTERN.test(String(name)))fail('This request names an invalid Skill; deny it.');
  if(!Array.isArray(targets)||targets.some(id=>typeof id!=='string'||!/^[a-z0-9-]+$/.test(id))||unknownInstallTargetIds(targets).length)
    fail('This request names an unknown target; deny it.');
  const strict=opts.strict?['--strict']:opts.noStrict?['--no-strict']:[];
  if(action==='sync')return [['sync',name,...(targets.length?['--target',targets.join(',')]:[]),...strict]];
  if(action==='unsync')return targets.map(target=>['deactivate',name,'--harness',target]);
  return [[action,name]];
}
const LIFECYCLE_ACTIONS=new Set(['activate','deactivate','sync','unsync','remove']);
const childError=(result,fallback)=>result?.errors?.length?result.errors
  :[batchError('failed',fallback,'Review the request and preview the approval again.')];
const stepsOf=result=>JSON.stringify((result.plan||[]).map(step=>[step.type,step.target]));

// Records on a pending request which commands of a failed approval were applied, so the owner sees the partial state.
function recordPartial(id,applied){
  const {request}=readRequestDraft(id);
  atomicWriteFile(path.join(REQUESTS_DIR(),id+'.json'),JSON.stringify({...request,partial:{applied,at:nowIso()}},null,2));
}

function activeActivationRef({action,skill:name}){
  if(action!=='activate')return null;
  const record=records().find(entry=>entry.manifest?.name===name);
  if(record?.manifest.lifecycle!=='active'||record.manifest.enabled===false)return null;
  const hash=exactScanHash(record.dir);
  assertAcceptedFindings(record.dir,name,{expectedHash:hash});
  return planReference('already-active',{folder:record.relDir,hash});
}

function appliedNoticeLines(warnings,suggestions){
  return [...warnings.map(warning=>`WARN ${warning.message}`),
    ...suggestions.filter(suggestion=>suggestion.type==='history-commit').map(({target,payload})=>
      `Committed ${payload.paths} path(s) as ${target.slice(0,12)} (${payload.message}).`)];
}

// Approving a lifecycle request shows the reviewed plan and applies it in the same step (terminal: one prompt; scripts:
// --yes --expect). One plan_ref binds the request file, the answers, the reason and the plan of every command it runs.
async function approveLifecycle(pending,text,answers,opts){
  const commands=lifecycleCommands(pending,opts);
  const alreadyActive=pending.action==='activate'?withWorkspaceRead(root,()=>activeActivationRef(pending)):null;
  const reviewed=(alreadyActive?[]:commands).map(args=>{
    const {result}=runChild(args);
    const itemError=result?.data?.items?.find(item=>item.error)?.error;
    if(itemError)return {args,errors:[itemError],result};
    if(!result?.ok||!result.data?.plan_ref)return {args,errors:childError(result,'The change has no applicable plan.'),result};
    if(args[0]==='sync'&&result.warnings.some(warning=>warning.type==='scan-finding'&&warning.severity==='high')){
      try{
        withWorkspaceRead(root,()=>{
          const record=skill(pending.skill,records());
          assertAcceptedFindings(record.dir,pending.skill);
        });
      }catch(error){
        if(error.code!=='scan-high')throw error;
        return {args,errors:[batchError('scan-high',error.message,
          `Ask the owner to review with pitbox scan ${pending.skill} and resolve the findings, then preview this request again.`)],result};
      }
    }
    return {args,planRef:result.data.plan_ref,result};
  });
  const request={id:pending.id,skill:pending.skill,action:pending.action,targets:pending.targets||[],reason:pending.reason};
  const blocked=reviewed.find(child=>child.errors);
  if(blocked){
    let warnings=blocked.result?.warnings||[];
    let errors=blocked.errors;
    if(pending.action==='activate'&&errors.some(error=>error.code==='scan-high')){
      warnings=withWorkspaceRead(root,()=>{
        const record=skill(pending.skill,records());
        const unit=inspectSkill(record.dir,pending.skill);
        return scanReview([unit],{...opts,locationsOnly:true}).warnings.filter(warning=>warning.severity==='high');
      });
      errors=errors.map(error=>error.code==='scan-high'?{...error,
        hint:`Resolve the findings and preview again, or the owner runs pitbox activate ${pending.skill} --accept-findings in a terminal `
          +`and then previews pitbox requests approve ${pending.id} to record the completed activation.`}:error);
    }
    return reportBlockedApproval(opts,errors,{plan:blocked.result?.plan,warnings,request});
  }
  // A later command of a multi-target unsync runs after the earlier ones changed the folders, so its plan_ref moves;
  // the approval binds the first plan by reference and every later plan by its steps (type and target).
  const childRefs=alreadyActive??reviewed.map((child,index)=>index?stepsOf(child.result):child.planRef).join(',');
  const planRef=requestDecisionRef(pending.id,'approved',text,answers,opts.reason||'',childRefs);
  const decision={type:'decision',target:pending.id,detail:alreadyActive?`record ${pending.skill} as already active`
    :`approve ${pending.action} ${pending.skill}`};
  const plan=[...reviewed.flatMap(child=>child.result.plan||[]),decision];
  const warnings=reviewed.flatMap(child=>child.result.warnings||[]);
  const findings=warnings.filter(warning=>warning.type==='scan-finding');
  const lines=[
    `Approve ${pending.id}: ${pending.action} ${pending.skill}${request.targets.length?' for '+request.targets.join(', '):''}.`
      +(alreadyActive?' Approving records the existing activation.':' Approving applies it.'),
    ...plan.map(step=>`PLAN ${step.type||'write'}: ${step.target||step.name}${step.detail?': '+step.detail:''}`),
    ...(findings.length?scanReport(findings,opts).lines:[])];
  const result={command:'requests approve',plan,warnings,data:{plan_ref:planRef,request}};
  const question=alreadyActive?'Record the completed activation?':'Approve and apply now?';
  if(!await approvalDecision({...opts,result},lines,planRef,question))return;
  const decisionLock=actionLock('request-decisions.lock');
  try{
    if(readRequestDraft(pending.id).text!==text)throw staleApproval();
    const actions=[],restore=[],appliedWarnings=[],suggestions=[];
    const stop=errors=>{
      if(actions.length)recordPartial(pending.id,actions);
      report(opts,{command:'requests approve',actions,errors,warnings:appliedWarnings,suggestions,
        data:{request,...(restore.length?{restore}:{})}},
        [...errors.map(error=>`${error.code}: ${error.message}${error.hint?'\nTIP: '+error.hint:''}`),
          ...appliedNoticeLines(appliedWarnings,suggestions),
          `The request stays pending${actions.length?'; part of the change was applied and is listed in the request':''}.`]);
      process.exitCode=1;
    };
    for(const [index,child] of reviewed.entries()){
      const current=index?runChild(child.args).result:child.result;
      if(index&&(!current?.data?.plan_ref||stepsOf(current)!==stepsOf(child.result)))return stop([staleApproval()]);
      const {status,result:applied}=runChild(child.args,{requestId:pending.id,planRef:current.data.plan_ref});
      actions.push(...applied?.actions||[]);
      restore.push(...applied?.data?.restore||[]);
      appliedWarnings.push(...applied?.warnings||[]);
      suggestions.push(...applied?.suggestions||[]);
      if(status!==0||!applied?.ok)return stop(childError(applied,'The approved change did not finish.'));
    }
    const {decision:d}=writeRequestDecision(pending.id,'approved',answers,opts.reason||'',
      {decisionLock,alreadyActive,decisionFields:{completed:true,result:alreadyActive?'already-active':'applied'}});
    const combined=[...new Map([...warnings,...appliedWarnings].map(warning=>[JSON.stringify(warning),warning])).values()];
    report(opts,{command:'requests approve',actions:[{type:'decision',target:pending.id,result:d.status},...actions],
      warnings:combined,suggestions,
      data:{request:d,...(restore.length?{restore}:{})}},
    [`PASS ${pending.id} -> ${alreadyActive?`approved: ${pending.skill} already active`
      :`approved and applied: ${pending.action} ${pending.skill}`}`,
      ...appliedNoticeLines(appliedWarnings,suggestions),...restore.map(step=>`Restore: ${step.command}`)]);
  }finally{decisionLock.release();}
}

export async function requestsCommand(sub,rest,opts){
  if(sub==='show'){
    const id=rest[0];
    if(!id||rest.length!==1)fail('Usage: pitbox requests show <id> [--diff] --json');
    const {request}=readRequestDraft(id);
    if(opts.diff){
      if(!isProposal(request))fail('--diff needs a propose_skill request');
      const {rec,diff}=proposalDiff(request);
      const lines=[
        `Proposal ${id} for ${request.skill}:`,
        rec?`Workspace copy: ${rec.dir}`:'New Skill: every proposed file is added',
        `${diff.counts.added} added, ${diff.counts.changed} changed, ${diff.counts.same} same of ${diff.files.length} proposed file(s); a proposal replaces only the files it names.`,
        JSON.stringify(request,null,2)
      ];
      report(opts,{command:'requests show',data:{request,diff}},lines);
      return;
    }
    report(opts,{command:'requests show',data:{request}},JSON.stringify(request,null,2));
    return;
  }
  if(sub==='list'||!sub){
    const all=readRequests();
    const ttl=opts.ttl===undefined?7:Number(opts.ttl);
    if(!Number.isInteger(ttl)||ttl<1||ttl>365)fail('--ttl must be a whole number between 1 and 365');
    const plan=triagePlan(all,{ttlDays:ttl});
    if(opts.json){
      const completion={};
      const summary=r=>({
        id:r.id,skill:r.skill,action:r.action,targets:r.targets,reason:r.reason,
        questions_count:r.questions?.length||0,files_count:r.files?.length||0,
        requested_by:r.requested_by,requested_at:r.requested_at,age_days:staleness(r,Date.now(),ttl).age_days,
        completed:requestCompleted(r,root,completion),
        // A failed or partial approval stays visible in the list, not only in the receipt of the failing run.
        ...(r.result?{result:r.result}:{}),...(r.partial?{partial:r.partial}:{})
      });
      const pending=sortForTriage(plan.fresh).map(summary);
      const decided=all.filter(r=>['approved','denied'].includes(r.status)).map(r=>({...summary(r),status:r.status,decided_at:r.decided_at||null,decision_reason:r.decision_reason||''}));
      const data={pending,decided,stale:plan.stale.map(s=>s.request.id),duplicates:plan.dupes.map(d=>d.id)};
      emit(envelope({command:'requests list',data}));
      return;
    }
    console.log(`Pending requests (oldest first), TTL ${ttl}d:`);
    for(const r of sortForTriage(plan.fresh)){
      const s=staleness(r,Date.now(),ttl);
      const targets=r.targets.length?` [${r.targets.join(',')}]`:'';
      const age=s.age_days!==null?` (${Math.floor(s.age_days)}d old)`:'';
      const reason=r.reason?`: ${String(r.reason).slice(0,60)}`:'';
      console.log(`  ${r.id}  ${r.action.padEnd(10)} ${r.skill.padEnd(28)} by ${r.requested_by}${targets}${age}${reason}`);
    }
    if(plan.stale.length)console.log(`STALE (${plan.stale.length}, > TTL): ${plan.stale.map(s=>s.request.id).join(', ')}`);
    if(plan.dupes.length)console.log(`DUPLICATES (same request scope, keep newest): ${plan.dupes.map(d=>d.id).join(', ')}`);
    if(!all.length)console.log('  (queue empty)');
    return;
  }
  if(sub==='deny'||sub==='approve'){
    scanStrict(opts);
    const id=rest[0];
    if(!id)fail('Usage: pitbox requests approve|deny <id> [--answers a,b] [--reason X]');
    requireRequestId(id);
    const {request:pending,text}=readRequestDraft(id);
    if(pending.status!=='pending')fail(`request ${id} is already ${pending.status}`);
    if(sub==='approve'&&pending.action==='unsync'&&!pending.targets?.length)fail('Ask the agent to re-request with targets; reject this request.');
    const answers=String(opts.answers||'').split(',').map(x=>x.trim()).filter(Boolean);
    if(sub==='approve'&&pending.action==='install-source')return approveInstallSource(pending,text,answers,opts);
    if(sub==='approve'&&!isProposal(pending)&&LIFECYCLE_ACTIONS.has(pending.action)){
      if(opts.acceptFindings||opts.allowFindings!==undefined)fail('Findings options apply only to install-source and proposal requests.');
      return approveLifecycle(pending,text,answers,opts);
    }
    if(opts.acceptFindings)fail('--accept-findings applies only to install-source requests.');
    const decision=sub==='approve'?'approved':'denied';
    const proposal=sub==='approve'&&isProposal(pending);
    const {units,review}=sub==='approve'?approvalScan(pending,opts):{units:[],review:scanReview([],opts)};
    const guard=proposal?proposalScanGuard(units[0],opts):{errors:[],warnings:[]};
    const mergedReview={...review,errors:[...review.errors,...guard.errors],warnings:[...review.warnings,...guard.warnings]};
    if(proposal&&opts.allowFindings!==undefined&&opts.yes&&!opts.expect){
      const error=batchError('plan-stale','Findings acceptance requires a reviewed proposal.',
        'Preview the proposal with --allow-findings and apply with --yes --expect <plan_ref>.',{skill:pending.skill});
      throw Object.assign(new Error(error.message),error);
    }
    const planRef=requestDecisionRef(id,decision,text,answers,opts.reason||'',units[0]?.hash,opts.allowFindings);
    checkPlanReference(opts,planRef);
    const targets=pending.targets||[];
    const detail=[sub,pending.kind,pending.action,pending.skill].filter(Boolean).join(' ')+(targets.length?` for ${targets.join(', ')}`:'')+(answers.length?`; ${answers.length} answer(s)`:'');
    const request={id,skill:pending.skill,action:pending.action,targets,reason:pending.reason,questions:pending.questions||[]};
    let plan;
    if(proposal){
      const {rec,diff}=proposalDiff(pending);
      const destination=rec?rec.relDir:`skills/inbox/${proposalCategory(pending)}/${sanitizeFolder(pending.skill)}`;
      plan=[{type:'apply',target:pending.skill,detail:rec
        ?`write ${diff.files.length} file(s) into ${rec.relDir} in place (lifecycle ${rec.manifest.lifecycle} unchanged)`
        :`write ${diff.files.length} file(s) into ${destination} (new Skill, lifecycle inbox)`,
        files:diff.files.map(file=>({path:file.path,status:file.status})),
        ...(units.length?scanFields(units[0]):{})},...projectionPlan];
    }else{
      plan=[{type:'decision',target:id,detail,...(units.length?{scan:units[0].scan}:{})}];
    }
    const preview={command:'requests '+sub,plan,warnings:mergedReview.warnings,data:{plan_ref:planRef,request}};
    if(scanBlocked('requests '+sub,opts,mergedReview,plan,preview.data))return;
    if(proposal&&opts.allowFindings!==undefined&&!opts.yes&&!opts.json&&!isInteractive()){
      report(opts,preview,[...textPlanLines(preview,review.lines,{applied:true}),ownerApprovalLine()]);
      return;
    }
    if(await previewOrConfirm(opts,preview,`${sub} ${pending.action} ${pending.skill} (${id})?${review.question}`,review.lines)!=='apply')return;
    const {decision:d,applied,warnings}=writeRequestDecision(id,decision,answers,opts.reason||'',{...opts,yes:true,expect:planRef});
    const lines=[`PASS ${id} -> ${d.status}${answers.length?` (answers: ${answers.join(' | ')})`:''}`];
    const actions=[{type:'decision',target:id,result:d.status}];
    let data={request:d};
    if(applied){
      actions.push({type:'apply',target:pending.skill,result:`${applied.files.length} file(s) written into ${applied.target}`});
      data={request:d,applied:{...applied},restore:applied.restore||[]};
      for(const step of applied.restore||[])lines.push(`RESTORE ${step.origin}: ${step.command}`);
      lines.push(`PASS ${pending.skill}: ${applied.files.length} file(s) written into ${applied.target}${applied.new_skill?' (new Skill, lifecycle inbox)':` (in place, lifecycle ${applied.lifecycle} unchanged)`}`);
      if(applied.version_to&&applied.version_to!==applied.version_from)lines.push(`PASS ${pending.skill}: version ${applied.version_from} -> ${applied.version_to}`);
      if(applied.installed_copies_older){data.notice='Installed copies are now older than the workspace; review them under Installations.';lines.push(data.notice);}
    }else if(sub==='approve'){
      const next=nextCommandFor(pending);
      data={request:d,next_command:next};
      lines.push(`Next: run the approved action: ${next}`);
    }
    report(opts,{command:`requests ${sub}`,actions,warnings:[...mergedReview.warnings,...warnings],data},lines);
    return;
  }
  if(sub==='dedupe'){
    const all=readRequests();
    const plan=triagePlan(all,{ttlDays:7});
    if(!plan.dupes.length&&!plan.stale.length){
      report(opts,{command:'requests dedupe',data:{dupes:0,stale:0,note:'queue clean'}},'PASS queue clean (no duplicates, no stale).');
      return;
    }
    const decisions=[
      ...plan.dupes.map(request=>({id:request.id,reason:'duplicate of newer request'})),
      ...plan.stale.map(entry=>({id:entry.request.id,reason:'stale (TTL exceeded)'}))
    ];
    const preview={command:'requests dedupe',plan:decisions.map(decision=>({type:'deny',target:decision.id,detail:decision.reason}))};
    if(await previewOrConfirm(opts,preview,'Apply triage?',[`Will deny ${decisions.length} duplicate or stale request(s).`])!=='apply')return;
    const actions=[],errors=[];
    for(const decision of decisions){
      try{writeRequestDecision(decision.id,'denied',[],decision.reason);actions.push({type:'deny',target:decision.id,result:'denied'});}
      catch(error){errors.push({code:'triage-failed',message:`${decision.id}: ${error.message}`});}
    }
    report(opts,
      {command:'requests dedupe',actions,errors,data:{dupes:plan.dupes.length,stale:plan.stale.length}},
      `PASS ${actions.length} request(s) resolved${errors.length?`, ${errors.length} failed`:''}.`
    );
    if(errors.length)process.exitCode=1;
    return;
  }
  fail('Usage: pitbox requests list [--json] [--ttl N] | dedupe | approve|deny <id> [--answers a,b] [--reason X]');
}
