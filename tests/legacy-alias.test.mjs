// Proves a legacy harness folder that only aliases a managed destination
// (~/.opencode junction to ~/.agents) is the same storage, not a legacy copy.
import {afterEach,describe,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {legacyHarnessDirs} from '../scripts/lib/harness-paths.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const dirs=[];
afterEach(()=>{vi.unstubAllEnvs();for(const dir of dirs.splice(0))fs.rmSync(dir,{recursive:true,force:true});});

const linkDir=(target,link)=>fs.symlinkSync(target,link,process.platform==='win32'?'junction':'dir');

function aliasFixture(){
  const home=createWorkspaceFixture();dirs.push(home);
  fs.writeFileSync(path.join(home,'registry','harnesses.yaml'),'harnesses:\n  codex: {enabled: true}\n  opencode: {enabled: true}\n  pi: {enabled: true}\n  github-copilot: {enabled: true}\n  cursor: {enabled: true}\n  claude-code: {enabled: true}\n');
  const file=path.join(home,'skills','active','meta','sample-skill','skill.yaml');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, pi, github-copilot, cursor]'));
  const bin=path.join(home,'fake-bin');fs.mkdirSync(bin);
  const runner=path.join(bin,process.platform==='win32'?'npx-cli.js':'npx');
  fs.writeFileSync(runner,`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');
const a=process.argv.slice(process.argv[2]==='--prefix'?4:2),home=process.env.USERPROFILE||process.env.HOME;
const end=a.findIndex((x,i)=>i>a.indexOf('-a')&&x.startsWith('-'));
const targets=a.slice(a.indexOf('-a')+1,end<0?a.length:end);
for(const target of targets)for(const name of [a[a.indexOf('--skill')+1]]){
  const folder={'claude-code':'.claude/skills'}[target]||'.agents/skills';
  const dest=path.join(home,folder,name);
  fs.mkdirSync(path.dirname(dest),{recursive:true});fs.cpSync(a[2],dest,{recursive:true});
}
`);
  if(process.platform!=='win32')fs.chmodSync(runner,0o755);
  fs.writeFileSync(path.join(bin,process.platform==='win32'?'npm-cli.js':'npm'),'#!/usr/bin/env node\nconsole.log(JSON.stringify("1.7.4"));\n');
  if(process.platform!=='win32')fs.chmodSync(path.join(bin,'npm'),0o755);
  // ~/.opencode aliases ~/.agents, so ~/.opencode/skills IS the managed destination.
  fs.mkdirSync(path.join(home,'.agents','skills'),{recursive:true});
  linkDir(path.join(home,'.agents'),path.join(home,'.opencode'));
  const env={...process.env,PITBOX_ROOT:home,USERPROFILE:home,HOME:home,CLAUDE_CONFIG_DIR:'',XDG_CONFIG_HOME:'',PITBOX_DEBUG:'1',SKILLS_CLI_SPEC:'',npm_config_offline:'true',...(process.platform==='win32'?{PITBOX_NPM_CLI_DIR:bin}:{PATH:`${bin}${path.delimiter}${process.env.PATH}`})};
  const run=(args,json=true)=>{
    const r=spawnSync(process.execPath,[cli,...args,...(json?['--json']:[])],{env,encoding:'utf8',timeout:20000});
    return {...r,body:json?JSON.parse(r.stdout):null};
  };
  return {home,run};
}

describe('legacy folder aliasing a managed destination',()=>{
  it('drops alias legacy dirs and keeps real separate copies',()=>{
    vi.stubEnv('CLAUDE_CONFIG_DIR','');vi.stubEnv('XDG_CONFIG_HOME','');
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-legacy-alias-'));dirs.push(home);
    fs.mkdirSync(path.join(home,'.agents','skills'),{recursive:true});
    fs.mkdirSync(path.join(home,'.pi','agent','skills'),{recursive:true});
    linkDir(path.join(home,'.agents'),path.join(home,'.opencode'));
    linkDir(path.join(home,'.agents','skills'),path.join(home,'.copilot'));
    const ids=Object.fromEntries(legacyHarnessDirs(home));
    expect(ids['opencode-old-legacy']).toBeUndefined();
    expect(ids['github-copilot-legacy']).toBeUndefined();
    expect(ids['pi-legacy']).toBeUndefined();
    expect(ids['codex-legacy']).toBe(path.join(home,'.codex','skills'));
  });

  it('syncs, audits, adopts and deactivates through the alias as one storage',()=>{
    const {home,run}=aliasFixture();
    const preview=run(['sync','sample-skill','--target','agents']);
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    expect(preview.body.plan[0].type).toBe('install');
    const applied=run(['sync','sample-skill','--target','agents','--yes','--expect',preview.body.data.plan_ref]);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(fs.existsSync(path.join(home,'.agents','skills','sample-skill','SKILL.md'))).toBe(true);
    expect(run(['sync','sample-skill','--target','agents']).body.plan[0].type).toBe('already-installed');
    const audit=run(['harness','audit']);
    const row=audit.body.data.skills.find(s=>s.name==='sample-skill');
    expect(row.legacy_present).toEqual([]);
    expect(row.status).toBe('consistent');
    expect(audit.body.data.legacy_hints.map(h=>h.id)).not.toContain('opencode-old-legacy');
    const candidates=run(['adopt']).body.data.candidates.filter(c=>c.name==='sample-skill');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].harnesses).toBe('codex,cursor,github-copilot,opencode,pi');
    const removal=run(['deactivate','sample-skill','--harness','agents','--require-plan']);
    expect(removal.status,removal.stdout+removal.stderr).toBe(0);
    const removed=run(['deactivate','sample-skill','--harness','agents','--require-plan','--expect',removal.body.data.plan_ref,'--yes']);
    expect(removed.status,removed.stdout+removed.stderr).toBe(0);
    expect(removed.body.actions).toEqual([{type:'unsync',target:'sample-skill -> agents',result:'removed'}]);
    expect(fs.existsSync(path.join(home,'.agents','skills','sample-skill'))).toBe(false);
    expect(fs.existsSync(path.join(home,'.agents','skills','_disabled-sample-skill'))).toBe(false);
    expect(fs.existsSync(path.join(home,'.opencode'))).toBe(true);
  },90000);
});