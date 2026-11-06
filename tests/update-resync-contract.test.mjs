import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));

describe('update output mode does not decide whether harness copies refresh',()=>{
  it('re-syncs an installed universal copy unless --no-sync is explicit',()=>{
    const workspaces=[createWorkspaceFixture(),createWorkspaceFixture()];
    const sourceRoot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-update-resync-'));
    try{
      const source=path.join(sourceRoot,'sample-skill');
      fs.cpSync(path.join(workspaces[0],'skills','active','meta','sample-skill'),source,{recursive:true});
      fs.appendFileSync(path.join(source,'SKILL.md'),'\nUpdated instructions from a local source.\n');
      const bin=path.join(sourceRoot,'fake-bin');fs.mkdirSync(bin);
      const npx=path.join(bin,process.platform==='win32'?'npx-cli.js':'npx');
      fs.writeFileSync(npx,"#!/usr/bin/env node\nconst fs=require('node:fs'),path=require('node:path');const args=process.argv.slice(process.argv[2]==='--prefix'?4:2);if(args[1]!=='add')process.exit(1);const name=args[args.indexOf('--skill')+1];const target=path.join(process.env.USERPROFILE||process.env.HOME,'.agents','skills',name);fs.rmSync(target,{recursive:true,force:true});fs.cpSync(args[2],target,{recursive:true});\n");
      if(process.platform!=='win32')fs.chmodSync(npx,0o755);
      for(const [index,workspace] of workspaces.entries()){
        const installed=path.join(workspace,'.agents','skills','sample-skill');fs.mkdirSync(installed,{recursive:true});
        fs.copyFileSync(path.join(workspace,'skills','active','meta','sample-skill','SKILL.md'),path.join(installed,'SKILL.md'));
        const env={...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace,...(process.platform==='win32'?{PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin}:{PATH:`${bin}${path.delimiter}${process.env.PATH}`})};
        const preview=spawnSync(process.execPath,[cli,'update','sample-skill','--from',source,'--json',...(index?['--no-sync']:[])],{encoding:'utf8',env});
        expect(JSON.parse(preview.stdout).plan[0].resync_targets).toEqual(index?[]:['codex','opencode']);
        const applied=spawnSync(process.execPath,[cli,'update','sample-skill','--from',source,'--yes','--json',...(index?['--no-sync']:[])],{encoding:'utf8',env,timeout:30000});
        expect(applied.status,applied.stdout+applied.stderr).toBe(0);
        expect(JSON.parse(applied.stdout).actions[0].result).toBe('updated');
        const backups=JSON.parse(applied.stdout).data.backups;
        expect(backups).toHaveLength(index?0:1);
        if(!index)expect(fs.readFileSync(path.join(workspace,backups[0].backup_dir,'SKILL.md'),'utf8')).not.toContain('Updated instructions from a local source.');
        const installedBody=fs.readFileSync(path.join(installed,'SKILL.md'),'utf8');
        expect(installedBody.includes('Updated instructions from a local source.')).toBe(!index);
      }
    }finally{for(const workspace of workspaces)fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(sourceRoot,{recursive:true,force:true});}
  },45000);
});
