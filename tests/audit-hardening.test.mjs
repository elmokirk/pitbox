import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it,vi} from 'vitest';
import {stressFixture} from './stress/fixture.mjs';
import {cli,writeSkill} from './fixtures/isolated-cli.mjs';
import {INSTALLATION_STATES} from '../ui/app/utils/installationHealth.ts';

it('prepares every stress target inside its child home despite caller config overrides',()=>{
  const caller=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-caller-config-'));
  let f;
  try{
    fs.writeFileSync(path.join(caller,'keep.txt'),'Caller configuration');
    vi.stubEnv('XDG_CONFIG_HOME',path.join(caller,'xdg'));
    vi.stubEnv('CLAUDE_CONFIG_DIR',path.join(caller,'claude'));
    f=stressFixture({count:1,installed:true});
    for(const target of f.targets){
      expect(path.relative(f.home,target.destination)).not.toMatch(/^\.\./);
      expect(fs.existsSync(path.join(target.destination,'generated-0000','SKILL.md'))).toBe(true);
    }
    const audit=f.run(['harness','audit']).data;
    expect(audit.skills.find(row=>row.name==='generated-0000').targets.opencode.kind).toBe('copy');
    expect(fs.readdirSync(caller)).toEqual(['keep.txt']);
    expect(fs.readFileSync(path.join(caller,'keep.txt'),'utf8')).toBe('Caller configuration');
  }finally{f?.cleanup();vi.unstubAllEnvs();fs.rmSync(caller,{recursive:true,force:true});}
});

it.each(['missing','dangling'])('keeps a governed folder with %s SKILL.md invalid and refuses unreviewed sync',kind=>{
  const f=stressFixture({count:1}),name='generated-0000';
  try{
    const dir=path.join(f.home,'.pi/agent/skills',name);fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'notes.txt'),'Preserve this installed note.');
    if(kind==='dangling')fs.symlinkSync(path.join(f.base,'missing-skill-md'),path.join(dir,'SKILL.md'),'junction');
    writeSkill(path.join(f.home,'.codex/skills/.system'),'internal');
    const audit=f.run(['harness','audit']).data;
    const row=audit.skills.find(row=>row.name===name);
    expect(row.targets.pi).toMatchObject({kind:'invalid',state:'invalid',reason:expect.stringContaining('SKILL.md')});
    if(kind==='missing')expect(row.targets.pi.reason).toBe('missing SKILL.md');
    expect(audit.skills.some(row=>['.system','invalid-folder'].includes(row.name))).toBe(false);
    const args=['sync',name,'--target','pi'];
    const preview=f.run(args);
    expect(preview.plan[0].type).toBe('skip');
    expect(preview.plan[0].reason).toContain(`pitbox sync ${name} --target pi`);
    const apply=spawnSync(process.execPath,[cli,...args,'--yes','--json'],{env:f.env,cwd:f.base,encoding:'utf8'});
    expect(apply.status).not.toBe(0);
    expect(fs.readFileSync(path.join(dir,'notes.txt'),'utf8')).toBe('Preserve this installed note.');
    expect(fs.existsSync(path.join(f.root,'registry/_backups'))).toBe(false);
  }finally{f.cleanup();}
});

it('legacy Codex move hint ignores .system and empty foreign folders',()=>{
  const f=stressFixture({count:1});
  try{
    const legacy=path.join(f.home,'.codex/skills');
    writeSkill(path.join(legacy,'.system'),'internal');fs.mkdirSync(path.join(legacy,'empty'),{recursive:true});
    const audit=()=>spawnSync(process.execPath,[cli,'harness','audit'],{env:f.env,cwd:f.base,encoding:'utf8'});
    expect(audit().stdout).not.toContain('Move hint:');
    writeSkill(path.join(legacy,'legacy-skill'),'legacy-skill');
    expect(audit().stdout).toContain('Move hint: ~/.codex/skills');
  }finally{f.cleanup();}
});

it('reviewed replacement binds incomplete folder contents and preserves its notes in a backup',()=>{
  const f=stressFixture({count:1}),name='generated-0000';
  try{
    const dir=path.join(f.home,'.pi/agent/skills',name);fs.mkdirSync(dir,{recursive:true});
    const note=path.join(dir,'notes.txt');fs.writeFileSync(note,'Original note');
    const args=['sync',name,'--target','pi','--replace-divergent','--require-plan'];
    const preview=f.run(args);
    expect(preview.plan[0]).toMatchObject({type:'replace-divergent',backup_dir:expect.stringContaining('registry/_backups/'),diff:{removed:['notes.txt']}});
    fs.writeFileSync(note,'Note changed after preview');
    const stale=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref,'--json'],{env:f.env,cwd:f.base,encoding:'utf8'});
    expect(stale.status).not.toBe(0);expect(stale.stdout).toContain('Plan changed');
    expect(fs.existsSync(path.join(f.root,'registry/_backups'))).toBe(false);
    const receipt=f.apply(args),backup=receipt.data.backups[0].backup_dir;
    expect(fs.readFileSync(path.join(f.root,backup,'notes.txt'),'utf8')).toBe('Note changed after preview');
    expect(fs.existsSync(path.join(dir,'SKILL.md'))).toBe(true);
  }finally{f.cleanup();}
});

