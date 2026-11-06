// No test-runner dependency: CI exercises the production CLI on Node 20.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-runtime-'));
const run=args=>{
  const reply=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:root,env:{...process.env,HOME:root,USERPROFILE:root,PITBOX_ROOT:''},encoding:'utf8'});
  assert.equal(reply.status,0,reply.stdout+reply.stderr);
  return JSON.parse(reply.stdout);
};
try{
  assert.equal(run(['version']).data.version,'0.1.0');
  assert.ok(run(['help']).data.sections.length);
  assert.equal(run(['init']).data.path,path.join(root,'pitbox'));
  assert.equal(fs.existsSync(path.join(root,'pitbox')),false);
  assert.equal(run(['init','--yes']).ok,true);
  assert.equal(run(['validate']).ok,true);
  assert.equal(run(['registry','check']).ok,true);
  assert.equal(run(['status']).data.skills[0].name,'pitbox');
  assert.equal(run(['search','pitbox']).ok,true);
  assert.equal(run(['sync','pitbox','--target','codex']).ok,true);
  console.log(`Runtime smoke: 9 checks passed on Node ${process.versions.node}`);
}finally{fs.rmSync(root,{recursive:true,force:true});}
