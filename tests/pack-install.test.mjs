import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {tempDir,removeTemps} from './fixtures/stranger.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {buildPackExport,writePackExport} from '../scripts/lib/pack-export.mjs';
const repo=fileURLToPath(new URL('..',import.meta.url)),roots=[];
const installerVersion=JSON.parse(fs.readFileSync(path.join(repo,'package.json'),'utf8')).devDependencies.skills;
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});removeTemps();});
function fixture(){
  const root=createWorkspaceFixture();roots.push(root);const base=tempDir(),out=path.join(base,'pack'),home=tempDir();
  for(const name of ['sample-skill','sample-helper']){
    const file=path.join(root,'skills','active','meta',name,'skill.yaml'),manifest=YAML.parse(fs.readFileSync(file,'utf8'));
    fs.writeFileSync(file,YAML.stringify({...manifest,publication:'eligible',provenance_meta:{layer:'internal',author_handle:'example'}}));
  }
  fs.writeFileSync(path.join(root,'registry','packs.yaml'),YAML.stringify({schema_version:1,packs:[{name:'team-tools',description:'Fixture Pack.',members:['sample-skill','sample-helper']}]}));
  writePackExport(buildPackExport(root,'team-tools',{owner:'Example'}),root,out);
  const git=args=>spawnSync('git',args,{cwd:out,encoding:'utf8'});
  expect(git(['init','-q']).status).toBe(0);expect(git(['add','.']).status).toBe(0);
  expect(git(['-c','user.name=Example','-c','user.email=git@example.com','commit','-qm','fixture']).status).toBe(0);
  const env={...process.env,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:home,APPDATA:home,LOCALAPPDATA:home,CLAUDE_CONFIG_DIR:path.join(home,'.claude'),CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',CI:'1'};
  return {base,out,home,env};
}
describe('standalone Pack consumers (isolated HOME)',()=>{
  it('validates and installs the inline plugin with Claude Code when available',t=>{
    const {base,out,env}=fixture();
    const probe=spawnSync('claude',['--version'],{env,cwd:base,encoding:'utf8',timeout:15000,shell:false});
    if(probe.error?.code==='ENOENT')return t.skip('Claude Code is not on PATH; run the documented manual marketplace check.');
    // Current schema: https://code.claude.com/docs/en/plugins/marketplace-reference
    for(const args of [['plugin','validate',out],['plugin','marketplace','add',out],['plugin','install','team-tools@team-tools']]){
      const run=spawnSync('claude',args,{env,cwd:base,encoding:'utf8',timeout:30000,shell:false});
      expect(run.status,`${args.join(' ')}\n${run.stdout}${run.stderr}`).toBe(0);
    }
  },90000);
  it('installs copied Skills using the pinned installer from a local path without network',()=>{
    const installer=path.join(repo,'node_modules/skills/bin/cli.mjs');
    expect(JSON.parse(fs.readFileSync(path.join(path.dirname(installer),'..','package.json'),'utf8')).version).toBe(installerVersion);
    const {base,out,home,env}=fixture(),preload=path.join(base,'offline.cjs');
    fs.writeFileSync(preload,"const net=require('node:net');net.Socket.prototype.connect=function(){throw new Error('Network forbidden in Pack installer test');};globalThis.fetch=()=>{throw new Error('Network forbidden in Pack installer test');};\n");
    const run=spawnSync(process.execPath,[installer,'add',out,'--agent','claude-code','--yes','--global','--copy'],{cwd:base,encoding:'utf8',timeout:30000,env:{...env,NODE_OPTIONS:`--require "${preload.replaceAll('\\','/')}"`}});
    expect(run.status,run.stdout+run.stderr).toBe(0);
    for(const name of ['sample-skill','sample-helper'])expect(fs.existsSync(path.join(home,'.claude','skills',name,'SKILL.md'))).toBe(true);
  });
});
