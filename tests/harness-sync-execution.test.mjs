import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));

describe('approved harness alignment',()=>{
  it('reports exactly one JSON receipt after installing only selected synthetic Skills',()=>{
    const workspace=createWorkspaceFixture();
    const tools=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-harness-runner-'));
    try{
      const npx=path.join(tools,process.platform==='win32'?'npx-cli.js':'npx');
       fs.writeFileSync(npx,"#!/usr/bin/env node\nconst fs=require('node:fs'),path=require('node:path');const args=process.argv.slice(process.argv[2]==='--prefix'?4:2);if(args[1]!=='add')process.exit(1);const name=args[args.indexOf('--skill')+1];const destination=path.join(process.env.USERPROFILE||process.env.HOME,'.agents','skills',name);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.cpSync(args[2],destination,{recursive:true});if(process.env.PITBOX_TEST_OMIT_ASSET===name)fs.rmSync(path.join(destination,'reference.md'),{force:true});\n");
      if(process.platform!=='win32')fs.chmodSync(npx,0o755);
      const env={...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace,...(process.platform==='win32'?{PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:tools}:{PATH:`${tools}${path.delimiter}${process.env.PATH}`})};
      const result=spawnSync(process.execPath,[cli,'harness','sync','--target','codex','--yes','--json'],{encoding:'utf8',env,timeout:30000});
      expect(result.status,result.stdout+result.stderr).toBe(0);
      const receipt=JSON.parse(result.stdout);
      expect(receipt.actions.map(action=>action.target).sort()).toEqual(['sample-helper','sample-skill']);
      expect(receipt.errors).toEqual([]);
      const installed=path.join(workspace,'.agents','skills','sample-skill','SKILL.md');
      expect(fs.existsSync(installed)).toBe(true);
      expect(fs.existsSync(path.join(workspace,'.agents','skills','sample-helper','SKILL.md'))).toBe(true);
      const direct=(...args)=>spawnSync(process.execPath,[cli,'sync','sample-skill','--target','codex',...args],{encoding:'utf8',env,timeout:10000});
      const unchanged=direct('--yes','--json');
      expect(unchanged.status).toBe(0);
      expect(JSON.parse(unchanged.stdout).actions).toEqual([]);
      fs.appendFileSync(installed,'\nA local edit the next sync must not replace.\n');
      const preview=direct('--json');
      expect(JSON.parse(preview.stdout).plan[0].type).toBe('skip');
      const blocked=direct('--yes','--json');
       expect(blocked.status).not.toBe(0);
       expect(fs.readFileSync(installed,'utf8')).toContain('A local edit the next sync must not replace.');
       const helper=path.join(workspace,'.agents','skills','sample-helper');
       fs.rmSync(helper,{recursive:true,force:true});
       fs.writeFileSync(path.join(workspace,'skills','active','meta','sample-helper','reference.md'),'required reference');
       const incomplete=spawnSync(process.execPath,[cli,'sync','sample-helper','--target','codex','--yes','--json'],{encoding:'utf8',env:{...env,PITBOX_TEST_OMIT_ASSET:'sample-helper'},timeout:10000});
       expect(incomplete.status).not.toBe(0);
       expect(JSON.parse(incomplete.stdout).errors[0].message).toContain('did not copy the reviewed bytes');
       // A failed install leaves no partial copy behind (plan 0.1.1 B1).
       expect(fs.existsSync(path.join(helper,'SKILL.md'))).toBe(false);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(tools,{recursive:true,force:true});}
  },30000);
});
