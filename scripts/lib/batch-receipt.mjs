import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {atomicWriteFile} from './concurrency.mjs';
import {redact} from './redact.mjs';
import {SKILL_NAME_PATTERN} from './cli/core.mjs';
import {HARNESS_PATHS,INSTALL_TARGET_IDS,singleSyncPreviewCommands} from './harness-paths.mjs';
import {loadWorkspace,offBundleMember,portableActiveSkills} from './workspace.mjs';
import {sha256} from './hashing.mjs';

const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function receiptError(code,message,hint){
  const details=batchError(code,message,hint,{source:'Batch receipt'});
  return Object.assign(new Error(details.message),details);
}
function receiptPath(root,id){
  if(!ID.test(String(id)))throw receiptError('invalid-arguments','Invalid batch ID. Use a UUID from a saved receipt.',
    'Use the run ID from the original batch receipt.');
  return path.join(root,'private','local','sync-runs',`${id}.json`);
}
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string';
const nonempty=value=>text(value)&&!!value.trim();
const name=value=>text(value)&&SKILL_NAME_PATTERN.test(value);
const digest=value=>text(value)&&/^[a-f0-9]{64}$/.test(value);
const code=value=>text(value)&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const date=value=>text(value)&&Number.isFinite(Date.parse(value));
const count=value=>Number.isSafeInteger(value)&&value>=0;
const flag=value=>typeof value==='boolean';
const oneOf=(...choices)=>value=>choices.includes(value);
const target=oneOf(...INSTALL_TARGET_IDS);
const harness=oneOf(...INSTALL_TARGET_IDS,...Object.keys(HARNESS_PATHS));
const targetsCsv=value=>text(value)&&value.split(',').every(id=>harness(id.trim()));
const removalTarget=value=>text(value)&&value.split(' -> ').length===2&&
  name(value.split(' -> ')[0])&&target(value.split(' -> ')[1]);
const projectionTarget=oneOf('registry/skills.yaml','REPO_MAP.md');
const arrayOf=schema=>[schema];
const optional=schema=>({optional:schema});
const nullable=schema=>({nullable:schema});
const shape=fields=>({fields});

const itemSource=oneOf('Selected Skill');
const diagnostic=shape({code,message:nonempty,hint:nonempty,skill:optional(name),source:optional(itemSource)});
const item=shape({skill:optional(name),source:optional(itemSource),target:optional(target),
  status:oneOf('succeeded','skipped','failed'),error:optional(diagnostic)});
const warning=shape({type:code,message:nonempty,hint:optional(nonempty),code:optional(code),skill:optional(name),source:optional(nonempty),
  rule:optional(code),severity:optional(oneOf('high','medium','low')),file:optional(nonempty),line:optional(count),
  note:optional(nonempty)});
const backup=shape({skill:name,target,backup_dir:nullable(nonempty),pruned_backups:arrayOf(nonempty),restored:optional(flag)});
const skipped=shape({name,target,action:oneOf('already-installed','skip'),divergent:optional(flag),reason:optional(nonempty)});
const activationStep=shape({type:oneOf('activate'),target:name,source:nonempty,destination:nonempty,
  members:arrayOf(name),detail:optional(nonempty),enabled:optional(flag),source_sha256:digest});
const activationEntry={variant:value=>value.type==='activate'?activationStep:item};
const syncPlan=shape({type:oneOf('sync-batch'),target,source:nonempty,destination:nonempty,
  real_destination:nonempty,shared_with:arrayOf(harness),label:nonempty,skills:arrayOf(name)});
const syncOutcome=shape({type:oneOf('sync-batch'),target,source:nonempty,skills:arrayOf(name),
  applied:arrayOf(name),skipped:arrayOf(skipped),result:oneOf('completed','failed'),
  backups:optional(arrayOf(backup)),observed_modes:optional(shape({
    copy:optional(count),link:optional(count),missing:optional(count),unverified:optional(count)
  })),duration_ms:optional(count),code:optional(code),error:optional(nonempty),hint:optional(nonempty),items:optional(arrayOf(item))});
const removalStep=shape({type:oneOf('unsync','deinstall','already-absent','lifecycle','projection'),
  target:value=>name(value)||removalTarget(value)||projectionTarget(value),label:optional(nonempty),
  destination:optional(nonempty),real_destination:optional(nonempty),shared_with:optional(arrayOf(harness)),
  path:optional(nonempty),leftover_path:optional(nonempty),detail:optional(nonempty),enabled:optional(flag)});
