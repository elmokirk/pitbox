import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {buildConnectPlan,applyConnect} from '../scripts/lib/connect.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const CLIENTS=['claude-code','codex','opencode'];
let home,project,workspace,roots;

beforeEach(()=>{
  const temporary=fs.realpathSync(os.tmpdir());
  home=fs.mkdtempSync(path.join(temporary,'pitbox-connect-home-'));
  project=fs.mkdtempSync(path.join(temporary,'pitbox-connect-cwd-'));
  workspace=fs.mkdtempSync(path.join(temporary,'pitbox-connect-root-'));
  roots=[home,project,workspace];
  fs.mkdirSync(path.join(workspace,'registry'));
  fs.mkdirSync(path.join(workspace,'scripts'));
  fs.writeFileSync(path.join(workspace,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
  fs.writeFileSync(path.join(workspace,'registry','harnesses.yaml'),'harnesses: {}\n');
  fs.writeFileSync(path.join(workspace,'scripts','mcp-server.mjs'),'throw new Error("Connect must not start the MCP fixture");\n');
});
afterEach(()=>{vi.restoreAllMocks();for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});

function options(){return {cwd:project,env:{USERPROFILE:home,HOME:home},project:true};}
function seed(file,content){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);}

function invoke(client,...flags){
  const result=spawnSync(process.execPath,[cli,'connect',client,...(client==='claude-code'?['--project']:[]),...flags],{
    cwd:project,encoding:'utf8',timeout:15000,
    env:{...process.env,PITBOX_ROOT:workspace,USERPROFILE:home,HOME:home}
  });
  return {status:result.status,stdout:String(result.stdout||''),stderr:String(result.stderr||'')};
}
function parse(env){
  return JSON.parse(env.stdout);
}
function backupsIn(dir){return fs.existsSync(dir)?fs.readdirSync(dir).filter(x=>x.includes('.bak-')):[];}

function configPathFor(client){
  if(client==='codex')return path.join(home,'.codex','config.toml');
  if(client==='opencode')return path.join(project,'opencode.json');
  return path.join(project,'.mcp.json');
}

describe('pitbox connect',()=>{
  function fakeClaude(){
    const bin=path.join(home,'bin with spaces');fs.mkdirSync(bin);
    const script=path.join(bin,'claude.js');
    seed(script,`const fs=require('node:fs');const args=process.argv.slice(2);fs.appendFileSync(process.env.CLAUDE_LOG,JSON.stringify(args)+'\\n');if(args[1]==='get'){const value=process.env.CLAUDE_ENTRY;if(!value){console.error('No MCP server named "pitbox".');process.exit(1);}console.log(value);}else fs.writeFileSync(process.env.CLAUDE_ADDED,JSON.stringify(args));`);
    if(process.platform==='win32')seed(path.join(bin,'claude.cmd'),`@echo off\r\n"${process.execPath}" "%~dp0claude.js" %*\r\n`);
    else {seed(path.join(bin,'claude'),`#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`);fs.chmodSync(path.join(bin,'claude'),0o755);}
    return {cwd:project,env:{...process.env,HOME:home,USERPROFILE:home,PATH:bin,CLAUDE_LOG:path.join(home,'calls'),CLAUDE_ADDED:path.join(home,'added')}};
  }
  it('uses the Claude CLI user scope, detects existing entries and conflicts, and preserves spaced arguments',()=>{
    const opts=fakeClaude();
    const plan=buildConnectPlan(workspace,'claude-code',opts);
    expect(plan.mode).toBe('claude-cli');
    expect(plan.detail).toContain('mcp add --scope user');
    expect(fs.existsSync(opts.env.CLAUDE_ADDED)).toBe(false);
    const preview=spawnSync(process.execPath,[cli,'connect','claude-code','--json'],{...opts,env:{...opts.env,PITBOX_ROOT:workspace},encoding:'utf8'});
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    expect(JSON.parse(preview.stdout).plan[0].detail).toBe(plan.detail);
    expect(fs.existsSync(opts.env.CLAUDE_ADDED)).toBe(false);
    const applied=spawnSync(process.execPath,[cli,'connect','claude-code','--yes','--json'],{...opts,env:{...opts.env,PITBOX_ROOT:workspace},encoding:'utf8'});
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(JSON.parse(applied.stdout).actions[0]).toMatchObject({type:'shell',result:'configured'});
    const args=JSON.parse(fs.readFileSync(opts.env.CLAUDE_ADDED,'utf8'));
    expect(args).toEqual(['mcp','add','--scope','user','pitbox','-e',`PITBOX_ROOT=${workspace}`,'--','node',expect.stringContaining('mcp-server.mjs')]);
    const calls=fs.readFileSync(opts.env.CLAUDE_LOG,'utf8').trim().split('\n').map(line=>JSON.parse(line).slice(0,2));
    expect(calls.at(-1)).toEqual(['mcp','add']);
    expect(calls.slice(0,-1).every(args=>args.join(' ')==='mcp get')).toBe(true);
    opts.env.CLAUDE_ENTRY=`pitbox:\n  Scope: User config (available in all your projects)\n  Type: stdio\n  Command: node\n  Args: ${args.at(-1)}\n  Environment:\n    PITBOX_ROOT=${workspace}\n`;
    expect(applyConnect(workspace,'claude-code',opts).status).toBe('already');
    opts.env.CLAUDE_ENTRY='pitbox:\n  Command: other\n';
    expect(()=>applyConnect(workspace,'claude-code',opts)).toThrow('different');
    expect(fs.existsSync(path.join(project,'.mcp.json'))).toBe(false);
    expect(fs.existsSync(path.join(home,'.claude.json'))).toBe(false);
  });
  it('prints the user-scope command when Claude is absent without claiming configuration',()=>{
    const opts={cwd:project,env:{HOME:home,USERPROFILE:home,PATH:''}};
    expect(buildConnectPlan(workspace,'claude-code',opts)).toMatchObject({mode:'claude-cli',available:false,detail:expect.stringContaining('mcp add --scope user')});
    expect(applyConnect(workspace,'claude-code',opts).status).toBe('manual');
    const manual=spawnSync(process.execPath,[cli,'connect','claude-code','--yes','--json'],{...opts,env:{...opts.env,PITBOX_ROOT:workspace},encoding:'utf8'});
    expect(manual.status,manual.stdout+manual.stderr).toBe(0);
    expect(JSON.parse(manual.stdout)).toMatchObject({actions:[],data:{status:'manual',command:expect.stringContaining('mcp add --scope user')}});
    expect(fs.readdirSync(project)).toEqual([]);
  });
  it('stops when the Claude CLI cannot inspect its configuration',()=>{
    const opts=fakeClaude();
    seed(path.join(home,'bin with spaces','claude.js'),'console.error("configuration unreadable");process.exit(2);');
    expect(()=>applyConnect(workspace,'claude-code',opts)).toThrow('Cannot inspect');
    expect(fs.existsSync(opts.env.CLAUDE_ADDED)).toBe(false);
  });
  it.each(CLIENTS)('previews %s without writing anything',client=>{
    const env=invoke(client,'--json');
    const body=parse(env);
    expect(env.status,JSON.stringify(body)).toBe(0);
    expect(body.ok).toBe(true);
    expect(body.plan[0].type).toBe('write');
    expect(body.plan[0].target).toBe(configPathFor(client));
    expect(body.plan[0].detail).toBeTruthy();
    expect(fs.existsSync(configPathFor(client))).toBe(false);
    const plain=invoke(client);
    expect(plain.status).toBe(0);
    expect(plain.stdout).toContain('Nothing is written without --yes.');
    expect(fs.existsSync(configPathFor(client))).toBe(false);
    expect(backupsIn(home).length+backupsIn(project).length).toBe(0);
    expect(fs.existsSync(path.join(workspace,'registry','operations.jsonl'))).toBe(false);
  },25000);

  it.each(CLIENTS)('applies %s with --yes, writes the entry and creates a backup only on the first run',client=>{
    const config=configPathFor(client);
    const first=invoke(client,'--yes','--json');
    const firstBody=parse(first);
    expect(first.status,first.stdout+first.stderr).toBe(0);
    expect(firstBody.actions[0]).toMatchObject({type:'write',result:'configured'});
    expect(firstBody.data).toMatchObject({client,mode:'file'});
    expect(firstBody.data.configFile).toBe(config);
    expect(fs.existsSync(config)).toBe(true);
    expect(backupsIn(path.dirname(config)).length,`backup after first apply for ${client}`).toBe(0); // config did not exist: nothing to back up
    const content=fs.readFileSync(config,'utf8');
    const marker=client==='codex'?'[mcp_servers.pitbox]':'pitbox';
    expect(content).toContain(marker);
    expect(content).toContain(JSON.stringify(workspace).slice(1,-1));
    const operations=fs.readFileSync(path.join(workspace,'registry','operations.jsonl'),'utf8');
    const [audit,receipt]=operations.trim().split('\n').map(line=>JSON.parse(line));
    expect(audit).toMatchObject({command:'connect',harnesses:[client]});
    expect(receipt).toMatchObject({command:'connect',op:expect.any(String),detail:firstBody});

    const second=invoke(client,'--yes','--json');
    const secondBody=parse(second);
    expect(second.status,second.stdout+second.stderr).toBe(0);
    expect(secondBody.actions[0].result).toBe('already configured');
    expect(backupsIn(path.dirname(config)).length,`no backup on idempotent rerun for ${client}`).toBe(0);
    expect(fs.readFileSync(config,'utf8')).toBe(content);
    expect(fs.readFileSync(path.join(workspace,'registry','operations.jsonl'),'utf8')).toBe(operations);
  },25000);

  it.each(CLIENTS)('backs up an existing config before merging the %s entry and keeps other entries',client=>{
    const config=configPathFor(client);
    fs.mkdirSync(path.dirname(config),{recursive:true});
    if(client==='codex')fs.writeFileSync(config,'[mcp_servers.other]\ncommand = "node"\n');
    else fs.writeFileSync(config,client==='opencode'?JSON.stringify({mcp:{other:{type:'local'}}}):JSON.stringify({mcpServers:{other:{type:'stdio'}}}));
    const original=fs.readFileSync(config);

    const applied=invoke(client,'--yes','--json');
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    const backups=backupsIn(path.dirname(config));
    expect(backups.length).toBe(1);
    expect(backups[0]).toMatch(/\.bak-\d{4}-\d{2}-\d{2}T\d{6,9}Z-[0-9a-f-]{36}$/);
    expect(fs.readFileSync(path.join(path.dirname(config),backups[0]))).toEqual(original);
    const content=fs.readFileSync(config,'utf8');
    expect(content).toContain('other');
    expect(content).toContain('pitbox');
  },25000);

  it('rejects an unknown client before any write',()=>{
    const env=invoke('unknown-client','--json');
    const body=parse(env);
    expect(env.status).not.toBe(0);
    expect(body.errors[0].message).toContain('Usage: pitbox connect <client>');
  },25000);

  it.each(CLIENTS)('blocks a differing %s entry without a write or backup',client=>{
    const file=configPathFor(client);
    const original=client==='codex'?'[mcp_servers.pitbox]\ncommand = "other"\n':JSON.stringify({[client==='opencode'?'mcp':'mcpServers']:{pitbox:{command:'other',env:{KEEP:'yes'}}}});
    seed(file,original);
    expect(buildConnectPlan(workspace,client,options()).conflict).toContain('different');
    expect(()=>applyConnect(workspace,client,options())).toThrow('different');
    expect(fs.readFileSync(file,'utf8')).toBe(original);
    expect(backupsIn(path.dirname(file))).toEqual([]);
  });

  it.each(['claude-code','opencode'])('rejects malformed JSON and non-object %s containers',client=>{
    const file=configPathFor(client),key=client==='opencode'?'mcp':'mcpServers';
    for(const original of ['{','null','[]','"text"','1',...['null','[]','"text"','1'].map(value=>`{"${key}":${value}}`)]){
      seed(file,original);
      expect(()=>applyConnect(workspace,client,options())).toThrow(/valid JSON|plain object/);
      expect(fs.readFileSync(file,'utf8')).toBe(original);
      expect(backupsIn(path.dirname(file))).toEqual([]);
    }
  });

  it.each([
    '[ "mcp_servers" . "pitbox" ]',
    "[ 'mcp_servers' . 'pitbox' . 'env' ]",
    '  [mcp_servers . pitbox.env] # existing env',
    '[[mcp_servers.pitbox]]'
  ])('refuses existing noncanonical Codex table %s',header=>{
    const file=configPathFor('codex'),original=`${header}\nCUSTOM = "keep"\n`;
    seed(file,original);
    expect(()=>applyConnect(workspace,'codex',options())).toThrow('different');
    expect(fs.readFileSync(file,'utf8')).toBe(original);
    expect(backupsIn(path.dirname(file))).toEqual([]);
  });

  it('does not mistake a canonical Codex block plus extra settings for an exact entry',()=>{
    const file=configPathFor('codex');
    const entry=buildConnectPlan(workspace,'codex',options()).entry;
    seed(file,`${entry}\nCUSTOM = "keep"\n`);
    expect(()=>applyConnect(workspace,'codex',options())).toThrow('different');
    expect(fs.readFileSync(file,'utf8')).toContain('CUSTOM');
  });

  it('keeps OpenCode global fallback and project precedence',()=>{
    const globalFile=path.join(home,'.config','opencode','opencode.json');
    seed(globalFile,'{"mcp":{"other":{"type":"local"}}}');
    expect(buildConnectPlan(workspace,'opencode',options()).configFile).toBe(globalFile);
    applyConnect(workspace,'opencode',options());
    expect(JSON.parse(fs.readFileSync(globalFile,'utf8')).mcp.other).toEqual({type:'local'});
    const globalBytes=fs.readFileSync(globalFile);
    seed(configPathFor('opencode'),'{}');
    applyConnect(workspace,'opencode',options());
    expect(fs.readFileSync(globalFile)).toEqual(globalBytes);
  });

  it.each(['codex','opencode'])('requires an absolute explicit home when resolving %s home scope',client=>{
    for(const env of [{},{HOME:'relative'},{USERPROFILE:'relative',HOME:home}]){
      expect(()=>applyConnect(workspace,client,{cwd:project,env})).toThrow('absolute USERPROFILE or HOME');
    }
    expect(fs.readdirSync(project)).toEqual([]);
  });

  it('uses project-local Claude configuration without HOME or native CLI execution',()=>{
    const opts={cwd:project,env:{PATH:''},project:true};
    expect(buildConnectPlan(workspace,'claude-code',opts)).toMatchObject({mode:'file',configFile:path.join(project,'.mcp.json')});
    expect(applyConnect(workspace,'claude-code',opts).status).toBe('configured');
    expect(applyConnect(workspace,'claude-code',opts).status).toBe('already');
  });

  it('rejects a symlink target without touching its destination',({skip})=>{
    const destination=path.join(home,'original.json'),file=configPathFor('claude-code');
    seed(destination,'{}');
    try{fs.symlinkSync(destination,file,'file');}catch(error){if(['EPERM','EACCES','ENOSYS'].includes(error.code)){skip();return;}throw error;}
    expect(()=>applyConnect(workspace,'claude-code',options())).toThrow('symlink or junction');
    expect(fs.readFileSync(destination,'utf8')).toBe('{}');
    expect(backupsIn(project)).toEqual([]);
  });

  it('rejects an existing symlink or Windows junction ancestor',()=>{
    const linked=path.join(project,'linked');
    fs.symlinkSync(home,linked,process.platform==='win32'?'junction':'dir');
    expect(()=>applyConnect(workspace,'claude-code',{...options(),cwd:path.join(linked,'missing')})).toThrow('symlink or junction');
    expect(fs.readdirSync(home)).toEqual([]);
  });

  it('aborts if a writer changes the inspected bytes before replacement',()=>{
    const file=configPathFor('claude-code');
    seed(file,'{}');
    const write=fs.writeFileSync;
    vi.spyOn(fs,'writeFileSync').mockImplementation((target,...args)=>{
      const result=write(target,...args);
      if(String(target).endsWith('.tmp'))write(file,'{"external":"keep"}');
      return result;
    });
    expect(()=>applyConnect(workspace,'claude-code',options())).toThrow('changed during connect');
    expect(fs.readFileSync(file,'utf8')).toBe('{"external":"keep"}');
    expect(fs.readdirSync(project)).toEqual(['.mcp.json']);
  });

  it('keeps the original and its true backup if atomic replacement fails',()=>{
    const file=configPathFor('claude-code'),original='{ "mcpServers": {"other": {"command":"keep"}} }\n';
    seed(file,original);
    vi.spyOn(fs,'renameSync').mockImplementation(()=>{throw new Error('replacement blocked');});
    expect(()=>applyConnect(workspace,'claude-code',options())).toThrow('replacement blocked');
    expect(fs.readFileSync(file,'utf8')).toBe(original);
    const backups=backupsIn(project);
    expect(backups).toHaveLength(1);
    expect(fs.readFileSync(path.join(project,backups[0]),'utf8')).toBe(original);
    expect(fs.readdirSync(project).some(name=>name.endsWith('.tmp'))).toBe(false);
  });
});
