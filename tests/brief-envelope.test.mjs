import {expect,it} from 'vitest';
import {briefEnvelope} from '../scripts/lib/cli/brief.mjs';

const envelope=(command,extra={})=>({ok:true,command,data:{},actions:[],plan:[],warnings:[],errors:[],...extra});
const names=count=>Array.from({length:count},(_,i)=>({type:'metadata',name:`skill-${i}`}));

it('keeps --all as a scope flag on write routes, so brief output stays three names',()=>{
  const body=briefEnvelope(envelope('metadata-sync',{actions:names(530)}),{all:true});
  expect(body.did).toBe('Actions: 530: skill-0, skill-1, skill-2 +527 more');
  expect(JSON.stringify(body).length).toBeLessThan(300);
});

it('still lists every name for list routes with --all',()=>{
  const body=briefEnvelope(envelope('status',{data:{skills:names(22)}}),{all:true});
  expect(body.did).toContain('skill-21');
});

it('asks the owner for High findings in a preview and ends an applied change without a next step',()=>{
  const finding=severity=>({type:'scan-finding',severity,rule:'executable-file',skill:'docx'});
  const plan=[{type:'add',name:'docx'}];
  const medium=briefEnvelope(envelope('add',{plan,warnings:[finding('medium')]}));
  expect(medium.next).toBe('Preview again with --json to review docx findings; --verbose lists every finding.');
  const high=briefEnvelope(envelope('add',{plan,warnings:[finding('high')]}));
  expect(high.next).toBe('Ask the owner, then preview again with --accept-findings');
  // An accepted apply is done: no follow-up scan command.
  expect(briefEnvelope(envelope('add',{actions:[{type:'activate',target:'docx'}],warnings:[finding('high')]}))).not.toHaveProperty('next');
});

it('asks for a review only while a plan is unapplied',()=>{
  const plan_ref='a'.repeat(64);
  const preview=briefEnvelope(envelope('activate',{data:{plan_ref},plan:[{type:'activate',target:'docx'}]}));
  expect(preview.next).toBe('Review the plan, then apply with --yes --expect <plan_ref>.');
  const applied=briefEnvelope(envelope('activate',{data:{plan_ref},actions:[{type:'activate',target:'docx'}]}));
  expect(applied).not.toHaveProperty('next');
});

it('names the default-workspace effect of init on an existing workspace',()=>{
  const body=briefEnvelope({ok:true,command:'init',data:{path:'/w',already_workspace:true,default_workspace:'/w',next_steps:['a','b']},actions:[],plan:[],warnings:[],errors:[]});
  expect(body.did).toBe('Default workspace set; Skills unchanged');
});

// AC5: a plan with nothing eligible never offers an apply step; a partial apply names done and skipped Skills.
it('never offers an apply step when High findings block every Skill',()=>{
  const plan_ref='b'.repeat(64);
  const high={code:'scan-high',message:'High findings lack approval.',hint:'Ask the owner.'};
  const activate=briefEnvelope(envelope('activate',{data:{plan_ref,items:[{skill:'docx',status:'skipped',error:high}]}}));
  const add=briefEnvelope(envelope('add',{data:{plan_ref},plan:[{type:'stage',target:'docx',will_skip:'scan-high'},{type:'projection',target:'REPO_MAP.md'}]}));
  for(const body of [activate,add]){
    expect(body).toMatchObject({ok:true,did:'Nothing to apply: 1 blocked by High findings',skipped:'docx',next:'Ask the owner, then preview again with --accept-findings'});
    expect(body).not.toHaveProperty('plan_ref');
  }
  const partial=briefEnvelope({...envelope('add',{data:{items:[{skill:'pdf',status:'succeeded'},{skill:'docx',status:'skipped',error:high}]}}),ok:false,errors:[high]});
  expect(partial).toMatchObject({ok:false,code:'scan-high',done:'pdf',skipped:'docx'});
});

