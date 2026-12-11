import {countOf,isSkillName} from '../skill-name.mjs';
import {targetName} from '../harness-paths.mjs';

// A cut line ends at a word boundary with an ellipsis, so no flag or name is cut in half.
const oneLine=(value,limit=96)=>{
  const text=String(value??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
  if(text.length<=limit)return text;
  const cut=text.slice(0,limit-1),space=cut.lastIndexOf(' ');
  return (space>limit/2?cut.slice(0,space):cut)+'…';
};
const paths=new Set(['add','ingest-from','edit','sync','update','adopt','activate','deactivate','skill-file','skill-files']);
const sampleSize=3;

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
function outcomes(data){
  const items=Array.isArray(data?.items)?data.items:[];
  const done=items.filter(item=>item?.status==='succeeded').map(item=>item.skill);
  const skipped=items.filter(item=>item?.status&&item.status!=='succeeded').map(item=>item.skill);
  return skipped.length?{...(done.length?{done:nameList(done)}:{}),skipped:nameList(skipped)}:{};
}

export function briefEnvelope(full,{all,op}={}){
  const cmd=briefCommand(full.command);
  // --all lists every name only on list routes; on write routes such as metadata-sync it selects scope.
  all=all&&['status','harness audit','provenance list','search'].includes(cmd);
  const {data,actions,plan,warnings}=full;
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
  }
  if(!full.ok){
    const error=full.errors[0]??{};
    // A High Skill skipped by a batch: one recipe, activation with acceptance first, then the install.
    const recipes=(data?.items??[]).map(item=>item?.status==='skipped'&&item.error?.code==='scan-high'&&String(item.error.hint).match(/(pitbox activate \S+ --accept-findings), then (pitbox sync [^.\s]+(?: --target [\w,-]+)?)/)).filter(Boolean);
    if(recipes.length&&!next)next=`Ask the owner; on yes: ${recipes[0][1]}, then ${recipes[0][2]} (preview each, apply with --yes --expect <plan_ref>)${recipes.length>1?`; the same for ${nameList(recipes.slice(1).map(match=>match[1].split(' ')[2]))}`:''}`;
    // A usage error names the command's help instead of the operation log.
    const usage=/\bUsage: pitbox /.test(error.message??'')?`Run pitbox ${cmd} --help for usage.`:null;
    return {ok:false,code:oneLine(error.code||'failed',48),msg:oneLine(error.message||'Pitbox could not finish this action.',180),
      hint:oneLine(usage||error.hint||`Run pitbox ops show ${op} for details.`,160),op,...outcomes(data),...(caps.length?{warn:caps.join('; ')}:{}),...(next?{next}:{})};
  }
  // A plan whose every Skill is blocked by High findings has nothing to apply; never hand out its plan_ref.
  const blocked=[...plan.filter(step=>step?.will_skip==='scan-high').map(step=>step.target),
    ...(data?.items??[]).filter(item=>item?.status==='skipped'&&item.error?.code==='scan-high').map(item=>item.skill)];
  if(blocked.length&&!actions.length&&!plan.some(step=>!step?.will_skip&&!['projection','skip'].includes(step?.type))){
    return {ok:true,cmd,did:`Nothing to apply: ${blocked.length} blocked by High findings`,skipped:nameList(blocked),next:'Ask the owner, then preview again with --accept-findings'};
  }
  const body={ok:true,cmd};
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
    const open=data.items.filter(item=>item.state!=='current');
    body.did=oneLine(`${countOf(data.items.length,'project Skill')}: ${Object.entries(data.counts||{}).map(([state,count])=>`${count} ${state}`).join(', ')||'none'}${open.length?` (${open.slice(0,10).map(item=>`${item.skill} ${item.state}`).join(', ')})`:''}`,180);
    const next=open.find(item=>item.next)?.next;
    if(next)body.next=next;
  }else if(cmd==='version'){
    body.did=oneLine(data?.version);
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
  const notices=[...caps,...(counts.length?[counts.join(', ')+highNote]:[]),...(others?[`${others} other ${others>1?'warnings':'warning'} (${otherTypes.slice(0,2).join(', ')}${otherTypes.length>2?` +${otherTypes.length-2} more`:''})`]:[])];
  if(notices.length)body.warn=notices.join('; ');
  if(findings.length&&!(accepting.length&&accepting.length===highSkills.length)){
    const named=findings[0].skill;
    const oneSkill=isSkillName(named)&&findings.every(finding=>finding.skill===named);
    // An applied change is done: no follow-up scan. An unaccepted High finding in a preview needs the owner's decision.
    if(cmd==='scan')body.next=`pitbox scan ${oneSkill?named:'--all'} --json`;
    else if(!actions.length)body.next=highSkills.length&&['add','ingest-from','adopt','activate','requests approve'].includes(cmd)?'Ask the owner, then preview again with --accept-findings'
      :`Preview again with --json to review ${oneSkill?named:'the'} ${highSkills.length?'High ':''}findings; --verbose lists every finding.`;
  }else if(others&&!body.next&&!(['remove','pack publish'].includes(cmd)&&body.plan_ref)){
    body.next=cmd==='doctor'?'pitbox doctor --verbose --json':'Repeat with --verbose for details.';
  }
  if(body.plan_ref&&!actions.length&&!body.next)body.next=['remove','pack publish'].includes(cmd)?'Review, then apply with --yes --expect <plan_ref>':'Review the plan, then apply with --yes --expect <plan_ref>.';
  if(next)body.next=next;
  Object.assign(body,outcomes(data));
  if(blocked.length&&!body.skipped)body.skipped=nameList(blocked);
  if(data?.operation_running)body.warn=[body.warn,'Workspace operation running'].filter(Boolean).join('; ');
  return body;
}
