import {afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const workspaces=[];
afterEach(()=>{
  for(const workspace of workspaces.splice(0))fs.rmSync(workspace,{recursive:true,force:true});
});

function fixture(){
  const workspace=createWorkspaceFixture();
  workspaces.push(workspace);
  return workspace;
}
function run(workspace,...args){
  const env={...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace};
  return spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:30000,env});
}

describe('CLI cleanup regressions',()=>{
  it('audit report --yes reports the written file and exits 0',()=>{
    const workspace=fixture();
    const result=run(workspace,'audit','report','--out','out/report.html','--yes','--json');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).actions).toEqual([{type:'write',target:'out/report.html',result:'written'}]);
  },30000);

});
