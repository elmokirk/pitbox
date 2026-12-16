// Plan 0.1.1, red team finding CL2-01: a kept edit ("pitbox update <name> --from <target id>") is never undone by the
// next update. Real commands in a sandbox; the upstream is a local Git repository served as a GitHub source.
import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';
import {assertRestorable,captureOrigins,commandArgv,createSandbox,removeTree} from './helpers/sandbox.mjs';

const SKILL='tidy-notes',MARK='EDIT-MARKER kept team rule',UPSTREAM='Upstream revision line.';
const boxes=[];
afterEach(()=>{for(const sb of boxes.splice(0))sb.cleanup();});

function setup({keep=true,targets='claude-code'}={}){
  const sb=createSandbox({name:'kept'});boxes.push(sb);
  sb.githubMirror('acme/skills',{[SKILL]:{}});
  sb.apply(['add',`acme/skills/${SKILL}`,'--install',targets]);
  if(keep){
    fs.appendFileSync(path.join(sb.installed('claude-code',SKILL),'SKILL.md'),`\n## Team rule\n${MARK}\n`);
    sb.apply(['update',SKILL,'--from','claude-code']);
  }
  return sb;
}
// A new upstream commit, pushed to both served mirrors.
function changeUpstream(sb){
  const work=path.join(sb.base,'mirror-work','acme','skills');
  fs.appendFileSync(path.join(work,'skills',SKILL,'SKILL.md'),`\n${UPSTREAM}\n`);
  const git=args=>{
    const r=spawnSync('git',['-c','core.autocrlf=false',...args],{cwd:work,env:sb.env,encoding:'utf8'});
    if(r.status!==0)throw new Error(r.stderr);
  };
  git(['commit','-qam','upstream change','--author','m <m@example.invalid>']);
  for(const suffix of ['','.git'])git(['push','-q',path.join(sb.mirror,'acme','skills'+suffix),'HEAD:main']);
}
const skillText=sb=>fs.readFileSync(path.join(sb.skillDir(SKILL),'SKILL.md'),'utf8');
const agentText=sb=>fs.readFileSync(path.join(sb.installed('claude-code',SKILL),'SKILL.md'),'utf8');
const version=sb=>/^version: (.+)$/m.exec(fs.readFileSync(path.join(sb.skillDir(SKILL),'skill.yaml'),'utf8'))[1];
const item=(envelope,code)=>envelope.data.items.find(entry=>entry?.skill===SKILL&&entry.error?.code===code);