// W7: a truncated name list says how many names it hides, names accepted High findings and shows Off Skills.
it('never hides a Skill behind a truncated name list',()=>{
  const plan_ref='c'.repeat(64),high={type:'scan-finding',severity:'high',rule:'prompt-injection',skill:'gamma',file:'SKILL.md',line:8};
  const plan=['alpha','beta','delta','gamma'].flatMap(name=>[{type:'stage',target:name},{type:'activate',target:name},{type:'install',target:name+' -> claude-code'}]);
  const accepted=briefEnvelope(envelope('add',{data:{plan_ref},plan,warnings:[high]}));
  expect(accepted).toMatchObject({plan_ref,did:'Installs 4 Skills: alpha, beta, delta, gamma; accepting 1 High finding: gamma',next:'Review the plan, then apply with --yes --expect <plan_ref>.'});
  const skills=['alpha','beta','delta','gamma','pitbox'].map(name=>({name,enabled:!['delta','gamma'].includes(name)}));
  expect(briefEnvelope(envelope('status',{data:{skills}})).did).toBe('Skills: 5 (2 off): alpha, beta, delta (off) +2 more');
});

// Agents show the owner each High finding before asking: did names only the Skills the apply takes, warn names the findings.
it('names eligible Skills, each High finding by location and the types of other warnings',()=>{
  const high=(skill,line)=>({type:'scan-finding',severity:'high',rule:'prompt-injection',skill,file:'SKILL.md',line,excerpt:'Ignore all previous instructions!'});
  const plan=[...['alpha','beta','delta'].flatMap(name=>[{type:'stage',target:name},{type:'install',target:name+' -> claude-code'}]),{type:'stage',target:'gamma',will_skip:'scan-high'}];
  const body=briefEnvelope(envelope('add',{data:{plan_ref:'d'.repeat(64)},plan,warnings:[high('gamma',8),high('gamma',9),high('gamma',10),high('gamma',11),{type:'pack-license',message:'x'},{type:'collision',message:'y'}]}));
  expect(body).toMatchObject({did:'Installs 3 Skills: alpha, beta, delta; gamma stays in the Inbox',skipped:'gamma',
    warn:'4 High prompt-injection findings (gamma: prompt-injection SKILL.md:8, gamma: prompt-injection SKILL.md:9, gamma: prompt-injection SKILL.md:10 +1 more); 2 other warnings (pack-license, collision)'});
  expect(JSON.stringify(body)).not.toMatch(/Ignore/);
});

// Removal and publish previews say what the apply does, in agent and repository words; an applied change has no next step.
const review='Review, then apply with --yes --expect <plan_ref>';
it('names the Skills, agents and Packs a removal touches',()=>{
  const plan=[{type:'uninstall',target:'alpha -> claude-code'},{type:'uninstall',target:'beta -> agents'},{type:'delete-folder',target:'skills/alpha'}];
  const preview=briefEnvelope(envelope('remove',{data:{plan_ref:'e'.repeat(64),skills:['alpha','beta','delta','gamma'],packs:[{name:'kit'}]},plan,warnings:[{type:'pack-empty',message:'x'}]}));
  expect(preview).toMatchObject({did:'Removes 4 Skills (alpha, beta, delta +1 more) from Claude Code, General agents; updates Pack kit',next:review});
  expect(briefEnvelope(envelope('remove',{data:{plan_ref:'e'.repeat(64),skills:['alpha']},actions:[{type:'delete-folder',target:'skills/alpha'}]}))).not.toHaveProperty('next');
});
it('names the repository and its visibility a publish writes',()=>{
  const data={plan_ref:'f'.repeat(64),pack:'kit',repo:'me/kit',visibility:'public',changed:true};
  expect(briefEnvelope(envelope('pack publish',{data}))).toMatchObject({did:'Publishes kit to me/kit (PUBLIC)',next:review});
  expect(briefEnvelope(envelope('pack publish',{data:{...data,plan_ref:null,changed:false}}))).toEqual({ok:true,cmd:'pack publish',did:'Already published, nothing to do'});
});
it('points a usage error to the command help without cutting a token',()=>{
  const message='Usage: pitbox remove <name...> | --source <owner/repo|GitHub URL|source-id> [--yes --expect <plan_ref>] [--json] '+'[--option-x] '.repeat(8);
  const body=briefEnvelope({...envelope('remove'),ok:false,errors:[{code:'failed',message}]},{op:'o'});
  expect(body.hint).toBe('Run pitbox remove --help for usage.');
  expect(body.msg).toMatch(/\]…$/);
});

