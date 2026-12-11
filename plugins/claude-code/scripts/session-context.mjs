import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

function installedRuntime(){
  if(process.env.PITBOX_PACKAGE)return pathToFileURL(path.resolve(process.env.PITBOX_PACKAGE,'scripts/lib/plugin-tools.mjs'));
  const checkout=new URL('../../../scripts/lib/plugin-tools.mjs',import.meta.url);
  if(fs.existsSync(checkout))return checkout;
  const bin=path.dirname(process.execPath);
  const npm=[process.env.npm_execpath,path.join(bin,'node_modules/npm/bin/npm-cli.js'),path.join(bin,'../lib/node_modules/npm/bin/npm-cli.js')]
    .find(file=>file?.endsWith('npm-cli.js')&&fs.existsSync(file));
  if(!npm)return null;
  const result=spawnSync(process.execPath,[npm,'root','-g'],{encoding:'utf8',timeout:10000,windowsHide:true});
  if(result.status===0)return pathToFileURL(path.join(result.stdout.trim(),'@pitbox','cli','scripts/lib/plugin-tools.mjs'));
  return null;
}

try{
  const runtime=installedRuntime();
  if(runtime){
    const {sessionReminder,REGISTRY_REMINDER}=await import(runtime.href);
    const text=process.stdin.isTTY?'':fs.readFileSync(0,'utf8');
    const cwd=text.trim()?JSON.parse(text)?.cwd:undefined;
    if(sessionReminder(typeof cwd==='string'&&path.isAbsolute(cwd)?cwd:undefined))console.log(REGISTRY_REMINDER);
  }
}catch{}
