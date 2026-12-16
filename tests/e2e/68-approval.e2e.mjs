// Plan 0.1.1 D3 and D4: requests approve applies a queued lifecycle request in one step, and a clean single Skill
// installs with one add --install --yes; anything else returns the preview and writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {writeSkill} from '../fixtures/isolated-cli.mjs';
import {addDirectory,callCli,tool,workspace} from '../contracts/fixture.mjs';

const installed=(f,name)=>path.join(f.home,'.claude/skills',name,'SKILL.md');

it('requests approve applies a queued sync request in one step and a second approve changes nothing',()=>{
  const f=workspace();
  addDirectory(f,'queued-skill');
  f.apply(['activate','queued-skill']);
  const {request_id:id}=tool(f,'lifecycle_request',{skill:'queued-skill',action:'sync',targets:['claude-code'],agent:'e2e',reason:'e2e'});
  f.apply(['requests','approve',id]);
  expect(fs.existsSync(installed(f,'queued-skill'))).toBe(true);
  expect(tool(f,'request_status',{id})).toMatchObject({completed:true,result:'applied'});
  const again=callCli(f,['requests','approve',id],1);
  expect(again.errors[0].code).toBeTruthy();
});

it('add --install --yes applies a clean single Skill in one command and only previews a Skill with a Medium finding',()=>{
  const f=workspace();
  const clean=path.join(f.base,'sources','one-step');
  writeSkill(clean,'one-step');
  f.run(['add',clean,'--install','claude-code','--yes']);
  expect(fs.existsSync(installed(f,'one-step'))).toBe(true);
  const medium=path.join(f.base,'sources','medium-step');
  writeSkill(medium,'medium-step');
  fs.appendFileSync(path.join(medium,'SKILL.md'),'Load the settings from `.env` before you start.\n');
  const preview=callCli(f,['add',medium,'--install','claude-code','--yes'],1);
  expect(preview.data.plan_ref).toBeTruthy();
  expect(preview.errors[0].code).toBe('one-step-refused');
  expect(fs.existsSync(installed(f,'medium-step'))).toBe(false);
});
