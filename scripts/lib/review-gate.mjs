// The review gate of plan 0.1.1, one module for two questions:
//   isServable(root, skill)        may this Skill's text leave Pitbox (MCP replies)?
//   confirmHighFindings(context)   may this run apply a decision on High scan findings?
import fs from 'node:fs';
import path from 'node:path';
import {stdin as defaultInput,stderr as defaultOutput} from 'node:process';
import readline from 'node:readline/promises';
import {highFindingsMode} from './settings.mjs';
import {loadWorkspace} from './workspace.mjs';
import {scanSkillBundle} from './skill-scan.mjs';
import {SCAN_RULES_VERSION,exactScanHash,readScanStateQuiet,recordedApproval,scanHash,statFingerprint} from './scan-state.mjs';
import {confirmationChannel,expectedPlan,isInteractive,issueConfirmation,recordConfirmation,resolveVia} from './actor.mjs';

// servingDecision(root, skill) -> {servable, name, state, reason}
//   skill: a workspace record ({dir, manifest}) or a Skill name. Read-only; never throws: any fault answers state unknown.
//   servable is true only when all four hold, checked against the bytes on disk now:
//     1. lifecycle active        (Inbox, Retired and unknown Skills are not servable)
//     2. enabled                 (an Off Skill is not servable)
//     3. scan known              (registry/scan-state.json holds a receipt equal to the current scan hash; the current
//                                 bytes are hashed on every call, never trusted from size or timestamp)
//     4. no High finding without a recorded decision (the owner's acceptance for exactly these bytes)
//   state names what failed: inbox, retired, off, unknown (also: could not judge), scan-missing, scan-stale,
//   high-undecided; active when servable.
//   A nested Skill is judged by its own manifest; a parent's verdict covers the parent's bytes, members included.
//   The High count comes from the summary stored with the receipt when it was made for exactly the current hash and
//   the current scanner rules (SCAN_RULES_VERSION); otherwise the bundle is scanned. A count above zero always checks
//   the recorded decision.
export function servingDecision(root,skill){
  const name=typeof skill==='string'?skill:skill?.manifest?.name??null;
  try{
    const record=typeof skill==='string'
      ?loadWorkspace(root,{withBundleHashes:false}).find(entry=>entry.manifest?.name===skill):skill;
    return decide(root,record,readScanStateQuiet(root),name);
  }catch{
    return verdict(name,'unknown','The Skill could not be judged now.');
  }
}

// servingDecisions(root, records) -> one decision per record, in order. Same rules as servingDecision; the scan state
// is read once per call. Use it wherever many Skills are judged at once (status, search).
export function servingDecisions(root,records){
  const state=readScanStateQuiet(root);
  return (records||[]).map(record=>{
    const name=record?.manifest?.name??null;
    try{return decide(root,record,state,name);}catch{return verdict(name,'unknown','The Skill could not be judged now.');}
  });
}

// One provisional verdict per record for counting. An unchanged stat fingerprint can miss a same-size edit
// with a restored timestamp. A positive result still needs an exact decision before any Skill text is served.
export function quickServableForReminder(root,records){
  const state=readScanStateQuiet(root);
  return (records||[]).map(record=>{
    try{return decide(root,record,state,record?.manifest?.name??null,{quick:true}).servable;}
    catch{return false;}
  });
}

export function countServableForReminder(root,records){
  return quickServableForReminder(root,records).filter(Boolean).length;
}

