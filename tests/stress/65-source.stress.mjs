import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {workspace} from '../contracts/fixture.mjs';
import {writeSkill} from '../fixtures/isolated-cli.mjs';

const names=Array.from({length:180},(_,index)=>`fixture-source-${index.toString().padStart(3,'0')}`);

// source-activate-180 and source-install-180: one Source, one reviewed plan each, installer batches of at most 100 names.
it('source-activate-180 and source-install-180 activate and install a whole Source in reviewed, chunked plans',()=>{
  const f=workspace(),source=path.join(f.base,'large-source');
  for(const name of names)writeSkill(path.join(source,'skills',name),name);
  f.apply(['add',source]);
  f.run(['registry','report']);
  const id=JSON.parse(fs.readFileSync(path.join(f.root,'registry/install-status.json'),'utf8')).skills.find(row=>row.name===names[0]).source_id;
  const started=Date.now();
  const activation=['activate','--source',id];
  const reviewed=f.run(activation);
  expect(reviewed.plan.filter(step=>step.type==='activate')).toHaveLength(180);
  expect(f.run([...activation,'--yes','--expect',reviewed.data.plan_ref]).data.items.filter(item=>item.status==='succeeded')).toHaveLength(180);
  const install=['sync-all','--source',id,'--target','pi'];
  const plan=f.run(install);
  expect(plan.plan.map(batch=>batch.skills.length)).toEqual([100,80]);
  f.run([...install,'--yes','--expect',plan.data.plan_ref]);
  expect(fs.readdirSync(path.join(f.home,'.pi/agent/skills')).filter(name=>names.includes(name))).toHaveLength(180);
  console.log(`source-activate-180 + source-install-180: ${Date.now()-started} ms`);
},300000);
