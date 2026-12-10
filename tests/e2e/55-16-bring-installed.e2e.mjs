import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {hashTree} from '../../scripts/lib/hashing.mjs';
import {readOperations} from '../../scripts/lib/operations.mjs';
import {cli,isolatedCli} from '../fixtures/isolated-cli.mjs';
import {createWorkspaceFixture} from '../fixtures/workspace.mjs';
import {verifyBringInstalled} from '../fixtures/verify-bring-installed.mjs';

it('reviews and records every installed Skill from a fresh home', verifyBringInstalled, 180000);

it('explains an empty agent home without writing to it or to the workspace',()=>{
  const fixture=isolatedCli();
  try{
    fs.renameSync(createWorkspaceFixture(fixture.base),fixture.root);
    const before=hashTree(fixture.root);
    const result=spawnSync(process.execPath,[cli,'adopt','--all','--yes'],{cwd:fixture.root,env:fixture.env,encoding:'utf8',timeout:15000});
    expect(result.status,result.stderr).toBe(0);
    expect(result.stdout).toContain('No installed ungoverned Skills found in your agents.');
    expect(fixture.run(['adopt','--all','--yes'])).toMatchObject({ok:true,actions:[],data:{adoptable:0,skipped:[],remaining:0}});
    expect(readOperations(fixture.root)).toMatchObject({current_operation:null,last_operation:null});
    expect(hashTree(fixture.root)).toBe(before);
    expect(fs.readdirSync(fixture.home)).toEqual([]);
  }finally{fixture.cleanup();}
},30000);
