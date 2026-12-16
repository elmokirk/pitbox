// Plan 0.1.1: `remove` refuses a Skill that another Skill requires, in its preview, and names the way on. Removing it
// left the workspace invalid on disk, so the registry could not be rebuilt and every later write was refused.
import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import YAML from 'yaml';
import {bumpWorkspace,createSandbox} from './helpers/sandbox.mjs';

function requires(sb,name,skill,optional=false){
  bumpWorkspace(sb,name,`${name} uses ${skill}.\n`);
  const file=path.join(sb.skillDir(name),'skill.yaml');
  const manifest=YAML.parse(fs.readFileSync(file,'utf8'));
  manifest.dependencies=[{skill,optional}];
  fs.writeFileSync(file,YAML.stringify(manifest));
}
function setUp(name){
  const sb=createSandbox({name});
  for(const skill of ['base','middle','top','free'])sb.apply(['add',sb.source(skill)]);
  return sb;
}
const commit=sb=>{
  sb.apply(['registry','build']);
  sb.git(['add','-A']);
  expect(sb.git(['commit','-qm','owner records the dependencies']).status).toBe(0);
  return sb.git(['rev-parse','HEAD']).stdout.trim();
};

it('RISK-F1P-07 remove refuses a required Skill in text, JSON and brief, and the printed preview runs as printed',()=>{
  const sb=setUp('remove-required');
  try{
    requires(sb,'middle','base');
    requires(sb,'top','middle');
    const head=commit(sb);
    const json=sb.exec(['remove','base']);
    expect(json.status).toBe(1);
    expect(json.json.errors[0]).toMatchObject({code:'required-by',
      message:'base cannot be removed: other Skills require it (middle requires base).'});
    // The printed command takes every Skill that requires base, also through another Skill.
    expect(json.json.errors[0].hint).toContain('(pitbox remove base middle top)');
    expect(json.json.errors[0].hint).toMatch(/edit their skill\.yaml so they no longer require base/);
    const text=sb.exec(['remove','base'],{json:false});
    expect(text.status).toBe(1);
    expect(text.stdout+text.stderr).toMatch(/required-by: base cannot be removed[\s\S]*TIP: Remove the Skills that require it/);
    const brief=sb.exec(['remove','base','--brief'],{json:false});
    const body=JSON.parse(brief.stdout);
    expect(body).toMatchObject({ok:false,code:'required-by',next:'pitbox remove base middle top'});
    // Nothing changed: the Skill and HEAD are as before.
    expect(sb.skillDir('base')).not.toBeNull();
    expect(sb.git(['rev-parse','HEAD']).stdout.trim()).toBe(head);
    // The printed command runs as printed: a preview, then its apply removes all three and the workspace stays valid.
    const removed=sb.apply(body.next.split(' ').slice(1));
    expect(removed.data.skills.sort()).toEqual(['base','middle','top']);
    expect(sb.run(['validate']).ok).toBe(true);
    expect(sb.skillDir('free')).not.toBeNull();
    expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  }finally{sb.cleanup();}
},240000);

it('RISK-F1P-07 a plan reviewed before the dependency is refused on apply; an optional dependency never blocks',()=>{
  const sb=setUp('remove-required-apply');
  try{
    requires(sb,'top','free',true);
    commit(sb);
    const preview=sb.run(['remove','base']);
    requires(sb,'middle','base');
    commit(sb);
    const apply=sb.exec(['remove','base','--yes','--expect',preview.data.plan_ref]);
    expect(apply.status).toBe(1);
    expect(apply.json.errors[0].code).toBe('required-by');
    expect(sb.skillDir('base')).not.toBeNull();
    // free is required only optionally by top: it goes through.
    expect(sb.apply(['remove','free']).data.skills).toEqual(['free']);
    expect(sb.run(['validate']).ok).toBe(true);
  }finally{sb.cleanup();}
},240000);