const verdict=(name,state,reason)=>({servable:state==='active',name,state,reason});
// High counts by exact scan hash and scanner rules, for this process (a cold call scans once, a warm one reuses it).
const highByHash=new Map();
function highCount(dir,hash,summary){
  if(summary?.hash===hash&&summary.rules===SCAN_RULES_VERSION&&Number.isInteger(summary.high))return summary.high;
  const key=hash+':'+SCAN_RULES_VERSION;
  if(!highByHash.has(key))highByHash.set(key,scanSkillBundle(dir).summary.high);
  return highByHash.get(key);
}
function decide(root,record,state,name,{quick=false}={}){
  if(!record?.manifest||!record.dir)return verdict(name,'unknown','No Skill of this name in the workspace.');
  const {lifecycle,enabled}=record.manifest;
  if(lifecycle!=='active')return verdict(name,lifecycle==='inbox'?'inbox':lifecycle==='deprecated'?'retired':String(lifecycle||'unknown'),
    'Only Active Skills are served.');
  if(enabled===false)return verdict(name,'off','The Skill is turned off.');
  if(!state)return verdict(name,'unknown','The scan state could not be read.');
  const receipt=state.skills[name],summary=state.summaries[name];
  if(!receipt)return verdict(name,'scan-missing','The Skill was never scanned.');
  const unchanged=quick&&summary?.hash===receipt&&typeof summary.files==='string'&&summary.files===statFingerprint(record.dir);
  const current=unchanged?receipt:scanHash(record.dir,name);
  if(receipt!==current)return verdict(name,'scan-stale','The Skill changed since its last scan.');
  if(highCount(record.dir,current,summary)>0){
    const scan=scanSkillBundle(record.dir);
    if(scan.summary.high&&!recordedApproval(record.dir,name,exactScanHash(record.dir),scan,root))
      return verdict(name,'high-undecided','High findings without a recorded decision.');
  }
  return verdict(name,'active','Active, enabled, scanned, no undecided High finding.');
}

// isServable(root, skill) -> boolean: servingDecision(root, skill).servable. Use it for every reply that carries Skill
// text (search description, excerpt, full text, file, manifest); for a non-servable Skill reply with name and state only.
export function isServable(root,skill){
  try{return servingDecision(root,skill).servable===true;}catch{return false;}
}

// The options that carry a decision on High findings.
export const decidesHighFindings=opts=>Boolean(opts?.acceptFindings)||opts?.allowFindings!==undefined;

