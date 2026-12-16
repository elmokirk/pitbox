import fs from 'node:fs';
import vm from 'node:vm';
import {expect,it} from 'vitest';

// Exercise the gate's actual matcher without packing or installing a package.
const gate=fs.readFileSync(new URL('./publish-gate.gate.mjs',import.meta.url),'utf8');
const matcher=vm.runInNewContext(gate.match(/^const SKILLS_ADD=(.+);$/m)[1]);

it.each([
  'spawn skills add /fixture --copy -y',
  "spawn sh -c 'skills' add /fixture --copy -y",
  'spawn sh -c skills add /fixture --copy -y',
  'spawn sh -c "skills" add /fixture --copy -y',
  'spawn C:\\Windows\\system32\\cmd.exe /d /s /c skills add /fixture --copy -y'
])('recognizes an instrumented installer child: %s',event=>{
  expect(matcher.test(event)).toBe(true);
});

it.each([
  'spawn npx --prefix /cache skills@1.11.0 add /fixture --copy -y',
  'spawn npx skills add /fixture',
  'spawn echo skills add /fixture',
  "spawn sh -c echo 'skills' add /fixture",
  'spawn C:\\Windows\\system32\\cmd.exe /d /s /c echo skills add /fixture',
  'spawn echo C:\\Windows\\system32\\cmd.exe /d /s /c skills add /fixture',
  'spawn git init',
  'diagnostic skills add /fixture',
  'spawn skills addition /fixture',
  'spawn other-skills add /fixture'
])('rejects parents and unrelated trace text: %s',event=>{
  expect(matcher.test(event)).toBe(false);
});
