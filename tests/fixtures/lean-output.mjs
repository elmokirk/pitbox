import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {cli,writeSkill} from './isolated-cli.mjs';

export function invoke(f,args,env=f.env){
  return spawnSync(process.execPath,[cli,...args],{cwd:f.base,env,encoding:'utf8',timeout:60000});
}

export function remoteSkill(f,{withoutSkill=false}={}){
  const repo=path.join(f.base,'upstream'),trace=path.join(f.base,'git-trace');
  if(withoutSkill){
    fs.mkdirSync(repo);
    fs.writeFileSync(path.join(repo,'README.md'),'# Synthetic repository\n');
  }else{
    writeSkill(repo,'lean-fixture');
    fs.writeFileSync(path.join(repo,'setup.sh'),'echo fixture\n');
  }
  const git=(...args)=>{
    const result=spawnSync('git',args,{cwd:repo,env:f.env,encoding:'utf8'});
    if(result.status!==0)throw new Error(result.stderr||result.error?.message);
  };
  git('init','-q');
  git('add','.');
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Fixture');
  Object.assign(f.env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(repo).href}.insteadOf`,
    GIT_CONFIG_VALUE_0:'https://github.com/example/lean-fixture',GIT_ALLOW_PROTOCOL:'file',GIT_TRACE:trace});
  return {repo,trace,args:['add','example/lean-fixture','--skill','lean-fixture','--install','claude-code']};
}
