import {afterEach,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import YAML from 'yaml';
import {syncTargetOptions} from '../scripts/commands/sync.mjs';
import {normalizedSkill} from '../scripts/lib/workspace.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {HARNESS_PATHS,harnessSyncZones,harnessAuditDirs,adoptionScanDirs} from '../scripts/lib/harness-paths.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const ids=['codex','claude-code','opencode','pi','github-copilot','cursor'];
const sharedIds=ids.filter(id=>id!=='claude-code');
const groupLabel='~/.agents/skills (General agents)';
const workspaces=[];
afterEach(()=>{vi.unstubAllEnvs();for(const dir of workspaces.splice(0))fs.rmSync(dir,{recursive:true,force:true});});

function fixture(){
  const dir=createWorkspaceFixture();workspaces.push(dir);
  fs.writeFileSync(path.join(dir,'registry','harnesses.yaml'),'harnesses:\n'+ids.map(id=>`  ${id}: {enabled: true}\n`).join(''));
  for(const name of ['sample-skill','sample-helper']){
    const file=path.join(dir,'skills','active','meta',name,'skill.yaml');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('targets: [codex, opencode]',`targets: [${ids.join(', ')}]`));
  }
  // Match the child env below, not the test runner's XDG_CONFIG_HOME.
  for(const folder of ['.pi','.config/opencode','.cursor','.copilot'])fs.mkdirSync(path.join(dir,folder),{recursive:true});
  const bin=path.join(dir,'fake-bin');fs.mkdirSync(bin);
  const runner=path.join(bin,process.platform==='win32'?'npx-cli.js':'npx');
  // A bounded fake installer verifies argv/env and models physical destinations independently of production code.
  fs.writeFileSync(runner,`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');
const a=process.argv.slice(process.argv[2]==='--prefix'?4:2),home=process.env.USERPROFILE||process.env.HOME;
if(a.includes('--help'))process.exit(0);
if(process.env.DISABLE_TELEMETRY!=='1'||process.env.DO_NOT_TRACK!=='1')process.exit(9);
fs.appendFileSync(path.join(home,'calls.jsonl'),JSON.stringify({spec:a[0],action:a[1],args:a,cwd:process.cwd()})+'\\n');
const end=a.findIndex((x,i)=>i>a.indexOf('-a')&&x.startsWith('-'));
const targets=a.slice(a.indexOf('-a')+1,end<0?a.length:end);
const names=a.includes('--skill')?[a[a.indexOf('--skill')+1]]:a.slice(a.indexOf('-s')+1,a.indexOf('-a'));
for(const target of targets)for(const name of names){
  const folder={'claude-code':'.claude/skills',codex:'.agents/skills',pi:'.agents/skills',opencode:'.agents/skills',cursor:'.agents/skills','github-copilot':'.agents/skills'}[target];
  if(!folder)process.exit(8);
  const dest=path.join(home,folder,name);
  if(a[1]==='remove')fs.rmSync(dest,{recursive:true,force:true});
  else {if(!a.includes('--copy'))process.exit(7);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.cpSync(a.includes('--skill')?a[2]:path.join(a[2],name),dest,{recursive:true});}
}
`);
  if(process.platform!=='win32')fs.chmodSync(runner,0o755);
  fs.writeFileSync(path.join(bin,process.platform==='win32'?'npm-cli.js':'npm'),'#!/usr/bin/env node\nconsole.log(JSON.stringify("1.7.4"));\n');
  if(process.platform!=='win32')fs.chmodSync(path.join(bin,'npm'),0o755);
  const temp=path.join(dir,'tmp');fs.mkdirSync(temp);
  const env={...process.env,PITBOX_ROOT:dir,USERPROFILE:dir,HOME:dir,TEMP:temp,TMP:temp,TMPDIR:temp,CLAUDE_CONFIG_DIR:'',XDG_CONFIG_HOME:'',PITBOX_DEBUG:'1',SKILLS_CLI_SPEC:'',npm_config_offline:'true',...(process.platform==='win32'?{PITBOX_NPM_CLI_DIR:bin}:{PATH:`${bin}${path.delimiter}${process.env.PATH}`})};
  const run=(args,extra={},json=true)=>{
    const started=Date.now();
    const r=spawnSync(process.execPath,[cli,...args,...(json?['--json']:[])],{env:{...env,...extra},encoding:'utf8',timeout:20000});
    return {...r,elapsedMs:Date.now()-started,body:json?JSON.parse(r.stdout):null};
  };
  return {dir,run,env};
}

function assertAdoptionTextPreview(result){
  const diagnostic='Adoption text preview '+JSON.stringify({
    status:result.status,error:result.error?{code:result.error.code??null,message:result.error.message}:null,
    signal:result.signal,stderr:result.stderr,stdout:result.stdout,elapsedMs:result.elapsedMs
  });
  expect(result.error,diagnostic).toBeUndefined();
  expect(result.signal,diagnostic).toBeNull();
  expect(result.status,diagnostic).toBe(0);
  expect(result.stdout.trim(),diagnostic).toMatch(/Next: pitbox adopt --path .* --yes --expect [a-f0-9]{64}/);
}

