// stress row pack-publish-100: a 100-member Pack publishes once, then one changed Skill republishes as one commit.
import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {callCli,workspace} from '../contracts/fixture.mjs';
import {writeSkill} from '../fixtures/isolated-cli.mjs';
import {fakeGh} from '../fixtures/fake-gh.mjs';

it('publishes a 100-member Pack and republishes only the changed files',()=>{
  const f=workspace(),{log}=fakeGh(f),source=path.join(f.base,'team-skills');
  const names=Array.from({length:100},(_,i)=>`team-tool-${String(i).padStart(3,'0')}`);
  for(const name of names)writeSkill(path.join(source,'skills',name),name);
  f.apply(['add',source,'--category','meta']);
  f.apply(['activate','--clean-inbox']);
  f.apply(['provenance','set','--all','--layer','internal','--handle','example-team','--publication','eligible']);
  f.apply(['pack','create','team-tools','--members',names.join(',')]);
  const args=['pack','publish','team-tools','--repo','example/team-tools'],started=Date.now();
  const first=callCli(f,args);
  expect(first.data.members).toHaveLength(100);
  const created=callCli(f,[...args,'--yes','--expect',first.data.plan_ref]);
  fs.appendFileSync(path.join(f.root,'skills/active/meta',names[42],'SKILL.md'),'\nRevised.\n');
  const second=callCli(f,args);
  expect(second.data.changes).toEqual({added:[],removed:[],changed:['skillpack.yaml',`skills/${names[42]}/SKILL.md`]});
  const pushed=callCli(f,[...args,'--yes','--expect',second.data.plan_ref]);
  expect(pushed.data.commit).not.toBe(created.data.commit);
  expect(fs.readFileSync(log,'utf8').match(/"repo","create"/g)).toHaveLength(1);
  console.log(`pack-publish-100: ${Date.now()-started} ms for two reviewed publishes`);
},180000);
