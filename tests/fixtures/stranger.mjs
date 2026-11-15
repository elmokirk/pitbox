// Spawn fixtures own HOME and harness configuration paths; never inherit a workspace root.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const temps=[];

export function tempDir(prefix='pitbox-'){
  const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),prefix)));
  temps.push(dir);
  return dir;
}

export function removeTemps(){
  for(const dir of temps.splice(0))fs.rmSync(dir,{recursive:true,force:true});
}

export function homeEnv(home,baseEnv=process.env){
  const env={...baseEnv,HOME:home,USERPROFILE:home,
    CLAUDE_CONFIG_DIR:path.join(home,'.claude'),XDG_CONFIG_HOME:path.join(home,'.config')};
  delete env.PITBOX_ROOT;
  return env;
}

export function runCli(bin,cwd,args,home,baseEnv=process.env){
  const env=homeEnv(home,baseEnv);
  return spawnSync(process.execPath,[bin,...args],{cwd,encoding:'utf8',timeout:60000,env});
}

// npm is a .cmd shim on Windows, which spawnSync cannot start without a shell.
export function npm(args,options){
  return process.platform==='win32'
    ?spawnSync('cmd',['/c','npm',...args],{encoding:'utf8',windowsHide:true,...options})
    :spawnSync('npm',args,{encoding:'utf8',...options});
}
