import fs from 'node:fs';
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
    process.once('exit',()=>fs.rmSync(npmDirectory,{recursive:true,force:true}));
  }
  return npmDirectory;
}

export function runNodeCli(command,args,options={}){
  const cwd=controlledNpmDirectory();
  const env=resolveHarnessEnv(options.env||process.env);
  for(const key of Object.keys(env))if(['npm_config_prefix','npm_config_workspaces'].includes(key.toLowerCase()))delete env[key];
  env.npm_config_prefix=cwd;env.npm_config_workspaces='false';
  const invocation=nodeCliInvocation(command,command==='npx'?['--prefix',cwd,...args]:args);
  return spawnSync(invocation.file,invocation.args,{...options,env,cwd,shell:false});
}

// Installer subprocesses share the same opt-out, including offline doctor probes.
export const installerEnv=()=>({...process.env,DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1'});
