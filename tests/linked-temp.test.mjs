// macOS serves os.tmpdir() through the /var -> /private/var symlink. Intake must not mistake that system
// link for a planted one: `add` of a plain local folder has to work when the temp root is reached through a link.
import {afterEach,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const temps=[];
afterEach(()=>{for(const dir of temps.splice(0))fs.rmSync(dir,{recursive:true,force:true});});

it('adds a local folder when the temp root is reached through a link',()=>{
  const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-linked-temp-')));temps.push(base);
  const realTemp=path.join(base,'real-temp'),linkedTemp=path.join(base,'linked-temp');
  fs.mkdirSync(realTemp);fs.symlinkSync(realTemp,linkedTemp,'junction');
  const home=path.join(base,'home'),ws=path.join(base,'ws'),source=path.join(base,'source','demo');
  fs.mkdirSync(home);fs.mkdirSync(source,{recursive:true});
  fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: demo\ndescription: Demo Skill. Use only in this test.\n---\n\n# Demo\n');
  const env={...process.env,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:path.join(home,'.config'),TMPDIR:linkedTemp,TEMP:linkedTemp,TMP:linkedTemp};
  delete env.PITBOX_ROOT;delete env.PITBOX_CONFIG_DIR;
  const run=(cwd,...args)=>spawnSync(process.execPath,[cli,...args,'--json'],{cwd,env,encoding:'utf8',timeout:60000});
  expect(run(base,'init',ws,'--yes').status).toBe(0);
  const preview=run(ws,'add',path.dirname(source));
  const body=JSON.parse(preview.stdout);
  expect(body.errors,preview.stderr).toEqual([]);
  expect(body.plan.some(step=>step.type==='stage'&&step.target==='demo')).toBe(true);
});