const removalPlan=shape({name,manifest_sha256:digest,steps:arrayOf(removalStep),
  warnings:optional(arrayOf(warning)),plan_ref:optional(digest),skip_reason:optional(nonempty)});
const removalAction=shape({type:oneOf('unsync','deinstall','lifecycle'),
  target:value=>name(value)||removalTarget(value),result:oneOf('removed','already-absent','off',['in','progress'].join('-')),enabled:optional(flag)});
// The backup of each removed copy and the one command that puts it back (plan 0.1.1 statement 1).
const restoreStep=shape({origin:nonempty,backup:nonempty,command:nonempty});
const removalOutcome=shape({name,result:oneOf('completed','failed','skipped'),actions:optional(arrayOf(removalAction)),
  restore:optional(arrayOf(restoreStep)),
  warnings:optional(arrayOf(warning)),reason:optional(nonempty),error:optional(nonempty),hint:optional(nonempty),
  code:optional(code),diagnostic:optional(diagnostic)});

function receiptSchema(kind,historical=false){
  const base={schema_version:oneOf(1),id:value=>text(value)&&ID.test(value),fingerprint:digest,
    requested:arrayOf(harness),created_at:date,updated_at:optional(date)};
  if(kind==='activate')return shape({...base,kind:oneOf(kind),selection:arrayOf(name),cancelled:optional(flag),
    plan:arrayOf(activationEntry),outcomes:arrayOf(nullable(item)),pid:optional(value=>count(value)&&value>0),warnings:optional(arrayOf(warning))});
  if(kind==='remove')return shape({...base,kind:oneOf(kind),selection:arrayOf(name),plan:arrayOf(shape({name,folder:nonempty})),outcomes:arrayOf(nullable(item))});
  if(historical)return shape({schema_version:base.schema_version,id:base.id,kind:oneOf('deactivate-selected'),
    selection:arrayOf(name),plan:arrayOf(shape({name})),outcomes:arrayOf(nullable(removalOutcome))});
  return kind==='deactivate-selected'?shape({...base,kind:oneOf(kind),harness:nullable(targetsCsv),
    selection:arrayOf(name),plan:arrayOf(removalPlan),outcomes:arrayOf(nullable(removalOutcome)),
    selection_items:optional(arrayOf(item))}):shape({...base,kind:optional(oneOf('sync-all')),
    selection:optional(nullable(arrayOf(name))),plan:arrayOf(syncPlan),outcomes:arrayOf(nullable(syncOutcome)),
    scan_items:optional(arrayOf(item))});
}

function matches(value,schema){
  if(typeof schema==='function')return schema(value);
  if(Array.isArray(schema))return Array.isArray(value)&&value.every(entry=>matches(entry,schema[0]));
  if(schema.variant)return record(value)&&matches(value,schema.variant(value));
  if(schema.optional)return value===undefined||matches(value,schema.optional);
  if(schema.nullable)return value===null||matches(value,schema.nullable);
  return record(value)&&Object.entries(schema.fields).every(([key,field])=>matches(value[key],field));
}

function project(value,schema){
  if(typeof schema==='function'||value===null)return value;
  if(Array.isArray(schema))return value.map(entry=>project(entry,schema[0]));
  if(schema.variant)return project(value,schema.variant(value));
  if(schema.optional||schema.nullable)return project(value,schema.optional||schema.nullable);
  return Object.fromEntries(Object.entries(value).filter(([key])=>Object.hasOwn(schema.fields,key))
    .map(([key,entry])=>[key,project(entry,schema.fields[key])]));
}

function validItems(items=[]){
  return items.every(entry=>(entry.skill||entry.source)&&
    (entry.status==='succeeded'||entry.error)&&(!entry.error?.skill||entry.error.skill===entry.skill));
}

