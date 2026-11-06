import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach,expect,it} from 'vitest';
import {cli,isolatedCli} from '../fixtures/isolated-cli.mjs';

const fixtures=[];
afterEach(()=>{for(const f of fixtures.splice(0))f.cleanup();});
function fixture(){const f=isolatedCli();fixtures.push(f);f.apply(['init',f.root]);return f;}
function raw(f,args){return spawnSync(process.execPath,[cli,...args,'--json'],{env:f.env,cwd:f.base,encoding:'utf8',timeout:30000});}

it('reviewed replacement preserves edits, keeps four recent backups and ignores them in old workspaces',()=>{
  const f=fixture();
  fs.writeFileSync(path.join(f.root,'.gitignore'),'# old workspace\n');
  fs.mkdirSync(path.join(f.home,'.pi/agent'),{recursive:true});
  f.apply(['sync','pitbox','--target','pi']);
  const installed=path.join(f.home,'.pi/agent/skills/pitbox/SKILL.md');
  for(let i=0;i<4;i++){
    fs.appendFileSync(installed,`\nLocal edit ${i}.\n`);
    const args=['sync','pitbox','--target','pi','--replace-divergent','--require-plan'];
    expect(f.run(args).plan[0].backup_dir).toContain('registry/_backups/pitbox/pi-');
    const result=f.apply(args),backup=result.data.backups[0].backup_dir;
    expect(result.actions[0].backups[0].backup_dir).toBe(backup);
    expect(fs.readFileSync(path.join(f.root,backup,'SKILL.md'),'utf8')).toContain(`Local edit ${i}.`);
  }
  expect(fs.readdirSync(path.join(f.root,'registry/_backups/pitbox'))).toHaveLength(4);
  const status=spawnSync('git',['status','--porcelain','--untracked-files=all','--','registry/_backups'],{cwd:f.root,env:f.env,encoding:'utf8'});
  expect(status.status).toBe(0);expect(status.stdout).toBe('');
});
it.each([[1,false],[0,false],[1,true],[0,true]])('external installer exit %i (batch=%s) with a bad bundle restores the old copy',(code,batch)=>{
  const f=fixture();f.apply(['sync','pitbox','--target','claude-code']);
  const installed=path.join(f.home,'.claude/skills/pitbox/SKILL.md');
  const old=fs.readFileSync(installed,'utf8').replace(/version: [^\n]+/,'version: 0.0.0');fs.writeFileSync(installed,old);
  fs.writeFileSync(path.join(f.env.PITBOX_NPM_CLI_DIR,'npx-cli.js'),`const fs=require('node:fs'),path=require('node:path');const p=path.join(process.env.HOME,'.claude/skills/pitbox');if(!fs.existsSync(path.join(p,'SKILL.md')))process.exit(9);fs.rmSync(p,{recursive:true});fs.mkdirSync(p);fs.writeFileSync(path.join(p,'SKILL.md'),'broken');process.exit(${code});`);
  const args=batch?['sync-all','--skills','pitbox','--target','claude-code']:['sync','pitbox','--target','claude-code'];
  const plan=f.run(args);
  const result=raw(f,[...args,'--yes','--expect',plan.data.plan_ref]);
  expect(result.status).toBe(1);
  if(batch)expect(JSON.parse(result.stdout).data.skill_results[0].backups[0].restored).toBe(true);
  expect(fs.readFileSync(installed,'utf8')).toBe(old);
  const backups=fs.readdirSync(path.join(f.root,'registry/_backups/pitbox'));
  expect(backups).toHaveLength(1);
  expect(fs.readFileSync(path.join(f.root,'registry/_backups/pitbox',backups[0],'SKILL.md'),'utf8')).toBe(old);
});
it('harness alignment previews a copy backup and returns it in the receipt',()=>{
  const f=fixture();f.apply(['sync','pitbox','--target','claude-code']);
  const installed=path.join(f.home,'.claude/skills/pitbox/SKILL.md');
  const old=fs.readFileSync(installed,'utf8').replace(/version: [^\n]+/,'version: 0.0.0');fs.writeFileSync(installed,old);
  const args=['harness','sync','--skill','pitbox','--align','claude-code'];
  expect(f.run(args).plan[0].backup_dir).toContain('registry/_backups/pitbox/claude-code-');
  const receipt=f.apply(args),backup=receipt.actions[0].backups[0];
  expect(fs.readFileSync(path.join(f.root,backup.backup_dir,'SKILL.md'),'utf8')).toBe(old);
});
it('separate workspace temp root supports refresh and batch update requires an expectation',()=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-other-root-'));
  const f=isolatedCli({workspaceParent:parent});fixtures.push(f);
  try{
    f.apply(['init',f.root]);fs.mkdirSync(path.join(f.home,'.pi/agent'),{recursive:true});
    f.apply(['sync','pitbox','--target','pi']);
    const installed=path.join(f.home,'.pi/agent/skills/pitbox/SKILL.md');
    fs.writeFileSync(installed,fs.readFileSync(installed,'utf8').replace(/version: [^\n]+/,'version: 0.0.0'));
    const result=f.apply(['sync','pitbox','--target','pi']);
    expect(result.data.backups).toHaveLength(1);
    const batch=raw(f,['update','--all','--yes']);expect(batch.status).toBe(1);expect(batch.stdout).toContain('--expect');
  }finally{f.cleanup();fixtures.splice(fixtures.indexOf(f),1);fs.rmdirSync(parent);}
});

it('opening a scoped installation comparison preserves the global audit snapshot',()=>{
  const f=fixture();
  fs.mkdirSync(path.join(f.home,'.pi'),{recursive:true});
  f.apply(['sync','pitbox','--target','pi']);
  const file=path.join(f.root,'registry/harness-audit.json');
  f.run(['harness','audit']);
  const before=fs.readFileSync(file,'utf8');
  expect(f.run(['harness','audit','--skill','pitbox']).data.skills.map(row=>row.name)).toEqual(['pitbox']);
  expect(f.run(['diff','pitbox','--path',path.join(f.home,'.pi/agent/skills/pitbox')]).data.counts.changed).toBe(0);
  expect(fs.readFileSync(file,'utf8')).toBe(before);
  fs.writeFileSync(path.join(f.root,'skills/active/meta/pitbox/skill.yaml'),'name: [broken\n');
  const invalid=raw(f,['harness','audit','--skill','pitbox']);
  expect(invalid.status).toBe(1);
  expect(JSON.parse(invalid.stdout).errors[0].message).toMatch(/Invalid workspace Skill "pitbox".*Repair/);
  expect(fs.readFileSync(file,'utf8')).toBe(before);
});
