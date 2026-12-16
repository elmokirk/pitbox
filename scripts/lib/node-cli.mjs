import fs from 'node:fs';
import {removePath} from './fs-safe.mjs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {resolveHarnessEnv} from './harness-env.mjs';

export function nodeCliInvocation(command,args){
  const override=process.env.PITBOX_DEBUG==='1'?process.env.PITBOX_NPM_CLI_DIR:null;
  if(process.platform!=='win32'&&!override)return {file:command,args};
  const base=override||path.join(path.dirname(process.execPath),'node_modules','npm','bin');
  const script=path.join(base,command==='npx'?'npx-cli.js':'npm-cli.js');
  if(!fs.existsSync(script))throw new Error(`Node/npm CLI not found: ${script}. Install npm alongside Node (trusted debug overrides require PITBOX_DEBUG=1).`);
  return {file:process.execPath,args:[script,...args]};
}

// npm must never discover workspace or parent node_modules and project .npmrc files.
// Keep the user's npm config and cache; only the project context is isolated.
let npmDirectory;
function controlledNpmDirectory(){
  if(!npmDirectory){
    npmDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-npm-'));
    fs.writeFileSync(path.join(npmDirectory,'package.json'),JSON.stringify({private:true}));
    process.once('exit',()=>removePath(npmDirectory,{recursive:true,force:true}));
  }
  return npmDirectory;
}

// npm puts node_modules/.bin of every ancestor of cwd on PATH after the npx bins. If the pinned
// package lacks its bin link, a planted ancestor bin would run. A local stub that fails wins first.
function guardPinnedBin(cwd,args){
  const pinned=/^(?:@[\w.-]+\/)?(\w[\w.-]*)@[^/\\]+$/,name=args.find(arg=>pinned.test(arg))?.match(pinned)[1];
  if(!name)return;
  const bin=path.join(cwd,'node_modules','.bin');fs.mkdirSync(bin,{recursive:true});
  const message=`pitbox: npm found ${name} without its executable; refusing to run another one from PATH.`;
  if(process.platform==='win32')fs.writeFileSync(path.join(bin,`${name}.cmd`),`@echo ${message} 1>&2\r\n@exit /b 1\r\n`);
  else fs.writeFileSync(path.join(bin,name),`#!/bin/sh\necho '${message}' >&2\nexit 1\n`,{mode:0o755});
}

export function runNodeCli(command,args,options={}){
  const cwd=controlledNpmDirectory();
  if(command==='npx')guardPinnedBin(cwd,args);
  const env=resolveHarnessEnv(options.env||process.env);
  for(const key of Object.keys(env))if(['npm_config_prefix','npm_config_workspaces'].includes(key.toLowerCase()))delete env[key];
  env.npm_config_prefix=cwd;env.npm_config_workspaces='false';
  const invocation=nodeCliInvocation(command,command==='npx'?['--prefix',cwd,...args]:args);
  return spawnSync(invocation.file,invocation.args,{...options,env,cwd,shell:false});
}

// Installer subprocesses share the same opt-out, including offline doctor probes.
export const installerEnv=()=>({...process.env,DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1'});