function validReceiptRows(receipt,historical){
  if(receipt.plan.length!==receipt.outcomes.length||!validItems(receipt.scan_items)||!validItems(receipt.selection_items))return false;
  if(receipt.kind==='activate'){
    const selection=receipt.plan.filter(step=>step.type==='activate').map(step=>step.target);
    return new Set(selection).size===selection.length&&JSON.stringify(selection)===JSON.stringify(receipt.selection)&&
      receipt.plan.every((step,i)=>{
        const outcome=receipt.outcomes[i];
        const planned=step.type==='activate';
        const excluded=step.status==='failed'||step.status==='skipped'&&step.error?.code==='scan-high';
        return (planned?step.members.includes(step.target):excluded&&validItems([step]))&&(!outcome||validItems([outcome])&&
          (planned?outcome.skill===step.target:outcome.skill===step.skill&&outcome.source===step.source&&
            outcome.status===step.status&&outcome.error?.code===step.error?.code));
      });
  }
  if(receipt.kind==='remove')return JSON.stringify(receipt.plan.map(step=>step.name))===JSON.stringify(receipt.selection)&&validItems(receipt.outcomes.filter(Boolean));
  if(receipt.kind==='deactivate-selected'){
    return receipt.selection.length===receipt.plan.length&&receipt.plan.every((step,i)=>{
      const outcome=receipt.outcomes[i];
      return step.name===receipt.selection[i]&&(historical||(step.skip_reason?step.steps.length===0:!!step.plan_ref))&&
        (!outcome||outcome.name===step.name&&(!outcome.diagnostic?.skill||outcome.diagnostic.skill===step.name)&&
          (outcome.result!=='completed'||!!outcome.actions));
    });
  }
  return receipt.plan.every((step,i)=>{
    const outcome=receipt.outcomes[i];
    return step.skills.length>0&&new Set(step.skills).size===step.skills.length&&
      (!receipt.selection||step.skills.every(skill=>receipt.selection.includes(skill)))&&
      (!outcome||outcome.target===step.target&&outcome.source===step.source&&
        JSON.stringify(outcome.skills)===JSON.stringify(step.skills)&&outcome.applied.every(skill=>step.skills.includes(skill))&&
        outcome.skipped.every(entry=>entry.target===step.target&&step.skills.includes(entry.name))&&
        (outcome.backups||[]).every(entry=>entry.target===step.target&&step.skills.includes(entry.skill)));
  });
}

export function readBatchReceipt(root,id,kind,{status=false}={}){
  const file=receiptPath(root,id);
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!stat)throw receiptError('not-found','Unknown batch ID. The requested receipt is missing.',
    'Check the run ID or preview a new batch.');
  const invalid=()=>receiptError('unexpected-envelope','The batch receipt is invalid.',
    'Preview a new batch and compare the current item states before applying it.');
  if(!stat.isFile())throw invalid();
  let receipt;
  try{receipt=JSON.parse(fs.readFileSync(file,'utf8'));}catch{throw invalid();}
  const actual=receipt?.kind??'sync-all';
  if(kind&&kind!==actual)throw invalid();
  const historical=status&&actual==='deactivate-selected'&&receipt.fingerprint===undefined&&receipt.created_at===undefined;
  const schema=receiptSchema(actual,historical);
  if(!matches(receipt,schema)||receipt.id!==id)throw invalid();
  const parsed=project(receipt,schema);
  if(!validReceiptRows(parsed,historical))throw invalid();
  return parsed;
}

export function publicBatchReceipt(receipt){
  const published=project(receipt,receiptSchema(receipt.kind,receipt.kind==='deactivate-selected'&&!receipt.fingerprint));
  delete published.pid;
  for(const row of [published,...published.plan,...published.outcomes.filter(Boolean)]){
    if(!row.warnings)continue;
    row.warnings=row.warnings.map(warning=>warning.type==='projection-refresh'?{
      type:'projection-refresh',
      message:'The write succeeded. Run pitbox validate, then run pitbox registry build --yes to refresh the registry.'
    }:warning);
  }
  return redact(published,{hideUrls:true});
}
export function saveBatchReceipt(root,receipt){
  const file=receiptPath(root,receipt.id);
  atomicWriteFile(file,JSON.stringify({...receipt,updated_at:new Date().toISOString()},null,2)+'\n');
}
export function newBatchReceipt(plan,fingerprint,requested,selection=null){
  return {schema_version:1,id:randomUUID(),fingerprint,requested,selection,plan,outcomes:Array(plan.length).fill(null),created_at:new Date().toISOString()};
}

export function notRunActivation(step){
  if(step.type!=='activate')return step;
  const identity={skill:step.target};
  return batchItem(identity,'skipped',batchError('not-run','Activation stopped before this Skill was attempted.',
    'Review the remaining Skills in Inbox before trying again.',identity));
}