describe('kept edits and the next update',()=>{
  it('RISK-CL3-01 preserves a legacy kept edit when the recorded upstream revision is still current',()=>{
    const sb=setup(),manifest=path.join(sb.skillDir(SKILL),'skill.yaml');
    const record=YAML.parse(fs.readFileSync(manifest,'utf8'));
    delete record.provenance_meta.taken_digest;
    delete record.provenance_meta.kept_edit;
    record.provenance_meta.source_digest.value='0'.repeat(64);
    record.provenance_meta.updated_by='upstream:harness-copy';
    fs.writeFileSync(manifest,YAML.stringify(record));
    const one=sb.run(['update',SKILL,'--force']);
    expect(one.data).toMatchObject({state:'local-changes',changed:false,upstream_changed:false,local_changes:true});
    const batch=sb.run(['update','--all','--check']);
    expect(item(batch,'local-changes')).toBeTruthy();
    expect(batch.plan.find(step=>step.target===SKILL)?.changed).toBe(false);
    expect(skillText(sb)).toContain(MARK);
    expect(agentText(sb)).toContain(MARK);
  },240000);

  it('RISK-CL2-01 a kept edit with an unchanged upstream: update <name> and update --all both report nothing to update',()=>{
    const sb=setup(),before=version(sb);
    const one=sb.run(['update',SKILL]);
    expect(one.data).toMatchObject({state:'local-changes',changed:false,upstream_changed:false,local_changes:true});
    const text=sb.exec(['update',SKILL],{json:false}).text;
    expect(text).toContain('local changes, upstream unchanged');
    expect(text).not.toContain('source identical');
    const check=sb.run(['update','--all','--check']);
    expect(item(check,'local-changes')).toBeTruthy();
    expect(check.plan.find(step=>step.target===SKILL)).toMatchObject({changed:false,direction:'local-changes'});
    const checkText=sb.exec(['update','--all','--check'],{json:false}).text;
    expect(checkText).toContain('0 updates ready');
    expect(checkText).toContain('local changes, upstream unchanged');
    const applied=sb.run(['update','--all','--yes','--expect',check.data.plan_ref]);
    expect(applied.data.updated).toBe(0);
    expect(skillText(sb)).toContain(MARK);
    expect(agentText(sb)).toContain(MARK);
    expect(version(sb)).toBe(before);
  },240000);

  it('RISK-CL2-01 a kept edit with a changed upstream: update --all leaves it out; update <name> names the replaced local '+
    'changes and the restore brings them back',()=>{
    const sb=setup();changeUpstream(sb);
    const brief=sb.exec(['update',SKILL,'--force','--brief']).json;
    expect(brief.next).toBe(`pitbox update ${SKILL} --force --check --json`);
    expect(brief.warn).toContain('This plan replaces local changes. The owner decides.');
    expect(brief.warn).toContain(`pitbox update ${SKILL} --force --brief --yes --expect`);
    const batchBrief=sb.exec(['update','--all','--check','--brief']).json;
    expect(batchBrief.did).toBe('Updates ready: 0');
    expect(batchBrief.skipped).toBe(SKILL);
    expect(batchBrief.done).toBeUndefined();
    const check=sb.run(['update','--all','--check']);
    expect(item(check,'replaces-local-changes')?.error.hint).toBe(`Look at it: pitbox update ${SKILL}`);
    const checkText=sb.exec(['update','--all','--check'],{json:false}).text;
    expect(checkText).toContain('0 updates ready');
    expect(checkText).toContain(`Look at it: pitbox update ${SKILL}`);
    expect(sb.run(['update','--all','--yes','--expect',check.data.plan_ref]).data.updated).toBe(0);
    expect(skillText(sb)).toContain(MARK);

    const preview=sb.exec(['update',SKILL],{json:false});
    const lines=preview.stdout.split('\n'),warned=lines.findIndex(line=>line.includes(`This update replaces local changes in ${SKILL}`));
    expect(warned).toBeGreaterThanOrEqual(0);
    expect(lines[warned]).toContain('SKILL.md');
    expect(warned).toBeLessThan(lines.findIndex(line=>line.startsWith('PLAN ')));
    const reviewed=sb.run(['update',SKILL]);
    expect(reviewed.data).toMatchObject({state:'replaces-local-changes',upstream_changed:true,local_changes:true});
    const refused=sb.exec(['update',SKILL,'--yes']);
    expect(refused.status).toBe(1);
    expect(skillText(sb)).toContain(MARK);
    const origins=captureOrigins([sb.skillDir(SKILL),sb.installed('claude-code',SKILL)]);
    const applied=sb.run(['update',SKILL,'--yes','--expect',reviewed.data.plan_ref]);
    expect(skillText(sb)).toContain(UPSTREAM);
    expect(skillText(sb)).not.toContain(MARK);
    assertRestorable(origins,applied,sb);
  },240000);

  it('RISK-CL2-01 without local changes a changed upstream updates as before, in update <name> and update --all',()=>{
    const sb=setup({keep:false});changeUpstream(sb);
    expect(sb.run(['update',SKILL]).data).toMatchObject({state:'update',upstream_changed:true,local_changes:false});
    const check=sb.run(['update','--all','--check']);
    expect(check.plan.find(step=>step.target===SKILL)).toMatchObject({changed:true,direction:'update'});
    const applied=sb.run(['update','--all','--yes','--expect',check.data.plan_ref]);
    expect(applied.data.updated).toBe(1);
    expect(skillText(sb)).toContain(UPSTREAM);
    expect(agentText(sb)).toContain(UPSTREAM);
    // The update records the bytes it took: the next check sees neither side moved.
    expect(sb.run(['update',SKILL]).data).toMatchObject({changed:false});
  },240000);

  it('RISK-CL2-01 --json and --brief carry the same state as the text',()=>{
    const sb=setup();
    const brief=sb.exec(['update',SKILL,'--brief'],{json:false}).stdout;
    expect(brief).toContain('local-changes');
    const allBrief=sb.exec(['update','--all','--check','--brief'],{json:false}).stdout;
    expect(allBrief).toContain('local-changes');
    changeUpstream(sb);
    const changed=sb.run(['update',SKILL]);
    expect(changed.warnings.some(warning=>warning.type==='replaces-local-changes')).toBe(true);
    const changedBrief=sb.exec(['update',SKILL,'--brief']).json;
    expect(changedBrief.warn).toContain('This plan replaces local changes. The owner decides.');
    expect(changedBrief.next).toBe(`pitbox update ${SKILL} --check --json`);
    expect(sb.exec(['update','--all','--check','--brief'],{json:false}).stdout).toContain('replaces-local-changes');
  },240000);
  it('RISK-K3T-05 diff --json carries the keep-the-edit command, and that command keeps the edit as printed',()=>{
    const sb=setup({keep:false});
    fs.appendFileSync(path.join(sb.installed('claude-code',SKILL),'SKILL.md'),`\n${MARK}\n`);
    const diff=sb.run(['diff',SKILL,'--target','claude-code']);
    const keep=diff.suggestions.find(entry=>entry.type==='keep-installed');
    expect(keep.payload.command).toBe(`pitbox update ${SKILL} --from claude-code`);
    sb.apply(commandArgv(keep.payload.command).slice(1));
    expect(skillText(sb)).toContain(MARK);
  },240000);

  it('RISK-K3T-09 two agent copies with different edits are refused with a code, in text and JSON, naming both keep commands',()=>{
    const sb=createSandbox({name:'twoedits'});boxes.push(sb);
    sb.addInstalled('loose','claude-code,agents');
    removeTree(path.join(sb.sources,'loose'));
    for(const id of ['claude-code','agents'])fs.appendFileSync(path.join(sb.installed(id,'loose'),'SKILL.md'),`\nEdit for ${id}.\n`);
    const text=sb.exec(['update','loose'],{json:false});
    expect(text.status).toBe(1);
    expect(text.stderr.startsWith('divergent-copies: ')).toBe(true);
    for(const id of ['claude-code','agents'])expect(text.stderr).toContain(`pitbox update loose --from ${id}`);
    expect(sb.exec(['update','loose']).json.errors[0].code).toBe('divergent-copies');
  },240000);
  it('RISK-F3T-01 an older copy (update --no-sync) is never offered as an edit and never blocks',()=>{
    const sb=setup({keep:false});changeUpstream(sb);
    sb.apply(['update',SKILL,'--no-sync']);
    const r=sb.run(['update',SKILL]);
    expect(r.warnings.filter(w=>w.type==='kept-edit-available')).toEqual([]);
    expect(r.warnings.find(w=>w.type==='older-copy')?.message).toContain('claude-code');
    expect(sb.exec(['update',SKILL],{json:false}).text).not.toContain('--from claude-code');
  },240000);

  it('RISK-F3T-01 an untouched copy beside an edited workspace is not offered as an edit',()=>{
    const sb=setup({keep:false});
    fs.appendFileSync(path.join(sb.skillDir(SKILL),'SKILL.md'),'\nWorkspace hand edit.\n');
    const r=sb.run(['update',SKILL]);
    expect(r.data.state).toBe('local-changes');
    expect(r.warnings.filter(w=>w.type==='kept-edit-available')).toEqual([]);
  },240000);

  it('RISK-F3T-01 one older and one edited copy: the edited one is offered, the older one is named as older, no refusal',()=>{
    const sb=setup({keep:false,targets:'claude-code,agents'});changeUpstream(sb);
    sb.apply(['update',SKILL,'--no-sync']);
    fs.appendFileSync(path.join(sb.installed('agents',SKILL),'SKILL.md'),'\nShared folder edit.\n');
    const r=sb.exec(['update',SKILL]);
    expect(r.status).toBe(0);
    const kept=r.json.warnings.filter(w=>w.type==='kept-edit-available');
    expect(kept.length).toBe(1);
    expect(kept[0].message).toContain(`pitbox update ${SKILL} --from agents`);
    expect(r.json.warnings.find(w=>w.type==='older-copy')?.message).toContain('claude-code');
  },240000);

  it('RISK-F3T-02 an edited copy that was not kept: update --all leaves the Skill out; update <name> says it replaces the edited copy',()=>{
    const sb=setup({keep:false});
    fs.appendFileSync(path.join(sb.installed('claude-code',SKILL),'SKILL.md'),`\n${MARK}\n`);
    changeUpstream(sb);
    const check=sb.run(['update','--all','--check']);
    const left=item(check,'edited-copy');
    expect(left.error.hint).toContain(`pitbox update ${SKILL} --from claude-code`);
    expect(left.error.hint).toContain(`pitbox update ${SKILL}`);
    expect(sb.exec(['update','--all','--check'],{json:false}).text)
      .toContain('The installed copy in claude-code holds an edit that this refresh would replace; left out.');
    expect(sb.run(['update','--all','--yes','--expect',check.data.plan_ref]).data.updated).toBe(0);
    expect(agentText(sb)).toContain(MARK);
    const text=sb.exec(['update',SKILL],{json:false}).stdout.split('\n');
    const warned=text.findIndex(line=>line.includes('replaces an edited installed copy'));
    expect(warned).toBeGreaterThanOrEqual(0);
    expect(warned).toBeLessThan(text.findIndex(line=>line.startsWith('PLAN ')));
    const reviewed=sb.run(['update',SKILL]);
    expect(sb.exec(['update',SKILL,'--yes']).status).toBe(1);
    const origins=captureOrigins([sb.skillDir(SKILL),sb.installed('claude-code',SKILL)]);
    const applied=sb.run(['update',SKILL,'--yes','--expect',reviewed.data.plan_ref]);
    expect(agentText(sb)).not.toContain(MARK);
    assertRestorable(origins,applied,sb);
  },240000);

  it('RISK-F3T-05 a Skill added from a local folder: after an upstream change update knows the direction',()=>{
    const sb=createSandbox({name:'folder'});boxes.push(sb);
    sb.addInstalled('loose','claude-code');
    fs.appendFileSync(path.join(sb.sources,'loose','SKILL.md'),'\nUpstream folder change.\n');
    expect(sb.run(['update','loose']).data).toMatchObject({state:'update',upstream_changed:true,local_changes:false});
    fs.appendFileSync(path.join(sb.skillDir('loose'),'SKILL.md'),'\nWorkspace hand edit.\n');
    expect(sb.run(['update','loose']).data).toMatchObject({state:'replaces-local-changes',upstream_changed:true,local_changes:true});
  },240000);

  it('RISK-F3T-06 keeping an edit of a Bundle member from an installed copy applies and bumps the member',()=>{
    const sb=createSandbox({name:'bundle'});boxes.push(sb);
    sb.githubMirror('acme/skills',{kit:{},'kit-helper':{path:'skills/kit/skills/kit-helper'}});
    sb.apply(['add','acme/skills/kit','--install','claude-code']);
    const member=path.join(sb.installed('claude-code','kit'),'skills','kit-helper','SKILL.md');
    fs.appendFileSync(member,'\nMember edit kept.\n');
    const memberDir=path.join(sb.skillDir('kit'),'skills','kit-helper');
    const before=/^version: (.+)$/m.exec(fs.readFileSync(path.join(memberDir,'skill.yaml'),'utf8'))[1];
    sb.apply(['update','kit','--from','claude-code']);
    expect(fs.readFileSync(path.join(memberDir,'SKILL.md'),'utf8')).toContain('Member edit kept.');
    expect(/^version: (.+)$/m.exec(fs.readFileSync(path.join(memberDir,'skill.yaml'),'utf8'))[1]).not.toBe(before);
  },240000);
});

