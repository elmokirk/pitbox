import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';

it('keeps the multi-Skill file limit and offers a narrow selector that succeeds without staging',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'many-skills');
    // Rootless Sources stage flat, so the limit applies per Skill, never to the whole Source.
    for(const [name,files] of [['first-skill',501],['second-skill',1001]]){
      const dir=path.join(source,name);writeSkill(dir,name);
      for(let i=0;i<files;i++)fs.writeFileSync(path.join(dir,'file-'+i+'.txt'),'safe');
    }
    const before=fs.readFileSync(path.join(f.root,'registry/skills.yaml'));
    const failed=spawnSync(process.execPath,[cli,'add',source],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000});
    const output=failed.stdout+failed.stderr;
    expect(failed.status).toBe(1);
    expect(output).toContain('file limit (1001) exceeded');
    expect(output).toContain('--skill <name>');expect(output).toContain('folder URL');
    const selected=f.run(['add',source,'--skill','first-skill','--rename','selected-tool']);
    expect(selected.plan).toContainEqual(expect.objectContaining({type:'stage',target:'selected-tool'}));
    expect(fs.readFileSync(path.join(f.root,'registry/skills.yaml'))).toEqual(before);
    expect(fs.readdirSync(path.join(f.root,'skills/inbox'),{recursive:true,withFileTypes:true}).filter(entry=>!entry.isDirectory()&&entry.name!=='.gitkeep')).toEqual([]);
  }finally{f.cleanup();}
},60000);

it.each([false,true])('collapses byte-identical selected copies before rename and applies the reviewed candidate (json: %s)',json=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'duplicates');
    for(const folder of ['one','two'])writeSkill(path.join(source,folder),'dupe');
    const args=['add',source,'--skill','dupe','--rename','selected-dupe'];
    let applied;
    if(json){
      const preview=f.run(args);
      expect(preview.plan.filter(item=>item.type==='stage').map(item=>item.target)).toEqual(['selected-dupe']);
      applied=f.run([...args,'--yes','--expect',preview.data.plan_ref]);
      expect(applied.actions.filter(item=>item.type==='stage').map(item=>item.target)).toEqual(['selected-dupe']);
    }else{
      const preview=spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8'});
      expect(preview.status,preview.stdout+preview.stderr).toBe(0);
      expect(preview.stdout).not.toContain('Library candidate');
      const next=preview.stdout.match(/^Next: pitbox (.+)$/m)?.[1];
      expect(next,preview.stdout).toBeTruthy();
      const tokens=[...next.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map(m=>m[1]??m[2]??m[3]);
      applied=spawnSync(process.execPath,[cli,...tokens],{cwd:f.base,env:f.env,encoding:'utf8'});
      expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    }
    const dir=path.join(f.root,'skills/inbox/knowledge/selected-dupe');
    expect(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8')).toContain('name: selected-dupe');
    expect(fs.existsSync(path.join(f.root,'skills/inbox/knowledge/dupe'))).toBe(false);
    const collision=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(collision.status).toBe(1);
    expect(JSON.parse(collision.stdout).errors[0].code).toBe('all-collided');
  }finally{f.cleanup();}
},30000);

it.each([false,true])('refuses selected copies with differing companion bytes and names folder choices (json: %s)',json=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'duplicates');
    for(const folder of ['one','two']){
      writeSkill(path.join(source,folder),'dupe');
      fs.writeFileSync(path.join(source,folder,'notes.txt'),folder);
    }
    const before=fs.readFileSync(path.join(f.root,'registry/skills.yaml'));
    const result=spawnSync(process.execPath,[cli,'add',source,'--skill','dupe','--rename','chosen-dupe',...(json?['--json']:[])],{cwd:f.base,env:f.env,encoding:'utf8'});
    expect(result.status).toBe(1);
    const message=json?JSON.parse(result.stdout).errors[0].message:result.stderr;
    expect(message).toContain('different copies');
    expect(message).toContain('one');expect(message).toContain('two');
    expect(message).toContain('folder');
    expect(result.stdout).not.toContain('Next:');
    expect(fs.readFileSync(path.join(f.root,'registry/skills.yaml'))).toEqual(before);
    const selected=f.apply(['add',path.join(source,'two'),'--rename','chosen-dupe']);
    expect(selected.actions[0].target).toBe('chosen-dupe');
  }finally{f.cleanup();}
},30000);
