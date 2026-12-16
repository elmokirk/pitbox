// Plan 0.1.1 "Nothing gets lost": remove saves every folder it deletes, pitbox restore puts it back,
// and remove --keep-installed leaves the agent copies in place.
import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {addDirectory,callCli,workspace} from '../contracts/fixture.mjs';

const installed=(f,name)=>path.join(f.home,'.claude/skills',name);
const folder=(f,name)=>path.join(f.root,'skills/active/meta',name);
const bytes=dir=>fs.readdirSync(dir,{recursive:true}).sort().map(rel=>{
  const file=path.join(dir,rel);
  return fs.statSync(file).isFile()?`${rel}:${fs.readFileSync(file).toString('base64')}`:rel;
}).join('\n');
function activeInstalled(f,name){
  addDirectory(f,name);
  f.apply(['activate',name]);
  f.apply(['sync',name,'--target','claude-code']);
}

it('remove prints a restore command per deleted folder; pitbox restore brings the bytes back and refuses other content',()=>{
  const f=workspace();
  activeInstalled(f,'restore-me');
  const before={workspace:bytes(folder(f,'restore-me')),copy:bytes(installed(f,'restore-me'))};
  const removed=f.apply(['remove','restore-me']);
  const printed=expect.stringMatching(/^pitbox restore "/);
  expect(removed.data.restore.map(step=>step.command)).toEqual([printed,printed]);
  expect(fs.existsSync(folder(f,'restore-me'))).toBe(false);
  for(const step of removed.data.restore){
    const backup=step.command.match(/"(.+)"/)[1];
    f.apply(['restore',backup]);
  }
  expect(bytes(folder(f,'restore-me'))).toBe(before.workspace);
  expect(bytes(installed(f,'restore-me'))).toBe(before.copy);
  const workspaceStep=removed.data.restore.find(step=>!path.isAbsolute(step.origin));
  const again=callCli(f,['restore',workspaceStep.command.match(/"(.+)"/)[1]]);
  expect(again.data.action).toBe('already-restored');
  fs.appendFileSync(path.join(folder(f,'restore-me'),'SKILL.md'),'Changed after the backup.\n');
  const refused=callCli(f,['restore',workspaceStep.command.match(/"(.+)"/)[1]],1);
  expect(refused.errors[0]).toMatchObject({code:'restore-conflict',hint:expect.stringContaining('--replace')});
});

it('remove --keep-installed removes only the workspace Skill',()=>{
  const f=workspace();
  activeInstalled(f,'keep-copy');
  const preview=callCli(f,['remove','keep-copy','--keep-installed']);
  expect(preview.plan.filter(step=>step.type==='uninstall')).toEqual([]);
  f.apply(['remove','keep-copy','--keep-installed']);
  expect(fs.existsSync(folder(f,'keep-copy'))).toBe(false);
  expect(fs.existsSync(path.join(installed(f,'keep-copy'),'SKILL.md'))).toBe(true);
});
