import {afterAll,beforeAll,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {removePath} from '../scripts/lib/fs-safe.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
let workspace;
beforeAll(()=>{workspace=createWorkspaceFixture();});
afterAll(()=>{if(workspace)fs.rmSync(workspace,{recursive:true,force:true});});
function invoke(...args){
  const command=spawnSync(process.execPath,[cli,...args,'--json'],{encoding:'utf8',timeout:30000,env:{...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace}});
  const response=JSON.parse(command.stdout);
  expect(response.schema_version).toBe(1); // every --json envelope carries the contract version
  return {status:command.status,response,stderr:command.stderr};
}

describe('read-only CLI JSON contract',()=>{
  it('reports version and registry checks as envelopes',()=>{
    expect(invoke('version').response.data.version).toBeTruthy();
    const registry=invoke('registry','check');
    expect(registry.status).not.toBe(0); // projections have not been built in the fixture
    expect(registry.response.errors.length).toBeGreaterThan(0);
  },20000);
  it('wraps preferences and provenance without prose',()=>{
    expect(invoke('settings','show').response.data.settings.preferences).toEqual({});
    expect(invoke('provenance','list').response.data.skills).toHaveLength(2);
  },20000);
  it('reports publication blockers as an unsuccessful envelope',()=>{
    const report=invoke('publish-audit','sample-skill');
    expect(report.status).not.toBe(0);
    expect(report.response.errors.some(error=>error.message.includes('publication is private'))).toBe(true);
  },20000);
  it('reports diagnostic state without mixing human output into JSON',()=>{
    const doctor=invoke('doctor');
    expect(doctor.response.command).toBe('doctor');
    expect(doctor.response.data.node).toBe(process.versions.node);
    const lab=invoke('lab','status');
    expect(lab.response.command).toBe('lab status');
    if(fs.existsSync(new URL('../scripts/skill-lab/skilllab.py',import.meta.url))){
      expect(lab.response.data.engine_version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(lab.response.data.config_present).toBe(false);
    }else{
      expect(lab.status).not.toBe(0);
      expect(lab.response.errors[0].message).toBe('Skill Lab is not part of Pitbox v0.1. See the roadmap.');
    }
    const labDoctor=invoke('lab','doctor');
    expect(labDoctor.status).not.toBe(0);
    expect(labDoctor.response.errors.length).toBeGreaterThan(0);
  },25000);
  it('wraps projections after their private fixture writes',()=>{
    const registry=invoke('registry','report');
    expect(registry.response.data.skills).toBe(2);
    const harness=invoke('harness','audit');
    expect(harness.response.data.skills).toBeInstanceOf(Array);
    expect(fs.existsSync(path.join(workspace,'registry','harness-audit.json'))).toBe(true);
  },20000);
  it('previews harness alignment without invoking an installer',()=>{
    const preview=invoke('harness','sync','--target','agents');
    expect(preview.status).toBe(0);
    expect(preview.response.command).toBe('harness sync');
    expect(preview.response.data.summary.install).toBe(2);
    expect(preview.response.plan).toHaveLength(2);
    expect(preview.response.actions).toEqual([]);
  },20000);
  it('counts a universal installation for both harnesses that consume it',()=>{
    const destination=path.join(workspace,'.agents','skills','sample-skill');
    fs.mkdirSync(destination,{recursive:true});
    fs.copyFileSync(path.join(workspace,'skills','active','meta','sample-skill','SKILL.md'),path.join(destination,'SKILL.md'));
    const audit=invoke('harness','audit');
    expect(audit.response.data.skills.find(skill=>skill.name==='sample-skill').present).toEqual(['codex','opencode','pi','cursor']);
    expect(audit.response.data.router_guarantee.violations).toEqual([]);
    invoke('registry','report');
    const report=JSON.parse(fs.readFileSync(path.join(workspace,'registry','install-status.json'),'utf8'));
    expect(report.skills.find(skill=>skill.name==='sample-skill').installed_in).toEqual(['codex','opencode','pi','cursor']);
    const preview=invoke('harness','sync','--target','codex');
    expect(preview.response.plan.find(action=>action.target==='sample-skill -> agents').type).toBe('none');
  },20000);
  it('reports a legacy-only install without overwriting it through alignment',()=>{
    const legacy=path.join(workspace,'.opencode','skills','sample-helper');fs.mkdirSync(legacy,{recursive:true});
    fs.copyFileSync(path.join(workspace,'skills','active','meta','sample-helper','SKILL.md'),path.join(legacy,'SKILL.md'));
    const audit=invoke('harness','audit');
    const helper=audit.response.data.skills.find(skill=>skill.name==='sample-helper');
    expect(helper.status).toBe('legacy-only');
    expect(helper.legacy_present).toContain('opencode-old-legacy');
    const preview=invoke('harness','sync','--target','agents');
    expect(preview.response.data.summary.legacy).toBe(1);
    expect(preview.response.plan.find(action=>action.target==='sample-helper -> agents').type).toContain('skip (legacy-only');
    const shared=invoke('harness','sync','--target','codex');
    expect(shared.response.plan.find(action=>action.target==='sample-helper -> agents').type).toContain('skip (legacy-only');
    invoke('registry','report');
    const report=JSON.parse(fs.readFileSync(path.join(workspace,'registry','install-status.json'),'utf8'));
    expect(report.skills.find(skill=>skill.name==='sample-helper').legacy_installed_in).toContain('opencode-old-legacy');
  },20000);
  it('skips same-version content divergence outside SKILL.md across sync entry points',()=>{
    const installed=path.join(workspace,'.agents','skills','sample-skill');
    fs.mkdirSync(installed,{recursive:true});
    fs.copyFileSync(path.join(workspace,'skills','active','meta','sample-skill','SKILL.md'),path.join(installed,'SKILL.md'));
    const localFile=path.join(installed,'local-reference.md');fs.writeFileSync(localFile,'harness-only change');
    try{
      const audit=invoke('harness','audit');
      expect(audit.response.data.skills.find(skill=>skill.name==='sample-skill').drift.kind).toBe('content');
      const alignment=invoke('harness','sync','--target','agents');
      expect(alignment.response.data.summary.content_diverged).toBe(1);
      expect(alignment.response.plan.find(action=>action.target==='sample-skill -> agents').type).toContain('content-diverged');
      expect(invoke('sync','sample-skill','--target','agents').response.plan[0].type).toBe('skip');
      expect(invoke('sync-all','--target','agents').response.plan[0].assessments.find(item=>item.name==='sample-skill').action).toBe('skip');
    }finally{fs.rmSync(installed,{recursive:true,force:true});}
  },20000);
  it('shows the same broken library-router result in text and JSON',()=>{
    const bundle=path.join(workspace,'skills','active','meta','sample-library');fs.mkdirSync(bundle);
    const sample=path.join(workspace,'skills','active','meta','sample-skill');
    fs.writeFileSync(path.join(bundle,'skill.yaml'),fs.readFileSync(path.join(sample,'skill.yaml'),'utf8').replace('name: sample-skill','name: sample-library'));
    fs.writeFileSync(path.join(bundle,'SKILL.md'),fs.readFileSync(path.join(sample,'SKILL.md'),'utf8').replaceAll('sample-skill','sample-library'));
    const report=invoke('harness','audit').response.data.router_guarantee;
    expect(report).toEqual({checked:1,violations:[{name:'sample-library',reason:'fail:no-skills-dir'}]});
    const text=spawnSync(process.execPath,[cli,'harness','audit'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace}});
    expect(text.stdout).toContain('BUNDLE CHECKS\n  1 bundle(s) checked, 1 violation(s): sample-library: fail:no-skills-dir');
  },20000);
  it('shows version and content differences together and names the refresh backup',()=>{
    const name='sample-skill';
    const dir=path.join(workspace,'.agents','skills',name);
    const file=path.join(dir,'SKILL.md');
    const original=fs.readFileSync(path.join(workspace,'skills','active','meta',name,'SKILL.md'),'utf8');
    const description='Installed description 🎯';
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file,original.replace('version: 1.0.0','version: 0.9.0')
      .replace(/^description:.*$/m,'description: '+description)+'\nInstalled edit.\n');
    try{
      const data=invoke('harness','audit').response.data;
      const target=data.skills.find(skill=>skill.name===name).targets.agents;
      const drift={kind:'version',direction:'behind',content_changed:true};
      expect(target).toMatchObject({state:'older_copy',drift});
      expect(data.storage_groups.find(group=>group.id==='agents').load_estimate)
        .toEqual({skills:1,description_chars:[...description].length});
      const diff=invoke('diff',name,'--target','agents').response.data;
      expect(diff.drift).toMatchObject(drift);
      expect(diff.files.find(entry=>entry.path==='SKILL.md').hunks.join('\n')).toContain('+Installed edit.');
      const text=spawnSync(process.execPath,[cli,'diff',name,'--target','agents'],{
        encoding:'utf8',timeout:30000,env:{...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace}
      });
      expect(text.stdout).toContain('Older copy installed + content differs');
      expect(text.stdout).toContain('Backup: registry/_backups/sample-skill/agents-');
      const refresh=invoke('harness','sync','--target','agents').response;
      expect(refresh.plan.find(entry=>entry.target===name+' -> agents')).toMatchObject({
        type:'refresh',backup_dir:expect.stringContaining('registry/_backups/sample-skill/agents-')
      });
      expect(refresh.warnings).toContainEqual(expect.objectContaining({type:'refresh-content'}));
    }finally{removePath(dir,{recursive:true,force:true});}
  },20000);
  it.each([undefined,'no frontmatter here'])('reports invalid SKILL.md (%s) in audit, sync and registry views',text=>{
    const installed=path.join(workspace,'.agents','skills','sample-skill');
    fs.mkdirSync(installed,{recursive:true});
    const skillFile=path.join(installed,'SKILL.md');
    if(text===undefined)removePath(skillFile,{force:true});
    else fs.writeFileSync(skillFile,text);
    const audit=invoke('harness','audit');
    expect(audit.response.data.skills.find(skill=>skill.name==='sample-skill').status).toBe('invalid-install');
    const preview=invoke('harness','sync','--target','codex');
    expect(preview.response.data.summary.invalid).toBe(1);
    expect(preview.response.plan.find(action=>action.target==='sample-skill -> agents').type).toBe('skip (broken-or-invalid install)');
    expect(preview.response.warnings.some(warning=>warning.type==='invalid-install')).toBe(true);
    invoke('registry','report');
    const report=JSON.parse(fs.readFileSync(path.join(workspace,'registry','install-status.json'),'utf8'));
    const skill=report.skills.find(entry=>entry.name==='sample-skill');
    expect(skill.installed_in).toEqual([]);
    expect(skill.invalid_installed_in).toContain('codex');
  },20000);
});
