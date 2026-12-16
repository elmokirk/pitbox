import {isSyncHarnessId} from '../harness-paths.mjs';
import {interruptedLockOwner,ownsOperationLock,startOperation} from '../operations.mjs';
import {scanSectionsFirst} from '../scan-report.mjs';
import {redact} from '../redact.mjs';
import {inheritedChannel,isInteractive,recordConfirmation,requestApproval,resolveActor,resolveVia} from '../actor.mjs';
import {assertUnlinkedPath} from '../copy-diff.mjs';
import fs from 'node:fs';
import {stdin as input,stdout as output} from 'node:process';
import readline from 'node:readline/promises';
import os from 'node:os';
import path from 'node:path';
import {acquireLock,actionLockHint,actionLockMessage,busyLockDiagnostic,ACTION_LOCK_STALE_MS} from '../concurrency.mjs';
import {findNearCollisions} from '../conflict.mjs';
import {envelope,emit,recordCliResult} from '../json-envelope.mjs';
import {intakeSourceForOutput,sanitizeOriginUrl} from '../input-normalizer.mjs';
import {loadWorkspace,parseSkill,readYaml,registryFile,sha256} from '../workspace.mjs';

export {PACKAGE_DIR} from '../workspace.mjs';

import {resolveWorkspace,workspaceSelectionWarning} from '../workspace-root.mjs';
export {isWorkspace,defaultWorkspace} from '../workspace-root.mjs';
const workspace=resolveWorkspace(process.cwd(),{withSource:true});
export const root=workspace.root;
export const selectedWorkspaceWarning=()=>workspaceSelectionWarning(workspace);
let upgradedWorkspace=false;
export function recordWorkspaceUpgrade(){upgradedWorkspace=true;}
export function workspaceUpgradeWarning(){
  return upgradedWorkspace?{type:'workspace-upgraded',
    message:'Registry converted to Pitbox 0.1.1. Pitbox 0.1.0 cannot read the new format. See the Upgrade page (how-to/upgrade).'}:null;
}
export function printWorkspace(workspaceRoot){
  console.log('Workspace: '+String(workspaceRoot).replace(/[\x00-\x1f\x7f-\x9f]/g,' '));
}
export const NO_WORKSPACE_MESSAGE=workspace.error||'No Pitbox workspace found in this directory, its parents, the default workspace or ~/pitbox. Run `pitbox init [path]` to create one or to make an existing workspace the default.';
export const GIT_BIN='git';
export const GIT_CLONE_TIMEOUT_MS=2*60*1000;
export const SKILLS_CLI_TIMEOUT_MS=3*60*1000;
export {ACTION_LOCK_STALE_MS} from '../concurrency.mjs';
export {SKILL_NAME_RE as SKILL_NAME_PATTERN} from '../skill-name.mjs';
export const DISABLED_PREFIX='_disabled-';
export const yes=process.argv.slice(2).includes('--yes');

export function fail(x,c=1){
  const error=new Error(String(x));
  error.exitCode=c;
  throw error;
}

// The exact devDependency is the single pin, also inspected offline by the path contract.
const installerVersion=JSON.parse(fs.readFileSync(new URL('../../../package.json',import.meta.url),'utf8')).devDependencies.skills;
export const installerOverrideIgnored=Boolean(process.env.SKILLS_CLI_SPEC&&process.env.PITBOX_DEBUG!=='1');
export const skillsCliSpec=(process.env.PITBOX_DEBUG==='1'&&process.env.SKILLS_CLI_SPEC)||`skills@${installerVersion}`;

export const installerOverrideActive=process.env.PITBOX_DEBUG==='1'&&Boolean(process.env.SKILLS_CLI_SPEC);
export const installerOverrideWarning=installerOverrideIgnored?'SKILLS_CLI_SPEC ignored; only honoured with PITBOX_DEBUG=1.':installerOverrideActive?`installer-override-active: executing ${skillsCliSpec} instead of skills@${installerVersion}`:null;

export const isUnusableInstall=kind=>['broken','invalid'].includes(kind);

export const isLegacyInstallId=id=>id.endsWith('-legacy');

export const records=()=>loadWorkspace(root);

export const nowIso=()=>new Date().toISOString();

