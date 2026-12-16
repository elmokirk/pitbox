import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const cli=fileURLToPath(new URL('../../scripts/skillctl.mjs',import.meta.url));
export const server=fileURLToPath(new URL('../../scripts/mcp-server.mjs',import.meta.url));

// All subprocess configuration is local to this fixture, including npm, Git and harness overrides.
export function isolatedCli({workspaceParent,tempParent=os.tmpdir()}={}){
  const base=fs.realpathSync.native(fs.mkdtempSync(path.join(tempParent,'pitbox-isolated-')));
  const home=path.join(base,'home'),root=path.join(workspaceParent||base,`workspace-${path.basename(base)}`);
  fs.mkdirSync(home,{recursive:true});
  const tools=path.join(base,'tools');fs.mkdirSync(tools);
  const installer=String.raw`const fs=require('node:fs'),path=require('node:path');
const args=process.argv.slice(2),start=args.indexOf('add');
if(start<0)process.exit(0);
const source=args[start+1],batch=args.includes('-s'),index=args.indexOf(batch?'-s':'--skill');
const names=args.slice(index+1,args.indexOf('-a')),targets=args.slice(args.indexOf('-a')+1,args.indexOf('--copy'));
for(const name of names)for(const target of targets){
  const dir=path.join(process.env.HOME,target==='claude-code'?'.claude':'.agents','skills',name);
  fs.mkdirSync(path.dirname(dir),{recursive:true});fs.rmSync(dir,{recursive:true,force:true});
  fs.cpSync(batch?path.join(source,name):source,dir,{recursive:true});
}`;
  fs.writeFileSync(path.join(tools,'npx-cli.js'),installer);
  // runNodeCli's trusted debug seam also works on POSIX; no npx executable or download is used.
  const offline=path.join(base,'offline.mjs');
  fs.writeFileSync(offline,`import net from 'node:net';import tls from 'node:tls';import {syncBuiltinESMExports} from 'node:module';const denied=()=>{throw new Error('network forbidden in isolated suite');};net.connect=net.createConnection=tls.connect=denied;net.Socket.prototype.connect=denied;globalThis.fetch=denied;syncBuiltinESMExports();`);
  const envOverrides={HOME:home,USERPROFILE:home,PITBOX_ROOT:root,
    CLAUDE_CONFIG_DIR:path.join(home,'.claude'),XDG_CONFIG_HOME:path.join(home,'.config'),
    npm_config_cache:path.join(base,'npm-cache'),npm_config_userconfig:path.join(base,'npmrc'),
    GIT_CONFIG_GLOBAL:path.join(base,'gitconfig'),GIT_CONFIG_NOSYSTEM:'1',
    PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:tools,NODE_OPTIONS:`--import=${pathToFileURL(offline).href}`};
  const env={...process.env,...envOverrides};
  delete env.SKILLS_CLI_SPEC;
  const run=(args,{timeout=120000,env:childEnv=env}={})=>{
    const result=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:base,env:childEnv,encoding:'utf8',timeout,maxBuffer:64*1024*1024});
    if(result.status!==0)throw new Error(`${args.join(' ')}: ${result.error?.message||result.stdout||result.stderr}`);
    return JSON.parse(result.stdout);
  };
  const apply=args=>{const preview=run(args);return run([...args,'--yes',...(preview.data?.plan_ref?['--expect',preview.data.plan_ref]:[])]);};
  const mcp=messages=>{
    const input=messages.map((message,i)=>JSON.stringify({jsonrpc:'2.0',id:i+1,...message})).join('\n')+'\n';
    const result=spawnSync(process.execPath,[server],{cwd:base,env,input,encoding:'utf8',timeout:30000,maxBuffer:64*1024*1024});
    if(result.status!==0)throw new Error(result.error?.message||result.stderr||'MCP failed');
    return result.stdout.trim().split('\n').map(line=>JSON.parse(line));
  };
  return {base,home,root,env,envOverrides,run,apply,mcp,cleanup(){fs.rmSync(root,{recursive:true,force:true});fs.rmSync(base,{recursive:true,force:true});}};
}

// Simulate the terminal prompt for a single reviewed apply, as in AC-D1.
export function ownerTerminalEnv(base,env){
  const preload=path.join(base,'owner-terminal.mjs');
  fs.writeFileSync(preload,[
    "import readline from 'node:readline/promises';",
    "import {syncBuiltinESMExports} from 'node:module';",
    "Object.defineProperty(process.stdin,'isTTY',{value:true});",
    "readline.createInterface=()=>({question:async()=>'yes',close(){}});",
    "syncBuiltinESMExports();"
  ].join('\n'));
  return {...env,NODE_OPTIONS:[env.NODE_OPTIONS,`--import=${pathToFileURL(preload).href}`].filter(Boolean).join(' ')};
}

export function writeSkill(dir,name,{crlf=false}={}){
  fs.mkdirSync(dir,{recursive:true});
  const text=`---\nname: ${name}\ndescription: Generated offline test skill.\n---\n# ${name}\nSafe fixture instructions.\n`;
  fs.writeFileSync(path.join(dir,'SKILL.md'),crlf?text.replaceAll('\n','\r\n'):text);
}
