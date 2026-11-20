import {scanSectionsFirst} from '../scan-report.mjs';
import {readBoundedFile} from '../hashing.mjs';
import {resolveActor} from '../actor.mjs';
// Shared CLI bootstrap: workspace root, limits and the error helper used by every command module.
import fs from 'node:fs';
import {stdin as input,stdout as output} from 'node:process';
import readline from 'node:readline/promises';
import os from 'node:os';
import path from 'node:path';
import {acquireLock,actionLockMessage,ACTION_LOCK_STALE_MS} from '../concurrency.mjs';
import {findNearCollisions} from '../conflict.mjs';
import {envelope,emit} from '../json-envelope.mjs';
import {parseFrontmatterLoose} from '../naming.mjs';
import {loadWorkspace,parseSkill,readYaml,registryFile,sha256} from '../workspace.mjs';

export {PACKAGE_DIR} from '../workspace.mjs';

import {resolveWorkspace} from '../workspace-root.mjs';
export {isWorkspace,defaultWorkspace} from '../workspace-root.mjs';
const workspace=resolveWorkspace();
export const root=workspace.root;
export const NO_WORKSPACE_MESSAGE=workspace.error||'No Pitbox workspace found in this directory, its parents or ~/pitbox. Run `pitbox init [path]` to create one, or set PITBOX_ROOT to an existing workspace.';
export const GIT_BIN='git';
export const GIT_CLONE_TIMEOUT_MS=2*60*1000;
export const SKILLS_CLI_TIMEOUT_MS=3*60*1000;
export {ACTION_LOCK_STALE_MS} from '../concurrency.mjs';
export const SKILL_NAME_PATTERN=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DISABLED_PREFIX='_disabled-';
export const yes=process.argv.slice(2).includes('--yes');

// Commands throw; main() renders the message (JSON envelope under --json) and sets the exit code.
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

export function planReference(command,scope){return sha256(JSON.stringify([command,scope]));}

export function checkPlanReference(opts,actual){
  if(opts.requirePlan&&!opts.json)fail('--require-plan requires --json');
  if(opts.expect!==undefined&&!/^[0-9a-f]{64}$/.test(String(opts.expect)))fail('--expect requires a 64-character plan_ref');
  if(opts.yes&&(opts.requirePlan||opts.expect!==undefined)&&opts.expect!==actual)fail('Plan changed or --expect missing; request a fresh preview: '+previewCommand({json:opts.json}));
}

export function actionLock(file='ui-actions.lock'){
  const lockFile=path.join(root,'private','local',file);
  const command=process.argv.slice(2, ['registry','requests','pack','provenance','harness'].includes(process.argv[2])?4:3).join(' ');
  const lock=acquireLock(lockFile,{staleMs:ACTION_LOCK_STALE_MS,command});
  if(lock.locked)fail(actionLockMessage(lockFile,lock));
  return lock;
}

export function opsLogFile(){return path.join(root,'registry','operations.jsonl');}

export function opsAppend({command,skill,harnesses=[],result,actor=resolveActor()}){
  try{
    const entry={ts:nowIso(),agent:'pitbox',actor,machine:os.hostname(),command,skill,harnesses,result};
    fs.appendFileSync(opsLogFile(),JSON.stringify(entry)+'\n','utf8');
  }catch(e){console.error(`WARN ops log append failed: ${e.message}`);}
}

export function registryHarnesses(){
  let doc;
  try{doc=readYaml(registryFile(root,'harnesses'));}catch(e){fail(`harnesses unreadable: ${e.message}`);}
  return doc?.harnesses||{};
}

export function defaultTargets(){
  const hs=registryHarnesses();
  return Object.entries(hs).filter(([,h])=>h?.enabled===true).map(([id])=>id);
}

export function skill(name,rs=records()){
  if(!name)fail('Missing skill name. Run pitbox search <query> or pitbox sync in a terminal to choose.');
  const r=rs.find(x=>x.manifest?.name===name);
  if(!r){const near=findNearCollisions(name,rs.map(x=>x.manifest?.name).filter(Boolean));fail(`Unknown skill: ${name}${near.length?`. Did you mean ${near.slice(0,5).join(', ')}?`:'. Run pitbox search <query>.'}`);}
  return r;
}