// Scope contains stable facts: diagnostic codes and relative source paths, resolved write targets, and no rendered messages or temporary paths.
export function planReference(command,stableScope){return sha256(JSON.stringify([command,stableScope]));}

export function checkPlanReference(opts,actual){
  if(opts.requirePlan&&!opts.json)fail('--require-plan requires --json');
  if(opts.expect!==undefined&&!/^[0-9a-f]{64}$/.test(String(opts.expect)))fail('--expect requires a 64-character plan_ref');
  if(opts.yes&&(opts.requirePlan||opts.expect!==undefined)&&opts.expect!==actual){
    // A plan_ref binds the preview's options too: an apply without the preview's --accept-findings is a different plan.
    const sameOptions='Apply with exactly the options of the preview (for example --accept-findings), or preview again.';
    if(opts.acceptFindings)throw Object.assign(new Error('Plan changed after findings review.'),{code:'plan-stale',hint:sameOptions});
    const command=opts.json?undefined:previewCommand();
    const hint=command?'Request a fresh preview: '+command:command===null?windowsCommandUnavailable:sameOptions;
    throw Object.assign(new Error('Plan changed or --expect missing; request a fresh preview.'),{code:'plan-stale',hint});
  }
}

export function actionLock(file='ui-actions.lock',{structured=false}={}){
  if(file==='ui-actions.lock'&&ownsOperationLock(root))return {release(){}};
  const lockFile=path.join(root,'private','local',file);
  const command=process.argv.slice(2, ['registry','requests','pack','provenance','harness'].includes(process.argv[2])?4:3).join(' ');
  const recoverOwner=file==='ui-actions.lock'&&fs.existsSync(lockFile)?interruptedLockOwner(root):undefined;
  const lock=acquireLock(lockFile,{staleMs:ACTION_LOCK_STALE_MS,command,recoverOwner});
  if(lock.locked){
    if(!lock.code)throw busyLockDiagnostic(lockFile);
    const message=actionLockMessage(lockFile,lock);
    if(structured||process.argv.includes('--json'))throw Object.assign(new Error(message),{code:lock.code||'workspace-busy',
      hint:actionLockHint(lock)});
    fail(message);
  }
  return lock;
}

export function beginOperation(kind,label,total,opts,heldLock){
  const lock=heldLock||actionLock('ui-actions.lock',{structured:true});
  try{startOperation(root,kind,label,total,opts,lock);}
  catch(error){if(!heldLock)lock.release();throw error;}
}

export function opsLogFile(workspaceRoot=root){return path.join(workspaceRoot,'registry','operations.jsonl');}

// via records the channel of the change next to the actor label (terminal, ui, non-interactive, request-approval);
// inherited: true marks a channel handed over by a parent run; request_id names the approved agent request.
export function opsAppend({command,skill,harnesses=[],result,actor=resolveActor(),via=resolveVia(),request_id=requestApproval()?.request_id,
  reviewed,op,detail,cleared,workspaceRoot=root}){
  try{
    const file=opsLogFile(workspaceRoot);
    if(op)assertUnlinkedPath(file);
    const inherited=Boolean(inheritedChannel());
    const entry={ts:nowIso(),agent:'pitbox',actor,via,...(inherited?{inherited}:{}),...(request_id?{request_id}:{}),machine:os.hostname(),
      command,skill,harnesses,result,...(cleared!==undefined?{cleared}:{}),...(reviewed?{reviewed}:{}),...(op?{op,detail}:{})};
    fs.appendFileSync(file,JSON.stringify(entry)+'\n',{encoding:'utf8',mode:0o600});
    return true;
  }catch(error){
    if(reviewed)throw Object.assign(new Error('Pitbox could not record the findings approval.',{cause:error}),{
      code:'failed',hint:'Check access to the workspace operations log, then preview again.'
    });
    console.error(redact(`WARN ops log append failed: ${error.message}`,{hideUrls:true}));
    return false;
  }
}

export function registryHarnesses(){
  let doc;
  try{doc=readYaml(registryFile(root,'harnesses'));}catch(e){fail(`harnesses unreadable: ${e.message}`);}
  return Object.fromEntries(Object.entries(doc?.harnesses||{}).filter(([id])=>isSyncHarnessId(id)));
}

export function defaultTargets(){
  const hs=registryHarnesses();
  return Object.entries(hs).filter(([,h])=>h?.enabled===true).map(([id])=>id);
}