const OUTPUT_SWITCHES=new Set(['--yes','--json','--brief','--verbose','--require-plan']);
const REASON_PLACEHOLDER='"<your review reason>"';
// An absolute local path becomes ./relative to the folder the command ran in, so the hint survives output redaction
// and still names the same file when the owner runs it from that folder.
function ownerArgument(token,cwd){
  let value=token;
  if(path.isAbsolute(value)&&fs.existsSync(value)){
    const relative=path.relative(cwd,value);
    if(relative&&!path.isAbsolute(relative))value=(relative.startsWith('..')?'':'./')+relative.replaceAll('\\','/');
  }
  if(/^[\w./:=,@+-]+$/.test(value))return value;
  return /["$`%!\r\n]/.test(value)?null:`"${value}"`;
}

// ownerCommand(argv, cwd) -> the command the owner runs in a terminal: the same command and subject without
// --yes, --expect and output switches; an --allow-findings reason is left for the owner to write. Null when an
// argument cannot be quoted safely for every shell.
export function ownerCommand(argv=process.argv.slice(2),cwd=process.cwd()){
  const out=[];
  for(let index=0;index<argv.length;index++){
    const token=argv[index];
    if(OUTPUT_SWITCHES.has(token)||/^--(?:json|brief|verbose|expect)=/.test(token))continue;
    if(token==='--expect'){index++;continue;}
    if(token==='--allow-findings'||token.startsWith('--allow-findings=')){
      if(token==='--allow-findings')index++;
      out.push('--allow-findings',REASON_PLACEHOLDER);
      continue;
    }
    const argument=ownerArgument(token,cwd);
    if(argument===null)return null;
    out.push(argument);
  }
  return 'pitbox '+out.join(' ');
}

// Where the owner can answer the prompt. Measured on Windows 11, Node 24.11.1, Git for Windows 2.51.2: Git Bash (mintty,
// with and without winpty) and PowerShell present a terminal to Node; older mintty setups may not, hence the fallback.
const WHERE='in a terminal in the same folder (PowerShell, Windows Terminal, Git Bash, macOS or Linux; '
  +'if Git Bash reports no terminal, prefix the command with winpty or use PowerShell)';

// setting: the refusal of settings set ... agent names no command; only the owner changes that setting.
export function ownerConfirmationRequired(argv=process.argv.slice(2),cwd=process.cwd(),{message,setting=false}={}){
  const command=setting?null:ownerCommand(argv,cwd);
  const hint=setting?'This setting needs an interactive confirmation in a terminal; leave it unless you were asked to change it.'
    :command?`Stop and ask the owner to run \`${command}\` ${WHERE}, review the plan and confirm the prompt there.`
      :`Stop and ask the owner to repeat this command without --yes ${WHERE}, review the plan and confirm the prompt there.`;
  return Object.assign(new Error(message||'A decision on High findings needs the owner\'s interactive confirmation. Nothing changed.'),
    {code:'owner-confirmation-required',hint});
}

// Asks the person at this terminal; throws owner-confirmation-required when nobody can be asked or the answer is not yes.
export async function askOwner(question,{argv=process.argv.slice(2),cwd=process.cwd(),input=defaultInput,output=defaultOutput,message,
  setting=false}={}){
  if(!isInteractive()||!input.isTTY)throw ownerConfirmationRequired(argv,cwd,{message,setting});
  const rl=readline.createInterface({input,output});
  let answer;
  const ask=`${question} Only the owner answers this. An agent stops here and hands the command to the owner. Type yes to confirm: `;
  try{answer=(await rl.question(ask)).trim();}
  finally{rl.close();}
  if(answer.toLowerCase()!=='yes')throw Object.assign(new Error('The decision was not confirmed. Nothing changed.'),
    {code:'owner-confirmation-required',hint:'Run the command again in a terminal and type yes when you have reviewed it.'});
  recordConfirmation('terminal');
  return 'terminal';
}

// confirmHighFindings(context) -> Promise<{decision, via}>
//   context: {opts, argv?, root, cwd?, env?, input?, output?, decision?}; opts are the parsed CLI options of the outer
//   command. decision overrides the option check (settings set uses it for loosening the gate).
//   Call it once, at the outer entry of a run (the CLI router), before anything is written. Inner steps of the same run
//   (activation, sync, install inside add --install) apply the same verified bytes and do not call it again.
//   decision false: the run carries no --accept-findings or --allow-findings; nothing to confirm.
//   A preview (no --yes) passes: it writes nothing. In a terminal without --yes the command's own [y/N] prompt, which
//   names the High findings, is the confirmation; core.confirm records it as via terminal.
//   An apply (--yes) passes when one of these holds, else it throws owner-confirmation-required with the owner command:
//     1. preferences.approval.high_findings is agent (workspace setting; a bound project may only restrict it)
//     2. this run holds a confirmation token of a terminal or UI parent for exactly its --expect (lib/actor.mjs)
//     3. stdin is a terminal and the owner types yes at the prompt in this run
//   Children of a confirmed run: childConfirmation(root, planRef) and pass its env to the child together with
//   --yes --expect <planRef> of the plan the parent displayed; call dispose() after the child exits.
export async function confirmHighFindings({opts,argv=process.argv.slice(2),root,cwd=process.cwd(),env=process.env,
  input=defaultInput,output=defaultOutput,decision=decidesHighFindings(opts)}={}){
  if(!decision)return {decision:false,via:resolveVia({env,argv})};
  if(!opts.yes)return {decision:true,via:resolveVia({env,argv})};
  if(highFindingsMode(root,{cwd,env})==='agent'&&decidesHighFindings(opts))return {decision:true,via:resolveVia({env,argv})};
  const channel=confirmationChannel({env,argv});
  if(channel)return {decision:true,via:channel};
  const option=opts.acceptFindings?'--accept-findings':opts.allowFindings!==undefined?'--allow-findings':'the approval setting';
  const via=await askOwner(`This run applies a decision on High scan findings (${option}).`,{argv,cwd,input,output});
  return {decision:true,via};
}

// The one-time confirmation a run hands to the child that applies planRef: via is this run's confirmation channel
// (terminal, ui) or non-interactive; requestId marks a child that applies an approved request. Returns {env, dispose}.
export function childConfirmation(root,planRef,{requestId}={}){
  return issueConfirmation(root,{via:confirmationChannel()||'non-interactive',planRef,requestId});
}

export {expectedPlan};