export function printV(v){for(const w of v.warnings)console.log('WARN ',w);for(const e of v.errors)console.error('ERROR',e);console.log(`${v.errors.length?'FAIL':'PASS'} ${v.records.length} discovered Skill dir(s), ${v.errors.length} errors`);}

export function requireValidWorkspace(validation,jsonMode=false){
  if(!validation.errors.length)return;
  if(!jsonMode)printV(validation);
  fail(`Workspace validation failed: ${validation.errors.join('; ')}`);
}

export async function confirm(q){
  if(yes)return true;
  if(!process.stdin.isTTY)fail('Nothing changed. Review the plan above, then run the same command with --yes to apply.');
  const rl=readline.createInterface({input,output});
  try{return ['y','yes'].includes((await rl.question(`${q} [y/N] `)).trim().toLowerCase());}
  finally{rl.close();}
}

// Keep the plan and the exact apply command visible in every text review.
const windowsCommandUnavailable='Apply command unavailable on Windows: these arguments cannot be safely quoted for PowerShell, cmd.exe and Git Bash together. Nothing applied. Request the same preview with --json using an argument array (shell: false); review data.plan_ref, then pass the original arguments with --yes --expect <plan_ref> through that array.';
const shellArgument=value=>{
  if(/^[a-zA-Z0-9_./:=,@+-]+$/.test(value))return value;
  // Double quotes work in PowerShell, cmd.exe and Bash for ordinary paths,
  // including spaces and apostrophes. More complex values require POSIX quoting;
  // do not present that as a runnable command on Windows.
  if(!/["$`%!\r\n]/.test(value)&&!/\\(?:\\|$)/.test(value))return '"'+value+'"';
  if(process.platform==='win32')return null;
  return "'"+value.replaceAll("'","'\\''")+"'";
};
function previewCommand({json=false,apply=false,args:tokens=process.argv.slice(2)}={}){
  const args=[];
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i];
    if(token==='--expect'){i++;continue;}
    if(token==='--yes'||apply&&token==='--check'||!json&&['--json','--require-plan'].includes(token)||token.startsWith('--expect='))continue;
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
    const message=String(warning.message||warning.hint||warning.type).split('\n')[0];
    if(!result.some(line=>/^(WARN|SKIP)\b/.test(line)&&line.includes(message)))result.push(`WARN ${warning.type==='install-conflict'?'install-conflict: ':''}${message}`);
  }
  if(!applied&&applicable&&preview.data?.plan_ref){
    const command=previewCommand({apply:true,args});
    // Rendering stays side-effect-free: some JSON report callers eagerly build these lines.
    result.push(command===null?windowsCommandUnavailable:'Next: '+command+' --yes --expect '+preview.data.plan_ref);
  }
  return result;
}

// JSON without --yes emits the preview envelope; text mode prints the plan lines and asks.
export async function previewOrConfirm(opts,preview,question,lines=[]){
  if(opts.json&&!opts.yes){
    emit(envelope(preview));
    return 'preview';
  }
  if(opts.json)return 'apply';
  const reviewLines=textPlanLines(preview,lines,{applied:opts.yes});
  for(const line of scanSectionsFirst(reviewLines))console.log(line);
  if(reviewLines.at(-1)===windowsCommandUnavailable)return 'preview';
  if(!opts.yes&&!process.stdin.isTTY&&preview.data?.plan_ref)return 'preview';
  return await confirm(question)?'apply':'cancelled';
}

// Final outcome: the envelope under --json, otherwise the human-readable lines.
export function report(opts,result,lines){
  if(opts.json)emit(envelope(result));
  else for(const line of scanSectionsFirst([lines].flat()))console.log(line);
}

// JSON failure envelope that sets a failing exit code without throwing.
export function emitFailure(command,errors,extra={}){
  emit(envelope({command,errors,...extra}));
  process.exitCode=1;
}

export function extractSkillName(dir){
  let fm={};
  try{fm=parseFrontmatterLoose(readBoundedFile(path.join(dir,'SKILL.md'),'utf8'));}catch(error){if(error.code==='scan-limit')throw error;}
  const name=typeof fm.name==='string'?fm.name.trim():'';
  if(name)return name;
  return path.basename(dir).toLowerCase().replaceAll(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'unnamed-skill';
}

export function parseSkillLoose(text){
  return parseSkill(text);
}
