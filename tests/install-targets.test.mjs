// per-harness install targets (claude-code, agents, pi, opencode,
// cursor), availability by config folder, target-scoped removal,
// double-visibility warnings and --replace-divergent with a bounded backup.
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {installTargets,ownTargetDir,ownTargetConfigDir,scanTargetInstallations} from '../scripts/lib/harness-paths.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const workspaces=[];
beforeEach(()=>{vi.stubEnv('CLAUDE_CONFIG_DIR','');vi.stubEnv('XDG_CONFIG_HOME','');});
afterEach(()=>{vi.unstubAllEnvs();for(const dir of workspaces.splice(0))fs.rmSync(dir,{recursive:true,force:true});});

// Scratch home with the five harness folders empty; own config folders are
// created on demand so availability tests control them precisely.
function home(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-targets-home-'));
  workspaces.push(dir);
  return dir;
}
function workspace(){
  const dir=createWorkspaceFixture();
  workspaces.push(dir);
  fs.writeFileSync(path.join(dir,'registry','harnesses.yaml'),'harnesses:\n  codex: {enabled: true}\n  opencode: {enabled: true}\n  pi: {enabled: true}\n  cursor: {enabled: true}\n  claude-code: {enabled: true}\n');
  for(const name of ['sample-skill','sample-helper']){
    const file=path.join(dir,'skills','active','meta',name,'skill.yaml');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('targets: [codex, opencode]','targets: [codex, claude-code, opencode, pi, cursor]'));
  }
  return dir;
}
// Fake installer: claude-code writes .claude/skills, every universal agent .agents/skills.
function runner(root){
  const bin=path.join(root,'fake-bin');fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,'package.json'),'{}');
  const npx=path.join(bin,'npx-cli.js');
  fs.writeFileSync(npx,"#!/usr/bin/env node\nconst fs=require('node:fs'),path=require('node:path');const a=process.argv.slice(process.argv[2]==='--prefix'?4:2),home=process.env.USERPROFILE||process.env.HOME;const end=a.findIndex((x,i)=>i>a.indexOf('-a')&&x.startsWith('-'));const targets=a.slice(a.indexOf('-a')+1,end<0?a.length:end);fs.appendFileSync(path.join(home,'calls.jsonl'),JSON.stringify(targets)+'\\n');for(const target of targets)for(const name of a.includes('--skill')?[a[a.indexOf('--skill')+1]]:a.slice(a.indexOf('-s')+1,a.indexOf('-a'))){const folder={'claude-code':'.claude/skills'}[target]||'.agents/skills';const dest=path.join(home,folder,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.rmSync(dest,{recursive:true,force:true});fs.cpSync(a.includes('--skill')?a[2]:path.join(a[2],name),dest,{recursive:true});}\n");
  fs.writeFileSync(path.join(bin,'npm-cli.js'),'#!/usr/bin/env node\nconsole.log(JSON.stringify("1.11.0"));\n');
  return {PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin};
}
function cli2run(root,homeDir,extraEnv={}){
  const env={...process.env,PITBOX_ROOT:root,HOME:homeDir,USERPROFILE:homeDir,CLAUDE_CONFIG_DIR:'',XDG_CONFIG_HOME:'',DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',npm_config_offline:'true',...extraEnv};
  return (args,json=true)=>{
    const r=spawnSync(process.execPath,[cli,...args,...(json?['--json']:[])],{env,encoding:'utf8',timeout:30000});
    return {...r,body:json?(()=>{try{return JSON.parse(r.stdout);}catch{return null;}})():null};
  };
}

describe('install target resolution and availability',()=>{
  it('resolves every target id, honouring CLAUDE_CONFIG_DIR and XDG_CONFIG_HOME',()=>{
    const base=home();
    vi.stubEnv('CLAUDE_CONFIG_DIR','  custom-claude  ');
    vi.stubEnv('XDG_CONFIG_HOME','custom-xdg');
    const targets=Object.fromEntries(installTargets(base).map(target=>[target.id,target]));
    expect(Object.keys(targets)).toEqual(['claude-code','agents','pi','opencode','cursor']);
    expect(targets['claude-code'].destination).toBe(path.resolve('custom-claude','skills'));
    expect(targets.agents.destination).toBe(path.join(base,'.agents','skills'));
    expect(targets.pi.destination).toBe(path.join(base,'.pi','agent','skills'));
    expect(targets.opencode.destination).toBe(path.resolve('custom-xdg','opencode','skills'));
    expect(targets.cursor.destination).toBe(path.join(base,'.cursor','skills'));
    expect(ownTargetConfigDir('opencode',base)).toBe(path.resolve('custom-xdg','opencode'));
    vi.stubEnv('XDG_CONFIG_HOME','');
    expect(ownTargetDir('opencode',base)).toBe(path.join(base,'.config','opencode','skills'));
    vi.stubEnv('CLAUDE_CONFIG_DIR','');
    expect(ownTargetDir('pi',base)).toBe(path.join(base,'.pi','agent','skills'));
  });
  it('offers harness-own targets only when their config folder exists',()=>{
    const base=home();
    let targets=Object.fromEntries(installTargets(base).map(target=>[target.id,target]));
    expect(targets['claude-code'].available).toBe(true);
    expect(targets.agents.available).toBe(true);
    for(const id of ['pi','opencode','cursor'])expect(targets[id].available,{id}).toBe(false);
    fs.mkdirSync(ownTargetConfigDir('pi',base),{recursive:true});
    fs.mkdirSync(ownTargetConfigDir('opencode',base),{recursive:true});
    targets=Object.fromEntries(installTargets(base).map(target=>[target.id,target]));
    expect(targets.pi.available).toBe(true);
    expect(targets.opencode.available).toBe(true);
    expect(targets.cursor.available).toBe(false);
    expect(targets.pi.visible_to).toEqual(['pi']);
    expect(targets.agents.visible_to).toEqual(['codex','cursor','opencode','pi']);
    expect(targets.agents.label).toBe(`~/.agents/skills (General agents)`);
  });
  it('refuses an own target whose config folder is missing',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    const result=run(['sync','sample-skill','--target','pi']);
    expect(result.status).not.toBe(0);
    expect(result.body.errors[0].message).toContain("Pi's own folder ~/.pi was not found");
    expect(fs.existsSync(ownTargetDir('pi',homeDir))).toBe(false);
  });
});

