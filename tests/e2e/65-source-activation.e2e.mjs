import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {callCli,workspace} from '../contracts/fixture.mjs';
import {spawnSync} from 'node:child_process';
import {cli,writeSkill} from '../fixtures/isolated-cli.mjs';

function source(f,folder,names){
  const dir=path.join(f.base,folder);
  for(const name of names)writeSkill(path.join(dir,name),name);
  f.apply(['add',dir]);
  return dir;
}
const sourceIdOf=(f,name)=>{
  f.run(['registry','report']);
  return JSON.parse(fs.readFileSync(path.join(f.root,'registry/install-status.json'),'utf8')).skills.find(row=>row.name===name).source_id;
};
const inbox=(f,name)=>fs.existsSync(path.join(f.root,'skills/inbox/knowledge',name));

// AC3: activate --source takes exactly the Inbox roots of one Source and refuses an empty or changed scope.
it('activates exactly the Inbox roots of one Source and refuses empty or changed scopes',()=>{
  const f=workspace();
  const first=source(f,'first-collection',['src-one','src-two']);
  source(f,'other-collection',['other-one','other-two']);
  // The CLI hints name status --json as the place to read a source_id; it must match the registry projection.
  const id=callCli(f,['status']).data.skills.find(skill=>skill.name==='src-one').source_id;
  expect(id).toBe(sourceIdOf(f,'src-one'));
  const empty=callCli(f,['activate','--source','github:nobody/nothing'],1);
  expect(empty.errors[0]).toMatchObject({code:'not-found',hint:expect.stringMatching(/\S/)});
  expect(callCli(f,['activate','--source','../escape'],1).errors[0].code).toBe('invalid-arguments');

  const args=['activate','--source',id];
  const preview=callCli(f,args);
  expect(preview.plan.filter(step=>step.type==='activate').map(step=>step.target)).toEqual(['src-one','src-two']);
  writeSkill(path.join(first,'src-three'),'src-three');
  f.apply(['add',first]);
  expect(callCli(f,[...args,'--yes','--expect',preview.data.plan_ref],1).errors[0].code).toBe('plan-stale');
  expect(inbox(f,'src-one')).toBe(true);

  const current=callCli(f,args);
  const applied=callCli(f,[...args,'--yes','--expect',current.data.plan_ref]);
  expect(applied.data.items.map(item=>item.skill)).toEqual(['src-one','src-three','src-two']);
  expect(['src-one','src-two','src-three'].map(name=>inbox(f,name))).toEqual([false,false,false]);
  expect(['other-one','other-two'].map(name=>inbox(f,name))).toEqual([true,true]);
  expect(callCli(f,args,1).errors[0].code).toBe('not-found');
});

// W7: --clean-inbox names every Source it touches, one summary line each, and binds that list to the plan.
it('lists every Source that activate --clean-inbox touches',()=>{
  const f=workspace();
  source(f,'first-collection',['src-one','src-two']);
  source(f,'other-collection',['other-one']);
  const preview=callCli(f,['activate','--clean-inbox']);
  expect(preview.data.sources).toEqual([
    {source_id:sourceIdOf(f,'src-one'),source_label:'first-collection',eligible:2,blocked:0},
    {source_id:sourceIdOf(f,'other-one'),source_label:'other-collection',eligible:1,blocked:0}]);
  const text=spawnSync(process.execPath,[cli,'activate','--clean-inbox'],{cwd:f.base,env:f.env,encoding:'utf8'}).stdout;
  expect(text).toContain('SOURCE first-collection: 2 eligible, 0 blocked');
  expect(text).toContain('SOURCE other-collection: 1 eligible, 0 blocked');
});