// A finished activation of exactly one portable Skill names one sync preview per folder; the CLI and the UI share it.
export function activationSuggestions(root,result){
  const [action]=result.actions;
  if(result.actions.length!==1||result.data.pending)return [];
  const inventory=loadWorkspace(root,{withBundleHashes:false});
  const record=inventory.find(entry=>entry.manifest?.name===action.target);
  if(!record||offBundleMember(record,inventory)||!portableActiveSkills([record]).length)return [];
  const commands=singleSyncPreviewCommands(action.target,record.manifest.targets||[]);
  result.suggestions=commands.map(command=>({type:'sync-preview',target:action.target,payload:{command}}));
  return commands;
}

export function activationReceiptResult(root,id){
  const receipt=readBatchReceipt(root,id,'activate');
  let pending=false;
  if(receipt.pid){
    try{
      const lock=JSON.parse(fs.readFileSync(path.join(root,'private/local/ui-actions.lock'),'utf8'));
      if(lock.pid===receipt.pid){
        pending=true;
        try{process.kill(lock.pid,0);}catch(error){if(error.code==='ESRCH')pending=false;}
      }
    }catch{ /* The writer may already have released the lock. */ }
    if(!pending){
      const result=formatActivationReceipt(readBatchReceipt(root,id,'activate'));
      activationSuggestions(root,result);
      return result;
    }
  }
  const result=formatActivationReceipt(receipt,pending);
  activationSuggestions(root,result);
  return result;
}

export function activationInstallNote(actions){
  if(!actions.length)return '';
  const subject=actions.length===1?`${actions[0].target} is`:'Activated Skills are';
  return `${subject} now findable by connected agents, and activation installed nothing in agent folders.`;
}

export function formatActivationReceipt(receipt,pending=false){
  const {plan,outcomes,warnings=[],cancelled}=publicBatchReceipt(receipt);
  const rows=pending?outcomes.filter(Boolean):outcomes.map((outcome,index)=>outcome||notRunActivation(plan[index]));
  const items=cancelled?rows.map(item=>item.error?.code==='not-run'?{...item,status:'not-run'}:item):rows;
  const actions=plan.flatMap((step,index)=>outcomes[index]?.status==='succeeded'
    ?[{type:'activate',target:step.target,result:'active',enabled:true,members:step.members}]:[]);
  return {actions,warnings,suggestions:[],errors:items.flatMap(item=>item.error&&item.status!=='not-run'&&(item.status!=='skipped'||item.error.code!=='scan-high')?[item.error]:[]),
    data:{plan_ref:receipt.fingerprint,run_id:receipt.id,items,...(cancelled&&{cancelled:true}),
      ...(pending?{pending:true}:actions.length?{note:activationInstallNote(actions)}:{})}};
}
export function batchFingerprint(plan,skills,linkKind,selection=null){
  const sources=skills.map(skill=>[skill.name,skill.version,skill.contentSha256,...(selection?[skill.manifestSha256]:[])]);
  return sha256(JSON.stringify({plan,source:sources,link_kind:linkKind,...(selection?{selection:[...selection].sort()}:{})}));
}

export function batchError(code,message,hint,identity={}){
  return redact({code,message,hint,...identity},{hideUrls:true});
}

export function batchItem(identity,status,error){
  return {...identity,status,...(error?{error}:{})};
}

export function selectionDiagnostic(valid){
  return valid
    ? {code:'tool-failed',message:'No registered Skill matches name.',hint:'Check the Skill name, then retry.'}
    : {code:'invalid-name',message:'The selected Skill name has an invalid format.',hint:'Choose a Skill found by pitbox search and retry.'};
}

export function rejectedSkillItem(name,validName){
  const valid=validName(name);
  const identity=valid?{skill:name}:{source:'Selected Skill'};
  const {code,message,hint}=selectionDiagnostic(valid);
  return batchItem(identity,'failed',batchError(code,message,hint,identity));
}

export function splitSkillSelection(names,records,validName){
  const available=new Set(records.map(record=>record.manifest?.name));
  const accepted=[],rejected=[];
  for(const name of names){
    if(validName(name)&&available.has(name))accepted.push(name);
    else rejected.push(rejectedSkillItem(name,validName));
  }
  return {accepted,rejected};
}