describe('sync and deactivate on every target',()=>{
  it('syncs to pi by copying only into ~/.pi/agent/skills',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('pi',homeDir),{recursive:true});
    const preview=run(['sync','sample-skill','--target','pi']);
    expect(preview.status,preview.stdout).toBe(0);
    expect(preview.body.plan).toHaveLength(1);
    expect(preview.body.plan[0]).toMatchObject({type:'install',target:'sample-skill -> pi'});
    expect(preview.body.data.install_targets.find(t=>t.id==='pi')).toMatchObject({available:true});
    const applied=run(['sync','sample-skill','--target','pi','--yes','--expect',preview.body.data.plan_ref]);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(fs.existsSync(path.join(homeDir,'.pi','agent','skills','sample-skill','SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(homeDir,'.agents','skills','sample-skill'))).toBe(false);
    expect(fs.existsSync(path.join(homeDir,'calls.jsonl'))).toBe(false);
    const audit=run(['harness','audit']).body.data;
    const row=audit.skills.find(s=>s.name==='sample-skill');
    expect(row.targets.pi).toMatchObject({kind:'copy',visible_to:['pi'],drift:null});
    expect(row.targets.agents.kind).toBe('missing');
    expect(audit.install_targets.map(t=>t.id)).toEqual(['claude-code','agents','pi','opencode','cursor']);
  });
  it('maps --target codex to the shared agents folder with a one-line note',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    const preview=run(['sync','sample-skill','--target','codex']);
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    expect(preview.stderr).toContain('Codex has no own global Skills folder');
    expect(preview.body.plan[0].target).toBe('sample-skill -> agents');
    const applied=run(['sync','sample-skill','--target','codex','--yes','--expect',preview.body.data.plan_ref]);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(fs.existsSync(path.join(homeDir,'.agents','skills','sample-skill','SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(homeDir,'.pi','agent','skills','sample-skill'))).toBe(false);
  });
  it('deactivates --harness opencode from its own folder only',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('opencode',homeDir),{recursive:true});
    const install=run(['sync','sample-skill','--target','agents,opencode','--yes','--json']);
    expect(install.status,install.stdout+install.stderr).toBe(0);
    expect(fs.existsSync(path.join(homeDir,'.agents','skills','sample-skill','SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(homeDir,'.config','opencode','skills','sample-skill','SKILL.md'))).toBe(true);
    const preview=run(['deactivate','sample-skill','--harness','opencode']);
    expect(preview.status,preview.stdout).toBe(0);
    expect(preview.body.plan.map(action=>action.type)).toEqual(['unsync']);
    expect(preview.body.warnings[0].type).toBe('temporary-unsync');
    const applied=run(['deactivate','sample-skill','--harness','opencode','--yes','--expect',preview.body.data.plan_ref]);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(fs.existsSync(path.join(homeDir,'.config','opencode','skills','sample-skill'))).toBe(false);
    expect(fs.existsSync(path.join(homeDir,'.agents','skills','sample-skill','SKILL.md'))).toBe(true);
    expect(applied.body.data.lifecycleChanged).toBe(false);
    expect(fs.readFileSync(path.join(root,'skills','active','meta','sample-skill','skill.yaml'),'utf8')).toContain('lifecycle: active');
  });
  it('removes a selected batch from two targets and keeps the lifecycle',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    for(const id of ['pi','opencode'])fs.mkdirSync(ownTargetConfigDir(id,homeDir),{recursive:true});
    const installPreview=run(['sync-all','--skills','sample-skill,sample-helper','--target','pi,opencode']);
    const install=run(['sync-all','--skills','sample-skill,sample-helper','--target','pi,opencode','--yes','--expect',installPreview.body.data.plan_ref]);
    expect(install.status,install.stdout+install.stderr).toBe(0);
    for(const name of ['sample-skill','sample-helper']){
      expect(fs.existsSync(path.join(homeDir,'.pi','agent','skills',name,'SKILL.md'))).toBe(true);
      expect(fs.existsSync(path.join(homeDir,'.config','opencode','skills',name,'SKILL.md'))).toBe(true);
    }
    const preview=run(['deactivate-selected','--skills','sample-skill,sample-helper','--harness','pi,opencode']);
    expect(preview.status,preview.stdout).toBe(0);
    expect(preview.body.plan.map(p=>p.name).sort()).toEqual(['sample-helper','sample-skill']);
    for(const p of preview.body.plan)for(const step of p.steps){
      expect(step.type).toBe('unsync');
      expect(step.target.endsWith(' -> pi')||step.target.endsWith(' -> opencode')).toBe(true);
    }
    const applied=run(['deactivate-selected','--skills','sample-skill,sample-helper','--harness','pi,opencode','--yes','--expect',preview.body.data.plan_ref]);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    const receipt=applied.body.data;
    expect(receipt.skill_results.every(r=>r.result==='completed')).toBe(true);
    for(const name of ['sample-skill','sample-helper']){
      expect(fs.existsSync(path.join(homeDir,'.pi','agent','skills',name))).toBe(false);
      expect(fs.existsSync(path.join(homeDir,'.config','opencode','skills',name))).toBe(false);
      const manifest=fs.readFileSync(path.join(root,'skills','active','meta',name,'skill.yaml'),'utf8');
      expect(manifest).toContain('lifecycle: active');
    }
    const status=run(['deactivate-selected','--status',receipt.run_id]);
    expect(status.body.data.completed).toBe(2);
  });
});

describe('double visibility and divergent copies',()=>{
  it('warns when a plan leaves a Skill in agents and an own folder',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('pi',homeDir),{recursive:true});
    const preview=run(['sync','sample-skill','--target','agents,pi']);
    expect(preview.status,preview.stdout).toBe(0);
    const warning=preview.body.warnings.find(w=>w.type==='double-visibility');
    expect(warning,{warnings:preview.body.warnings}).toBeTruthy();
    expect(warning.message).toBe('Pi will see two copies of sample-skill (General agents and its own folder).');
    expect(run(['sync','sample-skill','--target','agents,pi','--yes','--expect',preview.body.data.plan_ref]).status).toBe(0);
    expect(fs.existsSync(path.join(homeDir,'.agents','skills','sample-skill','SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(homeDir,'.pi','agent','skills','sample-skill','SKILL.md'))).toBe(true);
    // A second sync into pi alone still warns: the copy in agents stays.
    const again=run(['sync','sample-skill','--target','pi']);
    expect(again.body.warnings.some(w=>w.type==='double-visibility')).toBe(true);
  });
  it('copies the same runtime files to native and installer targets',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('pi',homeDir),{recursive:true});
    const source=path.join(root,'skills','active','meta','sample-skill');
    const excluded=['skill.yaml','assets/metadata.json','.gitkeep','.git/log','__pycache__/file',
      '__pypackages__/file','node_modules/dependency.txt','assets/tool.pyc'];
    for(const relative of [...excluded.slice(1),'assets/runtime.txt']){
      const file=path.join(source,relative);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,relative);
    }
    const result=run(['sync','sample-skill','--target','pi,agents','--yes']);
    expect(result.status,result.stdout+result.stderr).toBe(0);
    for(const dir of [ownTargetDir('pi',homeDir),path.join(homeDir,'.agents','skills')]){
      const copy=path.join(dir,'sample-skill');
      expect(fs.readFileSync(path.join(copy,'assets','runtime.txt'),'utf8')).toBe('assets/runtime.txt');
      for(const relative of excluded)expect(fs.existsSync(path.join(copy,relative)),relative).toBe(false);
    }
  });
  it('keeps the workspace version with --replace-divergent after a reviewed plan',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('pi',homeDir),{recursive:true});
    expect(run(['sync','sample-skill','--target','pi','--yes','--json']).status).toBe(0);
    const installed=path.join(homeDir,'.pi','agent','skills','sample-skill');
    fs.writeFileSync(path.join(installed,'SKILL.md'),'---\nname: sample-skill\ndescription: Divergent local edit.\n---\nLocal body.\n');
    const plain=run(['sync','sample-skill','--target','pi']);
    expect(plain.body.plan[0].type).toBe('skip');
    expect(plain.body.plan[0].reason).toContain('To compare the copies run pitbox diff sample-skill --target pi; to keep the workspace version add --replace-divergent.');
    // The flag needs the plan-bound flow.
    const unbound=run(['sync','sample-skill','--target','pi','--replace-divergent','--yes']);
    expect(unbound.status).not.toBe(0);
    expect(unbound.body.errors[0].message).toContain('--replace-divergent requires --expect on apply');
    const preview=run(['sync','sample-skill','--target','pi','--replace-divergent','--require-plan']);
    expect(preview.status,preview.stdout).toBe(0);
    const row=preview.body.plan[0];
    expect(row.type).toBe('replace-divergent');
    expect(row.diff.counts).toEqual({added:0,removed:0,changed:1});
    expect(row.diff.changed).toEqual(['SKILL.md']);
    expect(row.backup_dir).toBe('registry/_backups/sample-skill/pi-<yyyymmddHHMMss>-<6 hex>');
    const missing=run(['sync','sample-skill','--target','pi','--replace-divergent','--require-plan','--yes']);
    expect(missing.status).not.toBe(0);
    expect(missing.body.errors[0].message).toContain('--replace-divergent requires --expect on apply');
    expect(fs.existsSync(path.join(root,'registry','_backups'))).toBe(false);
    const applied=run(['sync','sample-skill','--target','pi','--replace-divergent','--require-plan','--expect',preview.body.data.plan_ref,'--yes']);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    const workspaceMd=fs.readFileSync(path.join(root,'skills','active','meta','sample-skill','SKILL.md'),'utf8');
    expect(fs.readFileSync(path.join(installed,'SKILL.md'),'utf8')).toBe(workspaceMd);
    const backups=fs.readdirSync(path.join(root,'registry','_backups','sample-skill'));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^pi-/);
    const backupMd=fs.readFileSync(path.join(root,'registry','_backups','sample-skill',backups[0],'SKILL.md'),'utf8');
    expect(backupMd).toContain('Divergent local edit.');
    expect(run(['sync','sample-skill','--target','pi']).body.plan[0].type).toBe('already-installed');
  });
  it('reports every target per Skill in the audit',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('cursor',homeDir),{recursive:true});
    expect(run(['sync','sample-skill','--target','claude-code,cursor','--yes','--json']).status).toBe(0);
    const row=run(['harness','audit']).body.data.skills.find(s=>s.name==='sample-skill');
    expect(row.targets['claude-code']).toMatchObject({kind:'copy',visible_to:['claude-code'],drift:null});
    expect(row.targets.cursor).toMatchObject({kind:'copy',visible_to:['cursor'],drift:null});
    expect(row.targets.pi.kind).toBe('missing');
    expect(row.present).toEqual(['claude-code']);
    fs.appendFileSync(path.join(homeDir,'.cursor','skills','sample-skill','SKILL.md'),'\nLocal edit.\n');
    const drifted=run(['harness','audit']).body.data.skills.find(s=>s.name==='sample-skill');
    expect(drifted.targets.cursor.drift.kind).toBe('content');
    expect(drifted.targets['claude-code'].drift).toBeNull();
    const entries=scanTargetInstallations(homeDir);
    expect(entries.get('sample-skill').perHarness.cursor.kind).toBe('copy');
  });
});