describe('verified six-harness coverage',()=>{
  it('prepares OpenCode in the child home without writing caller XDG configuration',()=>{
    const caller=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-caller-config-'));workspaces.push(caller);
    fs.writeFileSync(path.join(caller,'keep.txt'),'Caller configuration');
    vi.stubEnv('XDG_CONFIG_HOME',path.join(caller,'xdg'));
    const {run}=fixture();
    const preview=run(['sync','sample-skill','--target','opencode']);
    expect(preview.status,preview.stdout).toBe(0);
    expect(preview.body.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    expect(fs.readdirSync(caller)).toEqual(['keep.txt']);
    expect(fs.readFileSync(path.join(caller,'keep.txt'),'utf8')).toBe('Caller configuration');
  });
  it('offers storage groups with readable labels in the interactive picker',()=>{
    // A home without harness config folders offers only the two always-present targets.
    const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'pitbox-picker-'));workspaces.push(home);
    vi.stubEnv('HOME',home);vi.stubEnv('USERPROFILE',home);vi.stubEnv('CLAUDE_CONFIG_DIR','');vi.stubEnv('XDG_CONFIG_HOME','');
    expect(syncTargetOptions(ids)).toEqual([{value:'claude-code',label:'Claude Code (~/.claude/skills)'},{value:'agents',label:groupLabel}]);
    expect(syncTargetOptions(['codex','pi'])).toEqual([{value:'agents',label:groupLabel}]);
  });
  it('matches the installed, pinned agent table as text without executing it',()=>{
    const pkg=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8'));
    const installer=JSON.parse(fs.readFileSync(new URL('../node_modules/skills/package.json',import.meta.url),'utf8'));
    expect(pkg.devDependencies.skills).toBe(installer.version);
    const source=fs.readFileSync(new URL('../node_modules/skills/dist/cli.mjs',import.meta.url),'utf8');
    const home=path.resolve('fixture-home');
    vi.stubEnv('CLAUDE_CONFIG_DIR','');vi.stubEnv('XDG_CONFIG_HOME','');
    for(const id of ids){
      const escaped=id.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const block=new RegExp(`(?:"${escaped}"|${escaped}): \\{\\s*name: "${escaped}",([\\s\\S]*?)detectInstalled:`).exec(source)?.[1];
      expect(block,id).toBeTruthy();
      const project=/skillsDir: "([^"]+)"/.exec(block)?.[1];
      const global=/globalSkillsDir: join\((home|claudeHome|configHome), ([^)]+)\)/.exec(block);
      expect(global,id).toBeTruthy();
      const base=global[1]==='claudeHome'?path.join(home,'.claude'):global[1]==='configHome'?path.join(home,'.config'):home;
      const parts=global[2].split(',').map(part=>JSON.parse(part.trim()));
      expect(HARNESS_PATHS[id].installer_global||HARNESS_PATHS[id].global,id).toBe(path.relative(home,path.join(base,...parts)).replaceAll(path.sep,'/'));
      const effective=project==='.agents/skills'?path.join(home,'.agents','skills'):path.join(base,...parts);
      expect(harnessSyncZones(home)[id],id).toBe(effective);
      expect(HARNESS_PATHS[id].project,id).toBe(project);
      expect(HARNESS_PATHS[id].docs_url).toMatch(/^https:\/\//);
    }
    expect(harnessAuditDirs(home).map(([id])=>id)).toEqual(ids);
    expect(adoptionScanDirs(home).map(([id])=>id)).toEqual(expect.arrayContaining(ids));
    expect(source).toContain('process.env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude")');
    expect(source).toContain('if (isUniversalAgent(agentType)) return getCanonicalSkillsDir(global, cwd)');
    expect(source).toContain('return agents[type].skillsDir === ".agents/skills"');
    expect(source).toContain('const configHome = xdgConfig ?? join(home, ".config")');
    const xdg=fs.readFileSync(new URL('../node_modules/skills/dist/_chunks/libs/xdg-basedir.mjs',import.meta.url),'utf8');
    expect(xdg).toContain('env.XDG_CONFIG_HOME || (homeDirectory ? path.join(homeDirectory, ".config")');
  });

  it('honours installer config homes including empty values',()=>{
    const home=path.resolve('fixture-home');
    vi.stubEnv('CLAUDE_CONFIG_DIR','  custom-claude  ');vi.stubEnv('XDG_CONFIG_HOME','custom-xdg');
    expect(harnessSyncZones(home)['claude-code']).toBe(path.resolve('custom-claude','skills'));
    expect(harnessSyncZones(home).opencode).toBe(path.join(home,'.agents','skills'));
    vi.stubEnv('CLAUDE_CONFIG_DIR','  ');vi.stubEnv('XDG_CONFIG_HOME','');
    expect(harnessSyncZones(home)['claude-code']).toBe(path.join(home,'.claude','skills'));
    expect(harnessSyncZones(home).opencode).toBe(path.join(home,'.agents','skills'));
  });

  it.each(ids)('syncs, audits, detects drift, adopts and deactivates %s',id=>{
    const caller=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-caller-config-'));workspaces.push(caller);
    vi.stubEnv('XDG_CONFIG_HOME',path.join(caller,'xdg'));
    vi.stubEnv('CLAUDE_CONFIG_DIR',path.join(caller,'claude'));
    const {dir,run}=fixture();
    const preview=run(['sync','sample-skill','--target',id]);
    expect(preview.status,preview.stdout).toBe(0);
    const applied=run(['sync','sample-skill','--target',id,'--yes','--expect',preview.body.data.plan_ref]);
    expect(applied.status,applied.stdout).toBe(0);
    const audit=run(['harness','audit']).body.data.skills.find(s=>s.name==='sample-skill');
    expect(audit.targets[id==='codex'?'agents':id].kind).toBe('copy');
    if(id==='codex')expect(audit.present).toEqual(sharedIds);
    const folders={codex:'.agents/skills','claude-code':'.claude/skills',opencode:'.config/opencode/skills',pi:'.pi/agent/skills',cursor:'.cursor/skills','github-copilot':'.copilot/skills'};
    const base=path.join(dir,folders[id]);
    fs.appendFileSync(path.join(base,'sample-skill','SKILL.md'),'\nChanged locally.\n');
    expect(run(['harness','audit']).body.data.skills.find(s=>s.name==='sample-skill').targets[id==='codex'?'agents':id].drift.kind).toBe('content');
    fs.cpSync(path.join(dir,'skills','active','meta','sample-skill','SKILL.md'),path.join(base,'sample-skill','SKILL.md'));
    const source=fs.mkdtempSync(path.join(path.dirname(dir),'pitbox-adoption-input-'));workspaces.push(source);
    fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: external-note\ndescription: Synthetic external note.\n---\n');
    const external=path.join(base,'external-note');fs.symlinkSync(source,external,'junction');
    const adopt=run(['adopt']);expect(adopt.status,adopt.stdout).toBe(0);
    const candidate=adopt.body.data.candidates.filter(c=>c.name==='external-note');
    expect(candidate).toHaveLength(1);
    if(id==='codex')expect(candidate[0].harnesses).toBe([...sharedIds].sort().join(','));
    const adoption=run(['adopt','external-note']);expect(adoption.status,adoption.stdout).toBe(0);
    const adopted=run(['adopt','external-note','--yes','--expect',adoption.body.data.plan_ref]);
    expect(adopted.status,adopted.stdout).toBe(0);
    const adoptedManifest=YAML.parse(fs.readFileSync(path.join(dir,adoption.body.plan[0].target,'skill.yaml'),'utf8'));
    expect(adoptedManifest.targets).toEqual(expect.arrayContaining(ids));
    expect(fs.existsSync(path.join(source,'SKILL.md'))).toBe(true);
    if(id==='codex'){
      const blocked=run(['deactivate','sample-skill','--harness',id,'--yes']);
      expect(blocked.status).not.toBe(0);expect(JSON.stringify(blocked.body)).toContain('shares');
      expect(fs.existsSync(path.join(base,'sample-skill','SKILL.md'))).toBe(true);
    }
    const removal=run(['deactivate','sample-skill']);
    expect(removal.body.plan.find(p=>p.target.endsWith(' -> '+(id==='codex'?'agents':id))).shared_with).toEqual(id==='codex'?sharedIds:[id]);
    const removed=run(['deactivate','sample-skill','--yes','--expect',removal.body.data.plan_ref]);
    expect(removed.status,removed.stdout).toBe(0);
    expect(fs.existsSync(path.join(base,'sample-skill'))).toBe(false);
    expect(fs.existsSync(external)).toBe(true);
    expect(fs.readdirSync(caller)).toEqual([]);
  });

  it('surfaces Pi own-folder state without legacy move hints',()=>{
    const {dir,run}=fixture(),old=path.join(dir,'.pi','agent','skills','old-note');
    fs.mkdirSync(old,{recursive:true});fs.writeFileSync(path.join(old,'SKILL.md'),'---\nname: old-note\ndescription: Legacy note.\n---\n');
    const audit=run(['harness','audit']);
    expect(audit.body.data.skills.find(s=>s.name==='old-note').targets.pi.kind).toBe('copy');
    expect(audit.body.data.skills.find(s=>s.name==='old-note').legacy_present).not.toContain('pi-legacy');
    expect(audit.body.data.legacy_hints.find(h=>h.id==='pi-legacy')).toBeUndefined();
    expect(audit.body.data.skills.find(s=>s.name==='old-note').targets.pi.visible_to).toContain('pi');
    expect(fs.existsSync(old)).toBe(true);
  });

  it('forwards telemetry opt-outs through sync-all',()=>{
    const {dir,run}=fixture();const result=run(['sync-all','--yes']);
    expect(result.status,result.stdout).toBe(0);
    const calls=fs.readFileSync(path.join(dir,'calls.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    expect(calls).toHaveLength(2);
    expect(calls.every(c=>c.spec==='skills@1.7.4')).toBe(true);
  });

  it('lists the same six harnesses and honest global scope in help and docs',()=>{
    const {run}=fixture(),help=run(['--help']);
    expect(help.body.data.harnesses).toEqual(['Claude Code','GitHub Copilot','Codex','Cursor','OpenCode','Pi']);
    expect(help.body.data.scope).toBe('global skill sync; project scope follows in v0.2');
    for(const file of ['README.md','docs/site/reference/harnesses.md',...(fs.existsSync(new URL('../docs/product/public/CONTEXT.md',import.meta.url))?['docs/product/public/CONTEXT.md']:['CONTEXT.md']),'examples/skills/pitbox/SKILL.md','plugins/claude-code/skills/pitbox/SKILL.md','.github/ISSUE_TEMPLATE/bug_report.yml','docs/site/how-to/connect-agents.md']){
      const doc=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
      for(const name of help.body.data.harnesses)expect(doc).toContain(name);
      expect(doc).toContain(help.body.data.scope);
    }
    expect(JSON.stringify(run(['connect','cursor']).body)).toContain('claude-code');
  });

  it('documents final-round configuration and installer limits accurately',()=>{
    const read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
    expect(read('CONTRIBUTING.md')).toContain('Node.js 22.20+');
    expect(read('docs/site/how-to/troubleshoot.md').split('\n').find(line=>line.includes('PITBOX_NPM_CLI_DIR'))).toContain('PITBOX_DEBUG=1');
    const settings=read('docs/site/reference/settings.md');
    expect(settings.indexOf('| `skills_base_dir`')).toBeLessThan(settings.indexOf('v0.1 always uses'));
    const harnesses=read('docs/site/reference/harnesses.md');
    for(const text of ['~/.agents/.skill-lock.json','npm-cli-override-active','npm-cli-override-ignored','original working directory'])expect(harnesses).toContain(text);
  });

  it('runs the unit suite and package gate on every Node 22/24 OS lane',()=>{
    const workflow=YAML.parse(fs.readFileSync(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8'));
    expect(workflow.jobs.test.strategy.matrix).toEqual({os:['ubuntu-latest','windows-latest','macos-latest'],node:[22,24]});
    for(const run of ['npm test','npm run test:gate'])expect(workflow.jobs.test.steps.find(step=>step.run===run)?.if).toBeUndefined();
    const prepare=workflow.jobs.test.steps.findIndex(step=>step.name==='Prepare UI test prerequisites');
    expect(prepare).toBeGreaterThan(-1);expect(prepare).toBeLessThan(workflow.jobs.test.steps.findIndex(step=>step.run==='npm test'));
    expect(workflow.jobs.test.steps[prepare].if).not.toContain('matrix.node');
    expect(JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).engines.node).toBe('>=22.20');
  });

  it('makes the example skill compatible with all six targets in a new workspace',()=>{
    const {dir,run}=fixture(),target=path.join(dir,'new-workspace');
    const result=run(['init',target,'--yes']);expect(result.status,result.stdout).toBe(0);
    const manifest=YAML.parse(fs.readFileSync(path.join(target,'skills','active','meta','pitbox','skill.yaml'),'utf8'));
    expect(manifest.targets).toEqual(expect.arrayContaining(ids));
  });

  it('uses copies and presents the universal group as one target',()=>{
    const {dir,run}=fixture();
    const preview=run(['sync','sample-skill','--target','agents']);
    expect(preview.body.plan).toHaveLength(1);
    expect(preview.body.plan[0]).toMatchObject({type:'install',target:'sample-skill -> agents',label:groupLabel,shared_with:sharedIds});
    expect(preview.body.plan[0]).not.toHaveProperty('installer_storage');
    expect(preview.body.data.visibility).toEqual({loads:expect.arrayContaining(sharedIds),also_visible_to:[]});
    expect(run(['sync','sample-skill','--target','agents','--yes']).status).toBe(0);
    expect(fs.existsSync(path.join(dir,'.agents','skills','sample-skill','SKILL.md'))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(dir,'calls.jsonl'),'utf8').trim()).args).toContain('--copy');
    const removal=run(['deactivate','sample-skill','--harness','agents']);
    expect(removal.body.plan).toHaveLength(1);
    expect(removal.body.plan[0].label).toBe(groupLabel);
    const removed=run(['deactivate','sample-skill','--harness','agents','--yes','--expect',removal.body.data.plan_ref]);
    expect(removed.status,removed.stdout).toBe(0);
    expect(fs.existsSync(path.join(dir,'.agents','skills','sample-skill'))).toBe(false);
    expect(fs.readFileSync(path.join(dir,'skills','active','meta','sample-skill','skill.yaml'),'utf8')).toContain('lifecycle: active');
  });

  it('reports readers once per plan and audit without treating reads as shared storage',()=>{
    const {run}=fixture();
    const preview=run(['sync','sample-skill','--target','claude-code']);
    expect(preview.body.data.visibility).toEqual({loads:['claude-code'],also_visible_to:['opencode','cursor']});
    expect(run(['sync','sample-skill','--target','claude-code','--yes']).status).toBe(0);
    const audit=run(['harness','audit']).body.data.skills.find(s=>s.name==='sample-skill');
    expect(audit.also_visible_to).toEqual(['opencode','cursor']);
    const removal=run(['deactivate','sample-skill','--harness','agents']);
    expect(removal.status).toBe(0);
    expect(removal.body.data.visibility.still_visible_to).toContain('cursor');
    const text=run(['sync','sample-helper','--target','codex'],{},false).stdout;
    expect(text.match(/Will load in:/g)).toHaveLength(1);
    expect(text).not.toContain('codex shares with codex');
  });

  it('protects shared storage reached through a junction or symlink alias',()=>{
    const {dir,run}=fixture(),shared=path.join(dir,'.agents'),alias=path.join(dir,'aliased-claude');
    fs.mkdirSync(path.join(shared,'skills','sample-skill'),{recursive:true});
    fs.cpSync(path.join(dir,'skills','active','meta','sample-skill'),path.join(shared,'skills','sample-skill'),{recursive:true});
    fs.symlinkSync(shared,alias,process.platform==='win32'?'junction':'dir');
    const blocked=run(['deactivate','sample-skill','--harness','claude-code','--yes'],{CLAUDE_CONFIG_DIR:process.platform==='win32'?alias.replaceAll('\\','/').toUpperCase():alias});
    expect(blocked.status).not.toBe(0);
    expect(blocked.body.errors[0].code).toBe('shared-destination');
    expect(blocked.body.errors[0].message).toContain('pitbox deactivate sample-skill');
    expect(fs.existsSync(path.join(shared,'skills','sample-skill','SKILL.md'))).toBe(true);
  });

  it('reports a staged Skill with no installation as registry-only, not partial',()=>{
    const {dir,run}=fixture(),from=path.join(dir,'skills','active','meta','sample-helper'),to=path.join(dir,'skills','in-progress','meta','sample-helper');
    fs.mkdirSync(path.dirname(to),{recursive:true});fs.renameSync(from,to);
    fs.writeFileSync(path.join(to,'skill.yaml'),fs.readFileSync(path.join(to,'skill.yaml'),'utf8').replace('lifecycle: active','lifecycle: in-progress'));
    const row=run(['harness','audit']).body.data.skills.find(s=>s.name==='sample-helper');
    expect(row.registry.lifecycle).toBe('in-progress');
    expect(row.status).toBe('registry-only');
  });
  it('classifies governed legacy-only copies correctly and prints paths and state legend',()=>{
    const {dir,run}=fixture(),old=path.join(dir,'.codex','skills','sample-skill');
    fs.mkdirSync(old,{recursive:true});fs.cpSync(path.join(dir,'skills','active','meta','sample-skill'),old,{recursive:true});
    const alignment=run(['harness','sync','--target','pi']);
    expect(alignment.body.data.summary.legacy).toBe(1);
    expect(alignment.body.data.summary.content_diverged).toBe(0);
    const audit=run(['harness','audit']);
    expect(audit.body.data.skills.find(s=>s.name==='sample-skill').status).toBe('legacy-only');
    expect(audit.body.data.counts['legacy-only']).toBe(1);
    const text=run(['harness','audit'],{},false).stdout;
    expect(text).toContain(`~/.codex/skills -> ~/.agents/skills`);
    expect(text).toContain('Nothing moves automatically.');
    expect(text.split('\n').find(line=>line.includes('~/.codex/skills -> ~/.agents/skills'))).toMatch(/^TIP: /);
    expect(text).toContain('\nTIP: Compare differing copies before choosing which version to keep.\n');
    expect(text.split('\n').find(line=>line.startsWith('sample-skill'))).toContain('Not installed yet');
    const blocked=run(['deactivate','sample-skill']);
    expect(blocked.body.errors[0].message).toContain(old.replace(/[\\/]sample-skill$/,''));
  });

  it('ignores removed link settings and warns once in doctor',()=>{
    const {dir,run}=fixture();
    fs.writeFileSync(path.join(dir,'registry','pitbox.settings.json'),JSON.stringify({preferences:{sync:{link_kind:'symlink'}}}));
    expect(run(['sync','sample-skill','--target','cursor']).body.data.requested_mode).toBe('copy');
    expect(run(['doctor']).body.warnings.filter(w=>w.type==='link-setting-ignored')).toHaveLength(1);
    expect(run(['settings','set','preferences.sync.link_kind','copy']).status).not.toBe(0);
  });

  it('keeps adopted bytes stable and prints a plain path-adoption preview',()=>{
    const {dir,run}=fixture(),source=fs.mkdtempSync(path.join(path.dirname(dir),'pitbox-adopt-bytes-'));workspaces.push(source);
    fs.mkdirSync(path.join(dir,'.agents','skills'),{recursive:true});
    fs.symlinkSync(source,path.join(dir,'.agents','skills','external-note'),process.platform==='win32'?'junction':'dir');
    const md='---\nname: external-note\ndescription: Synthetic note.\n---\nBody.\n';
    fs.writeFileSync(path.join(source,'SKILL.md'),md);
    const plain=run(['adopt','--path',source],{},false);
    expect(plain.status).toBe(0);expect(plain.stdout).toContain('PLAN');
    const preview=run(['adopt','external-note']);
    expect(preview.status,preview.stdout).toBe(0);
    expect(run(['adopt','external-note','--yes','--expect',preview.body.data.plan_ref]).status).toBe(0);
    expect(normalizedSkill(fs.readFileSync(path.join(dir,preview.body.plan[0].target,'SKILL.md'),'utf8'))).toBe(normalizedSkill(md));
    expect(run(['harness','audit']).body.data.skills.find(s=>s.name==='external-note').drift).toBe(null);
    const textHelp=run(['--help'],{COLUMNS:'160'},false).stdout.replace(/\s+/g,' ');
    expect(textHelp).toContain('Claude Code, GitHub Copilot, Codex, Cursor, OpenCode, Pi: global skill sync; project scope follows in v0.2');
  });

  it('fails doctor below Node 22.20 and accepts the minimum and Node 24',()=>{
    const {env}=fixture();
    for(const version of ['20.20.0','22.19.9','22.20.0','24.0.0']){
      const code=`Object.defineProperty(process.versions,'node',{value:${JSON.stringify(version)}});process.argv=['node',${JSON.stringify(cli)},'doctor','--json'];await import(${JSON.stringify(new URL('../scripts/skillctl.mjs',import.meta.url).href)});`;
      const result=spawnSync(process.execPath,['--input-type=module','-e',code],{env,encoding:'utf8',timeout:20000});
      const errors=JSON.parse(result.stdout).errors;
      if(['20.20.0','22.19.9'].includes(version)){expect(result.status).toBe(1);expect(errors).toContainEqual({code:'node-version',message:'Node 22.20+ required'});}
      else expect(errors).not.toContainEqual(expect.objectContaining({code:'node-version'}));
    }
  });

  it('lists conflicting adoption folders and covers only touched removal folders',()=>{
    const {dir,run}=fixture();
    for(const id of ['.claude','.cursor']){
      const source=fs.mkdtempSync(path.join(path.dirname(dir),'pitbox-conflicting-adopt-'));workspaces.push(source);
      fs.writeFileSync(path.join(source,'SKILL.md'),`---\nname: conflict-note\ndescription: Synthetic conflict from ${id}.\n---\n`);
      const parent=path.join(dir,id,'skills');fs.mkdirSync(parent,{recursive:true});
      fs.symlinkSync(source,path.join(parent,'conflict-note'),process.platform==='win32'?'junction':'dir');
    }
    const error=run(['adopt','conflict-note']).body.errors[0].message;
    for(const source of workspaces.filter(dir=>dir.includes('pitbox-conflicting-adopt-')))expect(error).toContain(source);
    const file=path.join(dir,'skills','active','meta','sample-skill','skill.yaml');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('targets: [codex, claude-code, opencode, pi, github-copilot, cursor]','targets: [codex]'));
    const untouched=path.join(dir,'.claude','skills','_disabled-sample-skill');fs.mkdirSync(untouched);
    fs.writeFileSync(path.join(untouched,'keep.txt'),'Untouched');
    fs.cpSync(path.dirname(file),path.join(dir,'.agents','skills','sample-skill'),{recursive:true});
    const preview=run(['deactivate','sample-skill']);
    expect(preview.status,preview.stdout).toBe(0);
    const removal=preview.body.plan.find(item=>item.type==='deinstall');
    expect(removal.leftover_path).toBe(path.join(dir,'.agents','skills','_disabled-sample-skill'));
    expect(removal.real_destination).toBeTruthy();
    expect(run(['deactivate','sample-skill','--yes','--expect',preview.body.data.plan_ref]).status).toBe(0);
    expect(fs.readFileSync(path.join(untouched,'keep.txt'),'utf8')).toBe('Untouched');
  });


  it('uses normalized bundles across sync, batch, library, alignment, audit and protected removal',()=>{
    const {dir,run}=fixture();
    const source=fs.mkdtempSync(path.join(path.dirname(dir),'pitbox-adopt-source-'));workspaces.push(source);
    const installed=path.join(dir,'.agents','skills','adopted-note');fs.mkdirSync(path.dirname(installed),{recursive:true});
    fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: adopted-note\ndescription: Adopted fixture.\n---\nBody.\n');
    fs.symlinkSync(source,installed,process.platform==='win32'?'junction':'dir');
    const adoption=run(['adopt','adopted-note']);
    expect(run(['adopt','adopted-note','--yes','--expect',adoption.body.data.plan_ref]).status).toBe(0);
    const activation=run(['activate','adopted-note']);
    expect(run(['activate','adopted-note','--yes','--expect',activation.body.data.plan_ref]).status).toBe(0);
    fs.rmSync(installed,{recursive:true});fs.cpSync(source,installed,{recursive:true});
    const check=()=>{
      expect(run(['sync','adopted-note','--target','agents']).body.plan[0].type).toBe('already-installed');
      expect(run(['sync-all','--skills','adopted-note','--target','agents']).body.plan[0].assessments[0].action).toBe('already-installed');
      expect(run(['harness','sync','--skill','adopted-note','--target','agents']).body.plan[0].type).toBe('none');
      expect(run(['harness','audit']).body.data.skills.find(s=>s.name==='adopted-note').drift).toBeNull();
    };
    check();
    fs.writeFileSync(path.join(installed,'SKILL.md'),'---\ndescription: Adopted fixture.\nname: adopted-note\n---\nBody.\n');
    check();
    const manifest=path.join(dir,adoption.body.plan[0].target.replace('in-progress','active'),'skill.yaml');
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('library: null','library: fixture-library'));
    expect(run(['library','install','fixture-library']).body.plan.find(p=>p.target.endsWith(' -> agents')).type).toBe('already-installed');
    const installedFile=path.join(installed,'SKILL.md'),approved=fs.readFileSync(installedFile,'utf8');
    fs.writeFileSync(installedFile,approved.replace('name: adopted-note','name: adopted-note\nmetadata:\n  version: 9.0.0'));
    expect(run(['sync','adopted-note','--target','agents']).body.plan[0].type).toBe('skip');
    expect(run(['sync-all','--skills','adopted-note','--target','agents']).body.plan[0].assessments[0].action).toBe('skip');
    expect(run(['harness','sync','--skill','adopted-note','--target','agents']).body.plan[0].type).toContain('ahead');
    expect(run(['library','install','fixture-library']).body.plan.find(p=>p.target.endsWith(' -> agents')).type).toContain('skip');
    expect(run(['deactivate','adopted-note','--harness','agents','--require-plan']).status).not.toBe(0);
    fs.writeFileSync(installedFile,approved);
    const preview=run(['deactivate','adopted-note','--harness','agents']);
    const removed=run(['deactivate','adopted-note','--harness','agents','--yes','--expect',preview.body.data.plan_ref]);
    expect(removed.status,removed.stdout).toBe(0);expect(removed.body.actions[0].result).toBe('removed');
  });

  it('gives actionable legacy refusal instructions',()=>{
    const {dir,run}=fixture(),legacy=path.join(dir,'.codex','skills','sample-skill');
    fs.cpSync(path.join(dir,'skills','active','meta','sample-skill'),legacy,{recursive:true});
    expect(run(['sync','sample-skill','--target','agents']).body.plan[0].reason).toContain(`Move or delete ${legacy} yourself after review (Pitbox never moves it), then run pitbox sync sample-skill --target agents`);
    expect(run(['deactivate','sample-skill']).body.errors[0].message).toContain(`Move or delete ${legacy} yourself after review (Pitbox never moves it), then run pitbox deactivate sample-skill`);
  });

  it('diagnoses active, ignored and missing npm executable overrides without crashing',()=>{
    const {dir,run}=fixture();
    for(const debug of ['0','1']){
      const env={PITBOX_DEBUG:debug,PITBOX_NPM_CLI_DIR:path.join(dir,'missing-npm'),npm_config_offline:'true'};
      const result=run(['doctor'],env);
      expect(result.body.command).toBe('doctor');
      expect(result.body.warnings.map(w=>w.type)).toContain(debug==='1'?'npm-cli-override-active':'npm-cli-override-ignored');
      if(debug==='1')expect(result.body.warnings.find(w=>w.type==='npm-cli-unavailable').message).toContain('Node/npm CLI not found');
      expect(run(['doctor'],env,false).stdout).toContain(debug==='1'?'npm-cli-override-active':'npm-cli-override-ignored');
    }
  });

  it.each(['ENOSPC','EACCES'])('diagnoses adoption text preview preparation failure %s without changing source',code=>{
    const {dir,run,env}=fixture();
    const source=fs.mkdtempSync(path.join(path.dirname(dir),'pitbox-preview-fault-'));workspaces.push(source);
    const md='---\nname: path-note\ndescription: Synthetic preview fault fixture.\n---\n';
    fs.writeFileSync(path.join(source,'SKILL.md'),md);
    const preload=path.join(dir,'preplan-fault.mjs');
    fs.writeFileSync(preload,`import fs from 'node:fs';
import path from 'node:path';
const original=fs.mkdtempSync;
fs.mkdtempSync=function(prefix,...args){
  if(path.basename(String(prefix))==='pitbox-scan-candidate-'){
    fs.writeFileSync(path.join(process.env.HOME,'fault-hit.json'),JSON.stringify({code:'${code}',prefix}));
    throw Object.assign(new Error('${code}: injected candidate preparation failure'),{code:'${code}'});
  }
  return original.call(this,prefix,...args);
};
`);
    const state=()=>['skills','registry'].flatMap(base=>[base,...fs.readdirSync(path.join(dir,base),{recursive:true}).sort().map(rel=>path.join(base,rel))])
      .map(rel=>{const file=path.join(dir,rel);return [rel,fs.statSync(file).isFile()?fs.readFileSync(file).toString('hex'):null];});
    const before=state();
    const failed=run(['adopt','--path',source],{NODE_OPTIONS:`--import=${pathToFileURL(preload).href}`},false);
    expect(failed.error).toBeUndefined();expect(failed.signal).toBeNull();expect(failed.status,failed.stderr).toBe(1);
    expect(failed.stdout).toBe('');expect(failed.stderr).toBe(`${code}: injected candidate preparation failure\n`);
    expect(JSON.parse(fs.readFileSync(path.join(dir,'fault-hit.json'),'utf8'))).toEqual({code,prefix:path.join(env.TEMP,'pitbox-scan-candidate-')});
    expect(state()).toEqual(before);
    expect(fs.readdirSync(source)).toEqual(['SKILL.md']);expect(fs.readFileSync(path.join(source,'SKILL.md'),'utf8')).toBe(md);
    // Node may retain its compile cache; adoption must remove all preparation directories.
    expect(fs.readdirSync(env.TEMP).filter(name=>name!=='node-compile-cache')).toEqual([]);
    let failure;
    try{assertAdoptionTextPreview(failed);}catch(error){failure=error;}
    expect(failure).toBeInstanceOf(Error);
    const details=['Adoption text preview','"status":1','"error":null','"signal":null','"stdout":""',
      `"stderr":"${code}: injected candidate preparation failure\\n"`];
    for(const detail of details)expect(failure.message).toContain(detail);
    expect(failure.message).toMatch(/"elapsedMs":\d+/);
    const healthy=run(['adopt','--path',source],{},false);
    assertAdoptionTextPreview(healthy);
    expect(healthy.error).toBeUndefined();expect(healthy.signal).toBeNull();expect(healthy.status,healthy.stderr).toBe(0);
    expect(state()).toEqual(before);expect(fs.readdirSync(env.TEMP).filter(name=>name!=='node-compile-cache')).toEqual([]);
    expect(fs.readFileSync(path.join(source,'SKILL.md'),'utf8')).toBe(md);
  });

  it.each([
    {status:1},
    {status:null},
    {signal:'SIGTERM'},
    {error:{code:'EACCES',message:'injected spawn refusal'}}
  ])('rejects an unsuccessful adoption process even with a Next line: %j',failure=>{
    const result={status:0,signal:null,stdout:`Next: pitbox adopt --path source --yes --expect ${'a'.repeat(64)}`,stderr:'',elapsedMs:7,...failure};
    let thrown;
    try{assertAdoptionTextPreview(result);}catch(error){thrown=error;}
    expect(thrown).toBeInstanceOf(Error);
    const error=result.error?{code:result.error.code,message:result.error.message}:null;
    for(const [key,value] of Object.entries({...result,error}))expect(thrown.message).toContain(`"${key}":${JSON.stringify(value)}`);
  });

  it('prints compact group counts and clear adoption and lifecycle plans',()=>{
    const {dir,run}=fixture();
    expect(run(['sync','sample-skill','--target','agents','--yes']).status).toBe(0);
    const audit=run(['harness','audit'],{},false).stdout;
    const counts=audit.split('\n').find(line=>line.startsWith('  agents='));
    expect(counts).toContain('agents=1');expect(counts).not.toContain('codex=');
    expect(audit.split('\n').find(line=>line.startsWith('sample-skill'))).toContain('In sync');
    expect(audit.split('\n')[0]).toContain('General agents');
    const other=path.join(dir,'skills','active','other','sample-helper');
    fs.mkdirSync(path.dirname(other),{recursive:true});fs.renameSync(path.join(dir,'skills','active','meta','sample-helper'),other);
    const batch=run(['sync-all'],{},false).stdout;
    expect(batch.split('\n').filter(line=>line.includes('General agents')&&line.trimStart().startsWith('~/.agents/skills'))).toHaveLength(1);
    const preview=run(['deactivate','sample-skill'],{},false).stdout;
    expect(preview).toContain('sample-skill -> agents');
    expect(preview).toContain('PLAN already-absent: sample-skill -> claude-code');
    expect(preview).not.toContain('PLAN deinstall: sample-skill -> claude-code');
    expect(preview).toContain('active -> in-progress');
    const source=fs.mkdtempSync(path.join(path.dirname(dir),'pitbox-path-adopt-'));workspaces.push(source);
    fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: path-note\ndescription: Path fixture.\n---\n');
    assertAdoptionTextPreview(run(['adopt','--path',source],{},false));
    const adoption=run(['adopt','--path',source]);expect(adoption.body.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    fs.appendFileSync(path.join(source,'SKILL.md'),'Changed after preview.');
    expect(run(['adopt','--path',source,'--yes','--expect',adoption.body.data.plan_ref]).status).not.toBe(0);
    const fresh=run(['adopt','--path',source]);
    expect(run(['adopt','--path',source,'--yes','--expect',fresh.body.data.plan_ref]).status).toBe(0);
    expect(run(['--help'],{},false).stdout).toContain('sync <skill> --target agents');
  });

  it('ignores installer overrides except in debug mode and explains that in doctor',()=>{
    const {dir,run}=fixture();
    const ignored=run(['doctor'],{PITBOX_DEBUG:'0',SKILLS_CLI_SPEC:'untrusted-installer@0'});
    expect(ignored.body.data.skills_cli).toBe('skills@1.7.4');
    expect(ignored.body.warnings.map(w=>w.type)).toContain('installer-override-ignored');
    const syncWarning=run(['sync','sample-skill','--target','agents'],{PITBOX_DEBUG:'0',SKILLS_CLI_SPEC:'untrusted-installer@0'});
    expect(syncWarning.stderr).toContain('SKILLS_CLI_SPEC ignored; only honoured with PITBOX_DEBUG=1.');
    const active=run(['doctor'],{PITBOX_DEBUG:'1',SKILLS_CLI_SPEC:'debug-installer@1'});
    expect(active.body.data.skills_cli).toBe('debug-installer@1');
    expect(active.body.warnings.find(w=>w.type==='installer-override-active').message).toContain('executing debug-installer@1 instead of skills@1.7.4');
    expect(run(['sync','sample-skill','--target','agents','--yes'],{SKILLS_CLI_SPEC:'skills@1.7.4'}).status).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(dir,'calls.jsonl'),'utf8').trim()).spec).toBe('skills@1.7.4');
  });
});