export function skill(name,rs=records()){
  if(!name)fail('Missing skill name. Find it with pitbox search and a word from its name, or run pitbox sync in a terminal to choose.');
  const r=rs.find(x=>x.manifest?.name===name);
  if(!r){
    const near=findNearCollisions(name,rs.map(x=>x.manifest?.name).filter(Boolean));
    const tip=near.length?`. Did you mean ${near.slice(0,5).join(', ')}?`:'. Search for it with pitbox search and a word from its name.';
    fail(`Unknown skill: ${name}${tip}`);
  }
  return r;
}

export function printV(v){for(const w of v.warnings)console.log('WARN ',w);for(const e of v.errors)console.error('ERROR',e);console.log(`${v.errors.length?'FAIL':'PASS'} ${v.records.length} discovered Skill dir(s), ${v.errors.length} errors`);}

export function readPreview(rows,full){
  return full?rows:rows.slice(0,20);
}

export function requireValidWorkspace(validation,jsonMode=false){
  if(!validation.errors.length)return;
  if(!jsonMode)printV(validation);
  fail(`Workspace validation failed: ${validation.errors.join('; ')}`);
}

export async function confirm(q){
  if(yes)return true;
  if(!isInteractive())fail('Nothing changed. Review the plan above, then run the same command with --yes to apply.');
  const rl=readline.createInterface({input,output});
  try{
    const answer=['y','yes'].includes((await rl.question(`${q} [y/N] `)).trim().toLowerCase());
    if(answer)recordConfirmation('terminal');
    return answer;
  }finally{rl.close();}
}

