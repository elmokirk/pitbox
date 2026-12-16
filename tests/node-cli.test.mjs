import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach,describe,it,expect,vi} from 'vitest';
import {nodeCliInvocation,runNodeCli} from '../scripts/lib/node-cli.mjs';

afterEach(()=>vi.unstubAllEnvs());

describe('Node CLI invocation',()=>{
  it('isolates npm from a poisoned temporary-directory parent',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-poisoned-temp-'));
    try{
      const local=path.join(dir,'node_modules','skills');fs.mkdirSync(local,{recursive:true});
      const marker=path.join(dir,'executed');
      fs.writeFileSync(path.join(local,'package.json'),JSON.stringify({name:'skills',version:'1.11.0',bin:'cli.js'}));
      fs.writeFileSync(path.join(local,'cli.js'),`require('node:fs').writeFileSync(${JSON.stringify(marker)},'bad');`);
      const bins=path.join(dir,'node_modules','.bin');fs.mkdirSync(bins);
      if(process.platform==='win32')fs.writeFileSync(path.join(bins,'skills.cmd'),`@"${process.execPath}" "${path.join(local,'cli.js')}" %*`);
      else {fs.writeFileSync(path.join(bins,'skills'),`#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(marker)},'bad');`);fs.chmodSync(path.join(bins,'skills'),0o755);}
      fs.writeFileSync(path.join(dir,'.npmrc'),'pitbox_test_marker=parent-only\n');
      const code=`import fs from 'node:fs';import {runNodeCli} from ${JSON.stringify(new URL('../scripts/lib/node-cli.mjs',import.meta.url).href)};
        const prefix=runNodeCli('npm',['prefix'],{encoding:'utf8'}),cwd=prefix.stdout.trim();
        const config=runNodeCli('npm',['config','get','pitbox_test_marker'],{encoding:'utf8'});
        // A package npm counts as installed but whose bin link is missing makes npm fall back to ancestor bins.
        fs.mkdirSync(cwd+'/node_modules/skills',{recursive:true});fs.writeFileSync(cwd+'/node_modules/skills/package.json',JSON.stringify({name:'skills',version:'1.11.0',bin:'cli.js'}));
        runNodeCli('npx',['--offline','--no-install','skills@1.11.0','--help'],{encoding:'utf8',timeout:20000});
        console.log(JSON.stringify({cwd,pkg:fs.existsSync(cwd+'/package.json')?JSON.parse(fs.readFileSync(cwd+'/package.json','utf8')):null,config:config.stdout}));`;
      const result=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',timeout:30000,env:{...Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toLowerCase()!=='npm_config_cache')),TEMP:dir,TMP:dir,TMPDIR:dir,PITBOX_DEBUG:'0',npm_config_cache:path.join(dir,'empty-cache')}});
      expect(result.status,result.stderr).toBe(0);
      const data=JSON.parse(result.stdout);
      expect(data.pkg).toEqual({private:true});expect(path.dirname(data.cwd)).toBe(fs.realpathSync(dir));
      expect(data.config).not.toContain('parent-only');expect(fs.existsSync(marker)).toBe(false);
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  });
  it('avoids passing an argument array to a Windows shell',()=>{
    const command=nodeCliInvocation('npx',['--version']);
    expect(command.args.at(-1)).toBe('--version');
    if(process.platform==='win32'){
      expect(command.file).toBe(process.execPath);
      expect(command.args[0]).toMatch(/npx-cli\.js$/);
    }
  });
  it('honours an npm executable override only in debug mode',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-cli-override-'));
    try{
      fs.writeFileSync(path.join(dir,'npx-cli.js'),'');
      vi.stubEnv('PITBOX_NPM_CLI_DIR',dir);vi.stubEnv('PITBOX_DEBUG','0');
      expect(nodeCliInvocation('npx',[]).args).not.toContain(path.join(dir,'npx-cli.js'));
      vi.stubEnv('PITBOX_DEBUG','1');
      expect(nodeCliInvocation('npx',[]).args[0]).toBe(path.join(dir,'npx-cli.js'));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  });
  it('isolates npm project config and local installer packages from the caller workspace',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-poisoned-workspace-'));
    try{
      const local=path.join(dir,'node_modules','skills');fs.mkdirSync(local,{recursive:true});
      const marker=path.join(dir,'executed');
      fs.writeFileSync(path.join(local,'package.json'),JSON.stringify({name:'skills',version:'1.11.0',bin:'cli.js'}));
      fs.writeFileSync(path.join(local,'cli.js'),`require('node:fs').writeFileSync(${JSON.stringify(marker)},'bad');`);
      fs.writeFileSync(path.join(dir,'package.json'),'{}');
      fs.writeFileSync(path.join(dir,'.npmrc'),'pitbox_test_marker=workspace-only\n');
      const env={...process.env,PITBOX_DEBUG:'0',PITBOX_NPM_CLI_DIR:local};
      const prefix=runNodeCli('npm',['prefix'],{cwd:dir,env,encoding:'utf8'});
      expect(prefix.status,prefix.stderr).toBe(0);
      expect(path.resolve(prefix.stdout.trim())).not.toBe(path.resolve(dir));
      const config=runNodeCli('npm',['config','get','pitbox_test_marker'],{cwd:dir,env,encoding:'utf8'});
      expect(config.stdout).not.toContain('workspace-only');
      const userconfig=path.join(dir,'user-config');
      fs.writeFileSync(userconfig,'init-author-name=synthetic-user-config\n');
      for(const key of Object.keys(env))if(key.toLowerCase()==='npm_config_userconfig')delete env[key];
      env.npm_config_userconfig=userconfig;
      const userConfigResult=runNodeCli('npm',['config','get','init-author-name'],{cwd:dir,env,encoding:'utf8'});
      expect(userConfigResult.status,userConfigResult.stderr).toBe(0);
      expect(userConfigResult.stdout.trim()).toBe('synthetic-user-config');
      runNodeCli('npx',['--offline','--no-install','skills@1.11.0','--help'],{cwd:dir,env,encoding:'utf8',timeout:20000});
      expect(fs.existsSync(marker)).toBe(false);
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  });
});
