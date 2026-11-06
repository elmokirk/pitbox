import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {cli,isolatedCli} from './fixtures/isolated-cli.mjs';
import {applyPack,packPlan} from '../scripts/lib/packs.mjs';

it('unchanged normalized Pack updates offer no apply and write neither Pack nor operation receipt',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    f.apply(['pack','create','same-pack','--members','pitbox,missing-tool','--description','Review notes']);
    const file=path.join(f.root,'registry/packs.yaml'),ops=path.join(f.root,'registry/operations.jsonl');
    const before=fs.readFileSync(file),mtime=fs.statSync(file).mtimeMs,receipt=fs.readFileSync(ops);
    for(const json of [false,true])for(const yes of [false,true]){
      const args=['pack','update','same-pack','--members',' missing-tool , pitbox ','--description','Review notes',...(yes?['--yes']:[]),...(json?['--json']:[])];
      const result=spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8'});
      expect(result.status,result.stdout+result.stderr).toBe(0);
      expect(result.stdout).toContain('unchanged');
      expect(result.stdout).not.toContain('Next:');
      if(json){const body=JSON.parse(result.stdout);expect(body.actions).toEqual([]);expect(body.plan).toEqual([]);expect(body.data.changed).toBe(false);}
      expect(fs.readFileSync(file)).toEqual(before);expect(fs.statSync(file).mtimeMs).toBe(mtime);
      expect(fs.readFileSync(ops)).toEqual(receipt);
    }
    const input={members:['missing-tool','pitbox'],description:'Review notes'};
    const plan=packPlan(f.root,'update','same-pack',input);
    expect(applyPack(f.root,'update','same-pack',input,[],plan.plan_ref).changed).toBe(false);
    expect(fs.statSync(file).mtimeMs).toBe(mtime);expect(fs.readFileSync(file)).toEqual(before);
    const changed=f.apply(['pack','update','same-pack','--members','pitbox,missing-tool','--description','New description']);
    expect(changed.actions).toContainEqual(expect.objectContaining({type:'pack-update'}));
    expect(f.run(['pack','show','same-pack']).data.pack.description).toBe('New description');
  }finally{f.cleanup();}
},30000);

it.each(['create','update'])('explains missing members for pack %s with an example',sub=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const result=spawnSync(process.execPath,[cli,'pack',sub,'sample-pack'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe('--members is required: provide comma-separated skill names.\nTIP: Example: pitbox pack '+sub+' sample-pack --members your-skill,another-skill');
    expect(result.stdout).not.toContain('\u001b');
  }finally{f.cleanup();}
});