const windowsCommandUnavailable='Apply command unavailable on Windows: these arguments cannot be safely quoted for PowerShell, cmd.exe and Git Bash together. Nothing applied. Request the same preview with --json using an argument array (shell: false); review data.plan_ref, then pass the original arguments with --yes --expect <plan_ref> through that array.';
const unsafeSourceRetry='Use a source without credentials, queries or fragments, then preview again.';
const shellArgument=value=>{
  if(/^[a-zA-Z0-9_./:=,@+-]+$/.test(value))return value;
  // Double quotes work in PowerShell, cmd.exe and Bash for ordinary paths,
  // including spaces and apostrophes. More complex values require POSIX quoting;
  // do not present that as a runnable command on Windows.
  // Through npm's .cmd shim PowerShell drops the quotes around an argument without whitespace, so a cmd.exe
  // metacharacter in it would split the line: no runnable command on Windows then.
  if(process.platform==='win32'&&/[&|<>^]/.test(value)&&!/\s/.test(value))return null;
  if(!/["$`%!\r\n]/.test(value)&&!/\\(?:\\|$)/.test(value))return '"'+value+'"';
  if(process.platform==='win32')return null;
  return "'"+value.replaceAll("'","'\\''")+"'";
};
export function previewCommand({json=false,apply=false,args:tokens=process.argv.slice(2)}={}){
  const [command]=tokens;
  let intake=command==='add'||command==='ingest-from';
  const sourceFlag=command==='update'?'--from':command==='provenance'?'--url':null;
  const input=tokens.filter(token=>token!=='--yes');
  const args=[];
  for(let i=0;i<input.length;i++){
    let token=input[i];
    if(token==='--expect'){i++;continue;}
    if(apply&&token==='--check'||!json&&['--json','--require-plan'].includes(token)||token.startsWith('--expect='))continue;
    if(command==='provenance'&&token==='--labels-map-file'){
      args.push(token,'LABELS_MAP_FILE');
      i++;
      continue;
    }
    if(command==='provenance'&&token.startsWith('--labels-map-file='))token='--labels-map-file=LABELS_MAP_FILE';
    try{
      if(sourceFlag&&token===sourceFlag){
        args.push(token);
        token=sanitizeOriginUrl(input[++i],{allowLocalPath:true});
      }else if(sourceFlag&&token.startsWith(sourceFlag+'=')){
        token=sourceFlag+'='+sanitizeOriginUrl(token.slice(sourceFlag.length+1),{allowLocalPath:true});
      }else if(intake&&i>0){
        if(/^(-s|--(?:category|rename|skill|install|severity|sort))$/.test(token)){
          args.push(token);
          token=input[++i];
        }else if(!token.startsWith('--')){
          token=intakeSourceForOutput(token);
          intake=false;
        }
      }
    }catch{return undefined;}
    if(token===undefined)return undefined;
    const argument=shellArgument(token);
    if(argument===null)return null;
    args.push(argument);
  }
  return 'pitbox '+args.join(' ');
}

export function textPlanLines(preview,lines=[],{applied=false,args}={}){
  const plan=preview.plan||[];
  const steps=plan.flatMap(item=>item.steps||item.assessments?.map(step=>({...step,type:step.action,target:`${step.name} -> ${item.target}`}))||[item]);
  const applicable=!preview.errors?.length&&preview.data?.changed!==false&&steps.some(item=>!['skip','already-installed','already-absent'].includes(item.type)&&(item.type!=='projection'||preview.command==='registry build')&&(item.type!=='check-update'||item.changed));
  const result=lines.filter(line=>!/^Next: /.test(line));
  if(!result.some(line=>/^PLAN /.test(line)))result.unshift(...plan.filter(item=>item.type!=='skip').map(item=>{
    const skills=item.type==='sync-batch'?(item.assessments||item.skills.map(name=>({name}))).map(step=>step.name+(step.action?` (${step.action})`:'')):[];
    const detail=skills.length?skills.slice(0,20).join(', ')+(skills.length>20?`, and ${skills.length-20} more`:''):item.detail;
    return 'PLAN '+(item.type||'write')+': '+(item.target||item.name)+(detail?': '+detail:'');
  }));
  for(const item of steps){
    if(item.type==='skip')result.push(`SKIP ${item.target||item.name}: ${item.reason||'No applicable change.'}`);
    if(item.type==='projection'&&!result.some(line=>line.startsWith('PLAN projection: '+item.target)))result.push('PLAN projection: '+item.target);
    for(const kind of ['added','changed','removed'])if(item.diff?.[kind]?.length)result.push(`  ${kind}: ${item.diff[kind].join(', ')}`);
    if(item.backup_dir)result.push('Backup: '+item.backup_dir);
    else if(item.backup_note)result.push('Backup: '+item.backup_note);
  }
  for(const warning of preview.warnings||[]){
    if(warning.type==='scan-finding'&&lines.includes('Summary'))continue;
    const message=String(warning.message||warning.hint||warning.type).split('\n')[0];
    if(!result.some(line=>/^(WARN|SKIP)\b/.test(line)&&line.includes(message)))result.push(`WARN ${warning.type==='install-conflict'?'install-conflict: ':''}${message}`);
  }
  if(!applied&&applicable&&preview.data?.plan_ref){
    const command=previewCommand({apply:true,args});
    // Rendering stays side-effect-free: some JSON report callers eagerly build these lines.
    result.push(command?'Next: '+command+' --yes --expect '+preview.data.plan_ref:command===null?windowsCommandUnavailable:unsafeSourceRetry);
  }
  return result;
}

function publicOutput(opts,value){
  return redact(value,{keepLocalPaths:!opts.acceptFindings,hideUrls:!!opts.acceptFindings,untrusted:[process.env.PITBOX_ACTOR]});
}

export async function previewOrConfirm(opts,preview,question,lines=[]){
  if(opts.json&&!opts.yes){
    emit(envelope(preview));
    return 'preview';
  }
  if(opts.json)return 'apply';
  const reviewLines=textPlanLines(preview,lines,{applied:opts.yes});
  for(const line of scanSectionsFirst(publicOutput(opts,reviewLines)))console.log(line);
  if([windowsCommandUnavailable,unsafeSourceRetry].includes(reviewLines.at(-1)))return 'preview';
  if(!opts.yes&&!isInteractive()&&preview.data?.plan_ref)return 'preview';
  return await confirm(publicOutput(opts,question))?'apply':'cancelled';
}

export function report(opts,result,lines){
  if(opts.json)emit(envelope(result));
  else{
    recordCliResult(envelope(result));
    for(const line of scanSectionsFirst(publicOutput(opts,[lines].flat())))console.log(line);
  }
}

export function emitFailure(command,errors,extra={}){
  emit(envelope({command,errors,...extra}));
  process.exitCode=1;
}

export function parseSkillLoose(text){
  return parseSkill(text);
}
