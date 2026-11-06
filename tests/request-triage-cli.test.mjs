import {afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-triage-'));roots.push(root);
  const queue=path.join(root,'registry','_requests');fs.mkdirSync(queue,{recursive:true});
  fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
  fs.writeFileSync(path.join(root,'registry','harnesses.yaml'),'harnesses: {}\n');
  const recent=new Date().toISOString(),older=new Date(Date.now()-1000).toISOString(),stale=new Date(Date.now()-10*86400000).toISOString();
  for(const [id,date] of [['req-older',older],['req-newer',recent],['req-stale',stale]]){
    fs.writeFileSync(path.join(queue,`${id}.json`),JSON.stringify({id,skill:'sample-skill',action:'sync',targets:['codex'],reason:'needed',requested_by:'example-agent',status:'pending',requested_at:date}));
  }
  return {root,queue};
}
function invoke(root,...args){return spawnSync(process.execPath,[cli,'requests','dedupe',...args],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root}});}

describe('request triage consent',()=>{
  it('previews then denies only duplicate and stale requests with one JSON result',()=>{
    const {root,queue}=fixture();
    const preview=invoke(root,'--json');
    expect(preview.status).toBe(0);
    expect(JSON.parse(preview.stdout).plan).toHaveLength(2);
    expect(invoke(root).status).not.toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(queue,'req-stale.json'),'utf8')).status).toBe('pending');
    const result=invoke(root,'--yes','--json');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).actions).toHaveLength(2);
    expect(JSON.parse(fs.readFileSync(path.join(queue,'req-older.json'),'utf8')).status).toBe('denied');
    expect(JSON.parse(fs.readFileSync(path.join(queue,'req-stale.json'),'utf8')).status).toBe('denied');
    expect(JSON.parse(fs.readFileSync(path.join(queue,'req-newer.json'),'utf8')).status).toBe('pending');
  },20000);
});
