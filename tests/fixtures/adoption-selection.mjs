import {expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {cli,isolatedCli,writeSkill} from './isolated-cli.mjs';
import {createWorkspaceFixture} from './workspace.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';

export function adoptionSelectionFixture(){
  const f=isolatedCli(),seed=createWorkspaceFixture();
  try{fs.cpSync(seed,f.root,{recursive:true});}
  finally{fs.rmSync(seed,{recursive:true,force:true});}
  const install=(name,{folder=name,harness='.agents',member}={})=>{
    const dir=path.join(f.home,harness,'skills',folder);writeSkill(dir,name);
    if(member)writeSkill(path.join(dir,'members',member),member);
    return dir;
  };
  const attempt=args=>{
    const result=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:15000});
    expect(result.error).toBeUndefined();return {...result,data:JSON.parse(result.stdout)};
  };
  return {...f,install,attempt};
}

// The same offline user journey is exercised by the E2E and small stress lane.
export function selectedAdoptionJourney(f,{count=2}={}){
  for(let i=0;i<count;i++)f.install(`selected-${i}`);
  const preferred=path.join(f.home,'.agents/skills/selected-0');
  const alternate=f.install('selected-0',{harness:'.claude',folder:'different-folder-name'});
  fs.writeFileSync(path.join(preferred,'notes.txt'),'Explicitly reviewed copy\n');
  fs.writeFileSync(path.join(alternate,'notes.txt'),'Excluded divergent copy\n');
  f.install('conflicting-bundle',{member:'sample-helper'});
  const invalid=f.install('invalid-unit');fs.writeFileSync(path.join(invalid,'SKILL.md'),'---\nname: invalid-unit\n---\n');
  const oversized='x'.repeat(129);
  f.install(oversized,{folder:'oversized-root'});
  const bundle=f.install('oversized-member-bundle');
  writeSkill(path.join(bundle,'members','short-folder'),oversized);
  const before=hashTree(f.home),canonical=hashTree(path.join(f.root,'skills/active'));
  const catalog=f.run(['adopt','--all','--catalog']).data;
  expect(catalog.complete).toBe(true);expect(catalog.units).toHaveLength(count+4);
  for(const name of [oversized,'oversized-member-bundle']){
    const source=catalog.units.find(unit=>unit.name===name).sources[0];
    expect(source.source_id).toBeNull();expect(source.errors).toContainEqual(expect.objectContaining({code:'invalid-name'}));
  }
  const ids=Array.from({length:count},(_,i)=>catalog.units.find(unit=>unit.name===`selected-${i}`).sources.find(source=>i!==0||source.path===preferred).source_id).join(',');
  const args=['adopt','--all','--sources',ids,'--strict','--require-plan'];
  const preview=f.run(args);
  expect(preview.actions).toEqual([]);expect(preview.data).toMatchObject({selected:count,deferred:4});
  expect(preview.plan.filter(item=>item.type==='adopt')).toHaveLength(count);
  expect(fs.existsSync(path.join(f.root,'skills/in-progress/knowledge/selected-0'))).toBe(false);
  const receipt=f.run([...args,'--yes','--expect',preview.data.plan_ref]);
  expect(receipt.data).toMatchObject({selected:count,adopted:count,deferred:4,remaining:0});
  expect(receipt.actions).toHaveLength(count);
  for(let i=0;i<count;i++)expect(fs.existsSync(path.join(f.root,`skills/in-progress/knowledge/selected-${i}/SKILL.md`))).toBe(true);
  expect(fs.readFileSync(path.join(f.root,'skills/in-progress/knowledge/selected-0/notes.txt'),'utf8')).toBe('Explicitly reviewed copy\n');
  expect(hashTree(f.home)).toBe(before);expect(hashTree(path.join(f.root,'skills/active'))).toBe(canonical);
  expect(f.attempt([...args,'--yes','--expect',preview.data.plan_ref]).status).toBe(1);
  expect(f.run(['validate']).errors).toEqual([]);expect(f.run(['registry','check']).errors).toEqual([]);
}

export function catalogContentJourney(f,{count=2}={}){
  for(let i=0;i<count;i++){
    const name=`catalog-${i}`,a=f.install(name),b=f.install(name,{harness:'.claude'});
    const text=fs.readFileSync(path.join(a,'SKILL.md'),'utf8').replaceAll('\r\n','\n');
    fs.writeFileSync(path.join(a,'SKILL.md'),text);
    fs.writeFileSync(path.join(b,'SKILL.md'),i%2?text:text.replaceAll('\n','\r\n'));
    if(i%4===3){
      const lines=i%8===3?2000:3;
      fs.writeFileSync(path.join(a,'notes.txt'),('original line\n').repeat(lines));
      fs.writeFileSync(path.join(b,'notes.txt'),('conflict line\n').repeat(lines));
    }
    fs.utimesSync(path.join(a,'SKILL.md'),1,1);
  }
  const catalog=f.run(['adopt','--all','--catalog']).data;
  expect(catalog.units).toHaveLength(count);
  for(const unit of catalog.units){
    if(Number(unit.name.split('-').at(-1))%4===3){expect(unit.state).toBe('content-differs');expect(unit.changed_files.length).toBeGreaterThan(0);continue;}
    expect(unit.divergent).toBe(false);
    expect(['identical','line-endings-only']).toContain(unit.state);
    expect(unit.changed_files).toEqual([]);
  }
  const copies=catalog.units[0].sources;
  fs.appendFileSync(path.join(copies[1].path,'SKILL.md'),'first addition\nsecond addition\n');
  const changed=f.run(['adopt','--all','--catalog']).data.units[0];
  expect(changed.difference).toContain('Copy 2 changes SKILL.md (+2/-0 lines)');
  return catalog;
}