describe('target safety and reviewed state',()=>{
  it('binds replacement to every installed file and lists additions and removals',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('pi',homeDir),{recursive:true});
    expect(run(['sync','sample-skill','--target','pi','--yes']).status).toBe(0);
    const installed=path.join(ownTargetDir('pi',homeDir),'sample-skill');
    fs.writeFileSync(path.join(installed,'local.txt'),'keep me');
    fs.writeFileSync(path.join(root,'skills/active/meta/sample-skill/workspace.txt'),'new file');
    const args=['sync','sample-skill','--target','pi','--replace-divergent','--require-plan'];
    const preview=run(args);
    expect(preview.body.plan[0].diff).toMatchObject({added:['workspace.txt'],removed:['local.txt'],counts:{added:1,removed:1,changed:0}});
    fs.writeFileSync(path.join(installed,'local.txt'),'changed after preview');
    expect(run([...args,'--yes','--expect',preview.body.data.plan_ref]).status).toBe(1);
    expect(fs.readFileSync(path.join(installed,'local.txt'),'utf8')).toBe('changed after preview');
    expect(fs.existsSync(path.join(root,'registry/_backups'))).toBe(false);
  });
  it('refuses divergent removal and binds a selected removal to installed bytes',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('pi',homeDir),{recursive:true});
    expect(run(['sync','sample-skill','--target','pi','--yes']).status).toBe(0);
    const args=['deactivate-selected','--skills','sample-skill','--harness','pi'];
    const preview=run(args);
    const installed=path.join(ownTargetDir('pi',homeDir),'sample-skill/SKILL.md');
    fs.appendFileSync(installed,'\nLocal edit.\n');
    expect(run([...args,'--yes','--expect',preview.body.data.plan_ref]).status).toBe(1);
    expect(run(['deactivate','sample-skill','--harness','pi']).status).toBe(1);
    expect(fs.readFileSync(installed,'utf8')).toContain('Local edit.');
  });
  it('rejects links inside a divergent copy and a backup folder outside the workspace',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('pi',homeDir),{recursive:true});
    expect(run(['sync','sample-skill','--target','pi','--yes']).status).toBe(0);
    const installed=path.join(ownTargetDir('pi',homeDir),'sample-skill');
    fs.appendFileSync(path.join(installed,'SKILL.md'),'\nEdited.\n');
    fs.symlinkSync(homeDir,path.join(installed,'linked'),process.platform==='win32'?'junction':'dir');
    const args=['sync','sample-skill','--target','pi','--replace-divergent','--require-plan'];
    expect(run(args).status).toBe(1);
    fs.rmSync(path.join(installed,'linked'),{recursive:true});
    const preview=run(args);
    fs.symlinkSync(homeDir,path.join(root,'registry/_backups'),process.platform==='win32'?'junction':'dir');
    expect(run([...args,'--yes','--expect',preview.body.data.plan_ref]).status).toBe(1);
    expect(fs.readFileSync(path.join(installed,'SKILL.md'),'utf8')).toContain('Edited.');
  });
  it('warns about double visibility in selected batch plans',()=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    fs.mkdirSync(ownTargetConfigDir('pi',homeDir),{recursive:true});
    const preview=run(['sync-all','--skills','sample-skill','--target','agents,pi']);
    expect(preview.body.plan).toHaveLength(2);
    expect(preview.body.warnings.some(w=>w.type==='double-visibility')).toBe(true);
  });
});


describe('all folder targets',()=>{
  it.each(['claude-code','agents','pi','opencode','cursor'])('installs and removes only %s with plan approval',target=>{
    const root=workspace(),homeDir=home(),run=cli2run(root,homeDir,runner(root));
    if(['pi','opencode','cursor'].includes(target))fs.mkdirSync(ownTargetConfigDir(target,homeDir),{recursive:true});
    const preview=run(['sync','sample-skill','--target',target]);
    expect(preview.status,preview.stdout).toBe(0);
    expect(run(['sync','sample-skill','--target',target,'--yes','--expect',preview.body.data.plan_ref]).status).toBe(0);
    const removal=run(['deactivate','sample-skill','--harness',target]);
    expect(removal.status,removal.stdout).toBe(0);
    expect(run(['deactivate','sample-skill','--harness',target,'--yes','--expect',removal.body.data.plan_ref]).status).toBe(0);
    const row=run(['harness','audit']).body.data.skills.find(s=>s.name==='sample-skill');
    expect(Object.values(row.targets).every(t=>t.kind==='missing')).toBe(true);
    expect(row.registry.lifecycle).toBe('active');
  });
});
