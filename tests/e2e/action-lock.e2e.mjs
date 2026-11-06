import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {cli,isolatedCli} from '../fixtures/isolated-cli.mjs';

it.each([true,false])('held workspace lock explains age, owner and safe retry (known owner: %s)',known=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const args=['deactivate','pitbox'],preview=f.run(args);
    const manifest=path.join(f.root,'skills/active/meta/pitbox/skill.yaml'),before=fs.readFileSync(manifest,'utf8');
    const file=path.join(f.root,'private/local/ui-actions.lock');
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify({pid:process.pid,...(known?{command:'registry build'}:{})}));
    const started=new Date(Date.now()-2000);fs.utimesSync(file,started,started);
    const result=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Another Pitbox action is running \(started \d+s ago/);
    expect(result.stderr.includes('by registry build')).toBe(known);
    expect(result.stderr).toContain('Wait for it to finish and retry. If no Pitbox command is running, the lock clears itself after 5 minutes.');
    expect(result.stderr).not.toContain('ui-actions.lock');
    expect(fs.readFileSync(manifest,'utf8')).toBe(before);
  }finally{f.cleanup();}
},30000);

it('interrupted recovery refuses apply with guarded manual recovery and unchanged workspace bytes',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const args=['deactivate','pitbox'],preview=f.run(args);
    const file=path.join(f.root,'private/local/ui-actions.lock');
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify({pid:2147483647,command:'edit'}));
    fs.writeFileSync(file+'.recovery','');
    const old=new Date(Date.now()-600000);
    for(const target of [file,file+'.recovery'])fs.utimesSync(target,old,old);
    const snapshot=dir=>Object.fromEntries(fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
      const target=path.join(dir,entry.name);
      return entry.isDirectory()?Object.entries(snapshot(target)):[[path.relative(f.root,target),fs.readFileSync(target).toString('base64')]];
    }));
    const before=snapshot(f.root);
    const result=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref,'--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(result.status).toBe(1);
    const message=JSON.parse(result.stdout).errors[0].message;
    expect(message).toContain('lock recovery busy');
    expect(message).toContain('no Pitbox process is running');
    expect(message).toContain('older than a minute');
    expect(message).toContain('delete that file');
    expect(message).not.toContain('clears itself');
    expect(snapshot(f.root)).toEqual(before);
  }finally{f.cleanup();}
},30000);

it('lock acquisition I/O refusal explains access repair instead of another writer',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const args=['deactivate','pitbox'],preview=f.run(args);
    const manifest=path.join(f.root,'skills/active/meta/pitbox/skill.yaml'),before=fs.readFileSync(manifest,'utf8');
    // A non-directory parent produces a portable acquisition failure without changing permissions.
    const local=path.join(f.root,'private/local');
    fs.rmSync(local,{recursive:true,force:true});fs.writeFileSync(local,'Preserve this obstruction');
    const result=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref,'--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(result.status).toBe(1);
    const message=JSON.parse(result.stdout).errors[0].message;
    expect(message).toContain('Could not acquire the Pitbox action lock');
    expect(message).toContain('Check workspace access and permissions');
    expect(message).not.toContain('Another Pitbox action');
    expect(fs.readFileSync(manifest,'utf8')).toBe(before);
    expect(fs.readFileSync(local,'utf8')).toBe('Preserve this obstruction');
  }finally{f.cleanup();}
},30000);