describe('closing items of the kept-edit fix (integration step)',()=>{
  it('RISK-F3U-01 an edit outside SKILL.md beside an uncommitted workspace edit counts as an edit, not as older',()=>{
    const sb=setup({keep:false});
    fs.writeFileSync(path.join(sb.installed('claude-code',SKILL),'notes.md'),`${MARK}\n`);
    fs.appendFileSync(path.join(sb.skillDir(SKILL),'SKILL.md'),'\nWorkspace hand edit.\n');
    const r=sb.run(['update',SKILL]);
    expect(r.warnings.find(w=>w.type==='older-copy')).toBeUndefined();
    expect(r.warnings.find(w=>w.type==='kept-edit-available')?.message).toContain(`pitbox update ${SKILL} --from claude-code`);
  },240000);

  it('RISK-F3U-02 keeping one copy while another is only older: the preview offers no keep command for the older copy',()=>{
    const sb=setup({keep:false,targets:'claude-code,agents'});changeUpstream(sb);
    sb.apply(['update',SKILL,'--no-sync']);
    fs.appendFileSync(path.join(sb.installed('agents',SKILL),'SKILL.md'),'\nShared folder edit.\n');
    const r=sb.exec(['update',SKILL,'--from','agents']);
    expect(r.status,r.text).toBe(0);
    expect(r.json.warnings.find(w=>w.type==='other-copy-replaced')).toBeUndefined();
    expect(r.json.warnings.find(w=>w.type==='older-copy')?.message).toContain('claude-code');
    expect(r.text).not.toContain('--from claude-code');
  },240000);

  it('RISK-F3U-03 an older copy beside workspace changes names no sync command that would fail; without them it does and it runs',()=>{
    const sb=setup({keep:false});changeUpstream(sb);
    sb.apply(['update',SKILL,'--no-sync']);
    const clean=sb.run(['update',SKILL]).warnings.find(w=>w.type==='older-copy').message;
    const command=/pitbox sync \S+ --target \S+?(?=\.$)/.exec(clean)?.[0];
    expect(command).toBe(`pitbox sync ${SKILL} --target claude-code`);
    expect(sb.exec(commandArgv(command).slice(1)).status).toBe(0);
    fs.appendFileSync(path.join(sb.skillDir(SKILL),'SKILL.md'),'\nWorkspace hand edit.\n');
    const dirty=sb.run(['update',SKILL]).warnings.find(w=>w.type==='older-copy').message;
    expect(dirty).not.toContain('pitbox sync');
    expect(dirty).toContain('the next sync or update of this Skill refreshes it');
  },240000);

  it('RISK-F3U-05 a Skill from a local folder keeps tracking that folder: no source-tracking change, origin kept',()=>{
    const sb=createSandbox({name:'folder-origin'});boxes.push(sb);
    sb.addInstalled('loose','claude-code');
    const manifest=()=>fs.readFileSync(path.join(sb.skillDir('loose'),'skill.yaml'),'utf8');
    const origin=/origin_url: (.+)$/m.exec(manifest())?.[1];
    expect(origin).toBeTruthy();
    fs.appendFileSync(path.join(sb.sources,'loose','SKILL.md'),'\nUpstream folder change.\n');
    const preview=sb.run(['update','loose']);
    expect(preview.warnings.find(w=>w.type==='source-tracking-change')).toBeUndefined();
    sb.run(['update','loose','--yes','--expect',preview.data.plan_ref]);
    expect(/origin_url: (.+)$/m.exec(manifest())?.[1]).not.toBe('null');
  },240000);

  it('RISK-K4B-NEXT printed commands carry known values: diff hint, adopt step and the diff brief next run as printed',()=>{
    const sb=createSandbox({name:'printed'});boxes.push(sb);
    sb.addInstalled('loose','claude-code,agents');
    removeTree(path.join(sb.sources,'loose'));
    for(const id of ['claude-code','agents'])fs.appendFileSync(path.join(sb.installed(id,'loose'),'SKILL.md'),`\nEdit for ${id}.\n`);
    const refused=sb.exec(['update','loose']).json.errors[0];
    expect(refused.hint).not.toContain('<');
    for(const id of ['claude-code','agents'])expect(refused.hint).toContain(`pitbox diff loose --target ${id}`);
    const shown=sb.exec(['diff','loose','--target','agents']);
    expect(shown.status,shown.text).toBe(0);
    const brief=JSON.parse(sb.exec(['diff','loose','--target','claude-code','--brief'],{json:false}).stdout);
    expect(brief.next).toBe('pitbox update loose --from claude-code');
    // A copy that is not in the workspace: the adopt step names the real folder and previews as printed.
    const stray=path.join(sb.home,'.claude','skills','stray');
    fs.mkdirSync(stray,{recursive:true});
    fs.writeFileSync(path.join(stray,'SKILL.md'),'---\nname: stray\ndescription: A stray Skill.\n---\n# Stray\n');
    const missing=sb.exec(['diff','stray','--target','claude-code']).json.errors[0].message;
    const adopt=/pitbox adopt stray$/.exec(missing)?.[0];
    expect(adopt,missing).toBeTruthy();
    const adopted=sb.exec(commandArgv(adopt).slice(1));
    expect(adopted.status,adopted.text).toBe(0);
    expect(sb.exec(['diff','stray','--target','agents']).json.errors[0].message).toContain('the usage is: pitbox adopt <name> or pitbox adopt --path <folder>');
  },300000);
});
