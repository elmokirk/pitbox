import {countOf,isSkillName} from '../skill-name.mjs';
import {targetName} from '../harness-paths.mjs';
import {previewCommand} from './core.mjs';
import {ownerCommand} from '../review-gate.mjs';
import {isWithheldFinding,withheldFindingNote} from '../scan-report.mjs';

const OWNER_DECIDES='High findings: the owner decides. Show them; the owner runs the preview with --accept-findings in a terminal and '+
  'confirms';

// A cut line ends at a word boundary with an ellipsis, so no flag or name is cut in half.
const oneLine=(value,limit=96)=>{
  const text=String(value??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
  if(text.length<=limit)return text;
  const cut=text.slice(0,limit-1),space=cut.lastIndexOf(' ');
  return (space>limit/2?cut.slice(0,space):cut)+'…';
};
const paths=new Set(['add','ingest-from','edit','sync','update','adopt','activate','deactivate','skill-file','skill-files']);
const sampleSize=3;
const replacementWarningLimit=600;

export function briefCommand(command){
  const [route]=command.split(' ');
  return paths.has(route)?route:oneLine(command,48);
}

// Each Skill once; a truncated list says how many it hides, and Off Skills are marked so none looks missing.
function namesLine(label,total,rows,all){
  const named=[...new Map(rows.filter(row=>isSkillName(row?.name??row?.target)).map(row=>[row.name??row.target,row])).values()];
  const shown=all?named:named.slice(0,sampleSize),off=named.filter(row=>row.enabled===false).length;
  const first=shown.map(row=>(row.name??row.target)+(row.enabled===false?' (off)':'')).join(', ');
  return label+' '+total+(off?` (${off} off)`:'')+(first?': '+first:'')+(named.length>shown.length?` +${named.length-shown.length} more`:'');
}

// Done and skipped names of a batch, so an agent can report a partial result without --json.
const nameList=names=>{const valid=names.filter(isSkillName);return valid.slice(0,10).join(', ')+(valid.length>10?` +${valid.length-10}`:'');};
function outcomes(data,updated){
  const items=Array.isArray(data?.items)?data.items:[];
  const done=updated??items.filter(item=>item?.status==='succeeded').map(item=>item.skill);
  const skipped=items.filter(item=>item?.status&&item.status!=='succeeded').map(item=>item.skill);
  return skipped.length?{...(done.length?{done:nameList(done)}:{}),skipped:nameList(skipped)}:{};
}

// The apply command repeats the preview's arguments exactly as given (a plan binds a source as typed), quoted for
// PowerShell, cmd.exe and Git Bash together; previewCommand returns null when no such quoting exists.
function applyCommand(planRef,args){
  let command;
  try{command=previewCommand({apply:true,...(args?{args}:{})});}catch{command=undefined;}
  if(command)return `${command} --yes --expect ${planRef}`;
  // A local path ending in a backslash cannot be quoted for every shell; the same folder without it can.
  const given=args??process.argv.slice(2);
  if(command===null&&given.some(arg=>/\\$/.test(arg))){
    let preview;
    try{preview=previewCommand({args:given.map(arg=>/\\$/.test(arg)?arg.replace(/\\+$/,''):arg)});}catch{preview=null;}
    if(preview)return preview;
  }
  return command===null?'No safe command line for these arguments on Windows: repeat the preview with --json as an argument array, '+
    'then apply with --yes --expect <plan_ref>.'
    :'The source holds credentials, a query or a fragment: use a plain source, then preview again.';
}

function findingsCommand(args=process.argv.slice(2)){
  const previewArgs=args.filter((arg,index)=>args[index-1]!=='--severity'&&!/^--(?:brief|verbose|severity)(?:=|$)/.test(arg));
  const command=previewCommand({args:previewArgs});
  return command?`${command} --json --verbose`:null;
}

function ownerFields(cmd,argv,data,blocked=[]){
  if(argv[0]!==cmd.split(' ')[0])return {};
  const request=data?.request;
  const selection=argv.some(arg=>/^--(?:source|clean-inbox|selection-stdin)(?:=|$)/.test(arg));
  const target=cmd==='requests approve'&&request?.action==='activate'?request.skill
    :cmd==='activate'&&selection?blocked.find(isSkillName):null;
  let acceptArgs;
  if(isSkillName(target))acceptArgs=['activate',target,'--accept-findings'];
  else if(['add','ingest-from'].includes(cmd)||cmd==='activate'&&!selection
    ||cmd==='adopt'&&!argv.includes('--activate')&&!argv.includes('--catalog')
    ||cmd==='requests approve'&&request?.action==='install-source'){
    acceptArgs=argv.includes('--accept-findings')?argv:[...argv,'--accept-findings'];
  }
  const command=acceptArgs&&ownerCommand(acceptArgs);
  return command&&command.length<=300?{owner_command:command}:{};
}

// The restore steps of a command that deleted or replaced Skill bytes (data.restore[], per batch item data.items[].restore[]):
// every command is kept whole, the first three listed and the total named when there are more.
function restoreSteps(data){
  const steps=[...(Array.isArray(data?.restore)?data.restore:[]),
    ...(Array.isArray(data?.items)?data.items:[]).flatMap(item=>Array.isArray(item?.restore)?item.restore:[])]
    .filter(step=>typeof step?.command==='string'&&step.command);
  return steps.length?{restore:steps.slice(0,3).map(step=>step.command),...(steps.length>3?{restore_count:steps.length}:{})}:{};
}

// A finding whose text is withheld keeps one bounded line with rule, file and line; the text itself never appears.
function withheldLine(findings){
  const finding=findings.find(item=>item&&isWithheldFinding(item));
  return finding?oneLine(`${finding.rule} ${finding.file??finding.skill??'?'}:${finding.line??'?'} ${withheldFindingNote}`,120):null;
}
// Short codes that every return keeps: the withheld finding line and a workspace chosen by walking up.
function standingWarnings(warnings,data){
  const inbox=(data?.sources??[]).flatMap(group=>group?.skills??[]).flatMap(skill=>skill?.findings??[]);
  const withheld=withheldLine([...warnings.filter(warning=>warning?.type==='scan-finding'),...inbox]);
  return [...(withheld?[withheld]:[]),...(warnings.some(warning=>warning?.type==='workspace-not-default')?['workspace-not-default']:[])];
}
const firstPreview=suggestions=>(Array.isArray(suggestions)?suggestions:[])
  .find(item=>item?.type==='sync-preview'&&typeof item.payload?.command==='string')?.payload.command;

// args: the command's own arguments (default process.argv), used to print the complete apply command.
export function briefEnvelope(full,{all,op,args}={}){
  const cmd=briefCommand(full.command);
  const batchUpdate=full.command==='update --all';
  // --all lists every name only on list routes; on write routes such as metadata-sync it selects scope.
  all=all&&['status','harness audit','provenance list','search'].includes(cmd);
  const {data,actions,plan,warnings}=full;
  const updated=batchUpdate?actions.filter(action=>action.type==='update').map(action=>action.target):undefined;
  const standing=standingWarnings(warnings,data);
  const argv=args??process.argv.slice(2);
  const caps=[];
  const noteCap=(shown,omitted,label='')=>{
    if(omitted)caps.push(`${shown} of ${shown+omitted} shown${label}`);
  };
  let next;
  if(['status','harness audit'].includes(cmd)){
    noteCap(data?.skills?.length,data?.omitted?.skills);
    noteCap(full.errors.length,data?.omitted?.errors,' (validation errors)');
    noteCap(data?.router_guarantee?.violations.length,data?.omitted?.router_violations,' (router violations)');
    for(const [id,count] of Object.entries(data?.omitted?.only??{}))noteCap(data.only[id].length,count,` (${id} only)`);
    if(caps.length)next=`pitbox ${cmd} --all`;
  }else if(cmd==='provenance list'&&data?.skills?.length>sampleSize){
    noteCap(sampleSize,data.skills.length-sampleSize);
    next='pitbox provenance list --json';
  }else if(cmd==='diff'){
    // The keep command previews taking the installed copy in; it runs as printed.
    next=(full.suggestions??[]).find(item=>item?.type==='keep-installed')?.payload?.command;
  }
  if(!full.ok){
    const error=full.errors[0]??{};
    const command=error.code==='owner-confirmation-required'
      ?error.hint?.match(/^Stop and ask the owner to run `([^`]+)` /)?.[1]:null;
    const owner=command&&command.length<=300?{owner_command:command}
      :!actions.length&&error.code==='scan-high'?ownerFields(cmd,argv,data):{};
    const rules=error.code==='scan-high'
      ?[...new Set(warnings.filter(warning=>warning.type==='scan-finding'&&warning.severity==='high').map(warning=>warning.rule))]
      :[];
    // A High Skill skipped by a batch: one recipe, activation with acceptance first, then the install.
    const recipes=(data?.items??[]).map(item=>item?.status==='skipped'&&item.error?.code==='scan-high'&&String(item.error.hint).match(/(pitbox activate \S+ --accept-findings), then (pitbox sync [^.\s]+(?: --target [\w,-]+)?)/)).filter(Boolean);
    const others=recipes.slice(1).map(match=>match[1].split(' ')[2]);
    if(recipes.length&&!next)next=`High findings: the owner decides. The owner runs ${recipes[0][1]} in a terminal, `
      +`then ${recipes[0][2]}${others.length?`; the same for ${nameList(others)}`:''}`;
    // A Skill that others require: the preview that removes it together with them runs as printed.
    if(error.code==='required-by')next??=error.hint?.match(/\((pitbox remove [^)]+)\)/)?.[1];
    // A missing target lists one preview per folder; the first one is the runnable next step.
    next??=firstPreview(full.suggestions);
    // A usage error names the command's help instead of the operation log.
    const usage=/\bUsage: pitbox /.test(error.message??'')?`Run pitbox ${cmd} --help for usage.`:null;
    return {ok:false,code:oneLine(error.code||'failed',48),msg:oneLine(error.message||'Pitbox could not finish this action.',180),
      hint:oneLine(usage||error.hint||`Run pitbox ops show ${op} for details.`,160),op,...outcomes(data,updated),...restoreSteps(data),
        ...(caps.length||rules.length||standing.length
          ?{warn:oneLine([[...caps,...rules].join(', '),...standing].filter(Boolean).join('; '),240)}:{}),
        ...(next?{next}:{}),...owner};
  }
  // A plan whose every Skill is blocked by High findings has nothing to apply; never hand out its plan_ref.
  const blocked=[...plan.filter(step=>step?.will_skip==='scan-high').map(step=>step.target),
    ...(data?.items??[]).filter(item=>item?.status==='skipped'&&item.error?.code==='scan-high').map(item=>item.skill)];
  if(blocked.length&&!actions.length&&!plan.some(step=>!step?.will_skip&&!['projection','skip'].includes(step?.type))){
    return {ok:true,cmd,did:`Nothing to apply: ${blocked.length} blocked by High findings`,skipped:nameList(blocked),
      ...(standing.length?{warn:standing.join('; ')}:{}),next:OWNER_DECIDES,...ownerFields(cmd,argv,data,blocked)};
  }
  const body={ok:true,cmd};
  if(cmd==='inbox'){
    const sources=data.sources,skills=sources.flatMap(group=>group.skills);
    const limited=skills.filter(skill=>skill.scan_status==='limit').length;
    const invalid=skills.filter(skill=>skill.state==='invalid').length;
    const flagged=skills.find(skill=>skill.findings.some(finding=>finding.severity==='high'))
      ??skills.find(skill=>skill.findings.length);
    return {...body,sources:sources.length,staged:skills.length,
      requests:data.requests.length,high:sources.reduce((sum,group)=>sum+group.high,0),
      medium:sources.reduce((sum,group)=>sum+group.medium,0),...(limited?{scan_limited:limited}:{}),
      ...(invalid?{invalid}:{}),...(standing.length?{warn:standing.join('; ')}:{}),
      // The owner reads the text report in a terminal; the --json form is the agent's.
      ...(flagged?{next:`The owner reviews the findings. Ask the owner to run ${flagged.next.replace(/ --json$/,'')} in a terminal.`}:{})};
  }
  if(/^[a-f0-9]{64}$/.test(data?.plan_ref??''))body.plan_ref=data.plan_ref;
  const installed=actions.filter(action=>action.type==='sync'&&Array.isArray(action.targets)&&action.targets.length);
  if(cmd==='add'&&installed.length){
    body.did=oneLine('installed '+installed.slice(0,2).map(action=>`${action.target} -> ${action.targets.join(', ')}`).join(', ')+(installed.length>2?` (+${installed.length-2} more)`:''));
  }else if(['status','harness audit','provenance list'].includes(cmd)&&Array.isArray(data?.skills)){
    body.did=namesLine('Skills:',data.skills.length+(data.omitted?.skills??0),data.skills,all);
  }else if(cmd==='search'){
    const results=data?.results??[];
    body.did=namesLine('Matches returned:',results.length,results,all);
    if(!results.length)body.next=data?.installed_ungoverned?.length?'pitbox adopt':'Try a different query or add --all.';
  }else if(cmd==='status'&&data?.workspace===true){
    body.did=`${data.skills} Skills, ${data.skill_folders} skill folders, ${data.pending_requests} pending requests`;
  }else if(cmd==='status'&&data?.workspace===false){
    body.next='pitbox init';
  }else if(cmd==='doctor'){
    body.did='Health checks passed';
  }else if(cmd==='init'&&data?.default_workspace){
    body.did=data.already_workspace?'Default workspace set; Skills unchanged':'Workspace created and set as default';
  }else if(cmd==='remove'&&!actions.length&&Array.isArray(data?.skills)){
    // Agents read target IDs as display names; the Packs the removal rewrites are named too.
    const agents=[...new Set(plan.filter(step=>step?.type==='uninstall').map(step=>targetName(String(step.target).split(' -> ')[1])))];
    const packs=(data.packs??[]).map(pack=>pack.name);
    body.did=oneLine(`Removes ${countOf(data.skills.length,'Skill')} (${nameList(data.skills.slice(0,sampleSize))}${data.skills.length>sampleSize?` +${data.skills.length-sampleSize} more`:''}) from ${agents.join(', ')||'the workspace'}${packs.length?`; updates ${packs.length===1?'Pack':'Packs'} ${packs.join(', ')}`:''}`,180);
  }else if(cmd==='pack publish'&&!actions.length&&data?.repo){
    body.did=data.changed===false?'Already published, nothing to do':oneLine(`Publishes ${data.pack} to ${data.repo} (${data.visibility==='public'?'PUBLIC':'private'})`,180);
  }else if(cmd==='project status'&&Array.isArray(data?.items)){
    const open=data.items.filter(item=>item.state!=='current'||item.workspace_state!=='active'||item.next);
    const details=open.slice(0,10).map(item=>`${item.skill} ${item.state}`
      +(item.workspace_state&&item.workspace_state!=='active'?` (workspace ${item.workspace_state})`:''));
    const counts=Object.entries(data.counts||{}).map(([state,count])=>`${count} ${state}`).join(', ')||'none';
    body.did=oneLine(`${countOf(data.items.length,'project Skill')}: ${counts}${details.length?` (${details.join(', ')})`:''}`,180);
    const next=open.find(item=>item.next)?.next;
    if(next)body.next=next;
  }else if(cmd==='version'){
    body.did=oneLine(data?.version);
  }else if(batchUpdate&&!actions.length&&plan.length){
    body.did=namesLine('Updates ready:',plan.filter(step=>step.type==='check-update'&&step.changed).length,
      plan.filter(step=>step.type==='check-update'&&step.changed),false);
  }else if(cmd==='update'&&data?.changed===false){
    body.did='Nothing to update';
  }else if(actions.length){
    body.did=namesLine('Actions:',actions.length,actions,all);
  }else if(['add','ingest-from'].includes(cmd)&&plan.some(step=>step?.type==='stage')){
    // Name only the Skills the apply takes; a High Skill without acceptance is named as staying in the Inbox.
    const staged=plan.filter(step=>step?.type==='stage'&&isSkillName(step.target)),eligible=staged.filter(step=>!step.will_skip).map(step=>step.target);
    const held=staged.filter(step=>step.will_skip).map(step=>step.target);
    body.did=`${plan.some(step=>step?.type==='install')?'Installs':'Stages'} ${eligible.length} ${eligible.length===1?'Skill':'Skills'}: ${nameList(eligible)}${held.length?`; ${nameList(held)} ${held.length>1?'stay':'stays'} in the Inbox`:''}`;
  }else if(plan.length){
    body.did=namesLine('Planned steps:',plan.length,plan,all);
  }else if(cmd==='scan'){
    body.did=`${data?.recorded??0} scan hashes recorded`;
  }else if(cmd==='help'){
    body.next='pitbox help --json';
  }else{
    const list=Object.values(data??{}).find(Array.isArray);
    if(list)body.did=namesLine('Items:',list.length,list,all);
    else body.did='Completed';
  }
  const findings=warnings.filter(warning=>warning.type==='scan-finding');
  const acceptedSteps=actions.length?[]:plan.filter(step=>step.accept_findings&&step.scan?.summary?.high);
  if(acceptedSteps.length){
    const total=acceptedSteps.reduce((sum,step)=>sum+step.scan.summary.high,0);
    const rules=[...new Set(acceptedSteps.flatMap(step=>step.scan.findings.filter(finding=>finding.severity==='high')
      .map(finding=>finding.rule)))];
    body.did=oneLine(`Accepts ${countOf(total,'High finding')}: ${rules.join(', ')}`,180);
  }
  // Group by severity and rule so an agent can judge "8 medium executable-file" without a --verbose call.
  const counts=['high','medium','low'].flatMap(level=>{
    const rules=new Map();
    for(const finding of findings)if(finding.severity===level)rules.set(finding.rule||'other',(rules.get(finding.rule||'other')||0)+1);
    return [...rules].map(([rule,count])=>countOf(count,`${level==='high'?'High':level} ${rule} finding`));
  });
  const others=warnings.length-findings.length;
  const highSkills=[...new Set(findings.filter(finding=>finding.severity==='high'&&isSkillName(finding.skill)).map(finding=>finding.skill))];
  // A High Skill the plan still activates is an accepted finding; say so, so the preview matches the apply.
  const accepting=actions.length?[]:highSkills.filter(name=>plan.some(step=>step?.type==='activate'&&step.target===name&&!step.will_skip));
  if(accepting.length)body.did=`${body.did}; accepting ${countOf(findings.filter(finding=>finding.severity==='high'&&accepting.includes(finding.skill)).length,'High finding')}: ${nameList(accepting)}`;
  // Name each High finding by Skill, rule and location, never by excerpt, so an agent can show the owner before asking.
  const high=findings.filter(finding=>finding.severity==='high'&&isSkillName(finding.skill));
  const where=finding=>`${finding.skill}: ${oneLine(finding.rule,40)} ${oneLine(finding.file,60)}${finding.line?':'+finding.line:''}`;
  const highNote=high.length?` (${high.slice(0,sampleSize).map(where).join(', ')}${high.length>sampleSize?` +${high.length-sampleSize} more`:''})`:'';
  const otherTypes=[...new Set(warnings.filter(warning=>warning.type!=='scan-finding').map(warning=>oneLine(warning.type||'other',40)))];
  // The High note already names a withheld High finding by location; other severities get the bounded line.
  const withheld=high.some(isWithheldFinding)?[]:standing.filter(item=>item!=='workspace-not-default');
  const notices=[...caps,...(counts.length?[counts.join(', ')+highNote]:[]),...withheld,
    ...(others?[`${others} other ${others>1?'warnings':'warning'} (${otherTypes.slice(0,2).join(', ')}`
      +`${otherTypes.length>2?` +${otherTypes.length-2} more`:''})`]:[])];
  if(notices.length)body.warn=notices.join('; ');
  // An applicable plan always names its complete apply command in next (plan 0.1.1 E6); a review note for Low or Medium
  // findings or other warnings goes into note. Unaccepted High findings offer no apply step.
  let note,fallback;
  if(findings.length&&!(accepting.length&&accepting.length===highSkills.length)){
    const named=findings[0].skill;
    const oneSkill=isSkillName(named)&&findings.every(finding=>finding.skill===named);
    const subject=`${oneSkill?named:'the'} ${highSkills.length?'High ':''}findings`;
    if(cmd==='scan')body.next=`pitbox scan ${oneSkill?named:'--all'} --json --verbose`;
    else if(!actions.length&&highSkills.length)body.next=['add','ingest-from','adopt','activate','requests approve'].includes(cmd)
      ?OWNER_DECIDES:`Preview again with --json to review ${subject}; --json --verbose lists every finding.`;
    else if(!actions.length){
      const command=findingsCommand(args);
      note=command?`Review ${subject} with \`${command}\``:`Repeat the preview with --json --verbose to review ${subject}`;
      fallback=note+'.';
    }
  }else if(others&&!(['remove','pack publish'].includes(cmd)&&body.plan_ref)){
    if(cmd==='doctor')body.next??='pitbox doctor --verbose --json';
    else{note='repeat with --verbose for details';fallback='Repeat with --verbose for details.';}
  }
  // Without a safe command line, applyCommand names the reason and the safe step.
  // next stays a runnable command line; the review note goes into its own field.
  const ownerDecision=!actions.length&&body.plan_ref&&(acceptedSteps.length
    ||argv.some(arg=>/^--(?:accept-findings|allow-findings)(?:=|$)/.test(arg)));
  if(ownerDecision){
    const command=ownerCommand(argv);
    const step=cmd==='activate'?'then apply the printed plan and confirm':'and confirm the reviewed change';
    body.next=command?`Ask the owner to run ${command} in a terminal, ${step}.`:OWNER_DECIDES;
  }
  // An update check with nothing ready has nothing to apply: no apply command, the plan_ref stays for reference.
  const noUpdate=full.command==='update --all'&&!plan.some(step=>step?.changed===true)
    ||full.command==='update'&&data?.changed===false;
  if(body.plan_ref&&!actions.length&&!body.next&&!noUpdate){
    body.next=applyCommand(body.plan_ref,args);
    if(note)body.note=note[0].toUpperCase()+note.slice(1)+'.';
  }
  else if(fallback&&!body.next)body.next=fallback;
  if(next)body.next=next;
  // An applied activation says that it installed nothing and names the first per-folder preview.
  if(cmd==='activate'&&actions.length&&typeof data?.note==='string'&&data.note){
    body.note=oneLine(data.note,120);
    const preview=firstPreview(full.suggestions);
    if(preview)body.next=preview;
  }
  Object.assign(body,outcomes(data,updated),restoreSteps(data));
  if(blocked.length&&!actions.length)Object.assign(body,ownerFields(cmd,argv,data,blocked));
  if(blocked.length&&!body.skipped)body.skipped=nameList(blocked);
  if(data?.operation_running)body.warn=[body.warn,'Workspace operation running'].filter(Boolean).join('; ');
  // A write that applied but made no history commit says so. The paths and commands of every history note are in the
  // operation record; repeating an applied write would fail, so that record is the next step.
  if(warnings.some(warning=>warning.type==='history-not-committed')){
    body.warn=[body.warn,'Applied, but nothing was committed to the workspace history'].filter(Boolean).join('; ');
  }
  // Named in every mode: add, activate and update record such a file; sync and project install copy it (plan 0.1.1).
  const envPaths=[...new Set(warnings.filter(warning=>warning.type==='skill-env-file').flatMap(warning=>warning.paths||[]))];
  if(envPaths.length){
    body.warn=[body.warn,oneLine(`Skill files that may hold secrets: ${envPaths.join(', ')}`,200)].filter(Boolean).join('; ');
  }
  if(op&&warnings.some(warning=>/^(history-|commit-|skill-env-file$)/.test(warning.type||'')))body.next=`pitbox ops show ${op}`;
  const replacement=warnings.find(warning=>['replaces-local-changes','local-changes-unknown',
    'replaces-edited-copy','other-copy-replaced','replaces-installed-content','refresh-content','restore-replace'].includes(warning.type));
  const replacesFiles=cmd==='pack export'&&plan.some(step=>step.type==='backup')
    ||cmd==='project install'&&plan.some(step=>step.type==='replace');
  if((replacement||replacesFiles)&&!noUpdate&&!actions.length&&body.plan_ref&&!ownerDecision&&!highSkills.length){
    const check=cmd==='update'||cmd==='pack export';
    const previewArgs=argv.filter(arg=>!['--brief','--json','--check',...(cmd==='pack export'?['--replace']:[])].includes(arg));
    const review=previewCommand({args:previewArgs,json:true});
    body.next=replacement?.review_command??(review?`${review}${check?' --check':''} --json`:fallback);
    const apply=applyCommand(body.plan_ref,args);
    const decision='This plan replaces local changes. The owner decides. ';
    body.warn=decision+(decision.length+apply.length<=replacementWarningLimit
      ?apply:'Repeat the preview with --json and review the plan before applying.');
    if(envPaths.length)body.note=oneLine(`Skill files that may hold secrets: ${envPaths.join(', ')}`,160);
  }
  return body;
}