it('audit text uses complete per-target UI labels and keeps JSON state keys',()=>{
  const f=stressFixture({count:2});
  try{
    for(const i of [0,1]){
      const name=`generated-000${i}`,source=path.join(f.root,'skills/active/meta',name),dest=path.join(f.home,'.agents/skills',name);
      fs.cpSync(source,dest,{recursive:true});
      if(i===1){const md=path.join(dest,'SKILL.md');fs.writeFileSync(md,fs.readFileSync(md,'utf8').replace(/\s+version: 1\.0\.0/,'')+'\nDifferent instructions.');}
    }
    const result=spawnSync(process.execPath,[cli,'harness','audit'],{env:f.env,cwd:f.base,encoding:'utf8'});
    expect(result.status).toBe(0);
    expect(result.stdout.split('\n').find(line=>line.startsWith('generated-0000 '))).toContain('In sync');
    expect(result.stdout.split('\n').find(line=>line.startsWith('generated-0001 '))).toContain('Differs from workspace');
    for(const label of ['Claude Code','General agents','Pi','OpenCode','Cursor','GitHub Copilot'])expect(result.stdout).toContain(label);
    expect(result.stdout).not.toMatch(/LEGACY READERS|STATUS COUNTS:|ROUTER GUARANTEE:/);
    const rows=f.run(['harness','audit']).data.skills;
    expect(rows.find(row=>row.name==='generated-0001').targets.agents.state).toBe('differs');
  }finally{f.cleanup();}
});

it('CLI installation labels match every UI state',async()=>{
  const {INSTALL_STATE_LABELS}=await import('../scripts/lib/install-state-labels.mjs');
  expect(INSTALL_STATE_LABELS).toEqual(Object.fromEntries(Object.entries(INSTALLATION_STATES).map(([key,state])=>[key,state.label])));
});

it('scoped harness audit reads one Skill without replacing the full snapshot',()=>{
  const f=stressFixture({count:2,installed:true}),file=path.join(f.root,'registry/harness-audit.json');
  try{
    fs.writeFileSync(file,'{"preserve":true}');
    const result=f.run(['harness','audit','--skill','generated-0000']);
    expect(result.data.skills.map(row=>row.name)).toEqual(['generated-0000']);
    expect(fs.readFileSync(file,'utf8')).toBe('{"preserve":true}');
    const invalid=spawnSync(process.execPath,[cli,'harness','audit','--skill','../outside','--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(invalid.status).toBe(1);expect(invalid.stdout).toContain('Invalid Skill name');
  }finally{f.cleanup();}
});

it.each(['malformed','missing','version','targets','mirror','scalar','name'])('scoped Compare refuses a selected %s manifest with repair guidance',kind=>{
  const f=stressFixture({count:2,installed:true}),file=path.join(f.root,'registry/harness-audit.json');
  try{
    const manifest=path.join(f.root,'skills/active/meta/generated-0000/skill.yaml'),original=fs.readFileSync(manifest,'utf8');
    if(kind==='missing')fs.rmSync(manifest);
    else fs.writeFileSync(manifest,kind==='malformed'?'name: [broken\n':kind==='scalar'?'true\n':original.replace(kind==='version'?'version: 1.0.0':kind==='targets'?'targets:':kind==='name'?'name: generated-0000':'author:',kind==='version'?'version: invalid':kind==='targets'?'targets: wrong\nunused:':kind==='name'?'name: invalid_name':'author: changed\nunused:'));
    fs.writeFileSync(file,'{"preserve":true}');const before=fs.statSync(file).mtimeMs;
    const args=['harness','audit','--skill','generated-0000'];
    for(const json of [true,false]){
      const result=spawnSync(process.execPath,[cli,...args,...(json?['--json']:[])],{cwd:f.base,env:f.env,encoding:'utf8'});
      expect(result.status).toBe(1);
      const output=json?JSON.parse(result.stdout).errors[0].message:result.stderr;
      expect(output).toContain('Invalid workspace Skill "generated-0000"');
      expect(output).toContain('Repair');expect(output).toContain('pitbox validate');
      expect(output).not.toContain('foreign');
    }
    const diff=spawnSync(process.execPath,[cli,'diff','generated-0000','--path',path.join(f.home,'.agents/skills/generated-0000'),'--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(diff.status).toBe(1);
    expect(JSON.parse(diff.stdout).errors[0].message).toContain('Invalid workspace Skill "generated-0000"');
    expect(diff.stdout).not.toContain('Adopt the installed copy');
    expect(fs.readFileSync(file,'utf8')).toBe('{"preserve":true}');expect(fs.statSync(file).mtimeMs).toBe(before);
    fs.rmSync(file);
    spawnSync(process.execPath,[cli,...args,'--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(fs.existsSync(file)).toBe(false);
  }finally{f.cleanup();}
});
