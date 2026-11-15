// Exercise the installed configuration loader, not Vite HTTP file disclosure.
import {afterAll,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-nuxt-workspace-'));
const kit=pathToFileURL(fileURLToPath(new URL('../ui/node_modules/@nuxt/kit/dist/index.mjs',import.meta.url))).href;
afterAll(()=>fs.rmSync(temp,{recursive:true,force:true}));

it.each([
  ['pnpm-workspace.yaml','onlyBuiltDependencies: []\n'],
  ['deno.json',JSON.stringify({fmt:{lineWidth:100}})]
])('ignores settings-only parent %s when resolving the development workspace',async(marker,settings)=>{
  const parent=fs.mkdtempSync(path.join(temp,'parent-'));
  const repository=path.join(parent,'repository'),app=path.join(repository,'ui');
  fs.mkdirSync(app,{recursive:true});
  fs.mkdirSync(path.join(repository,'.git'));
  fs.writeFileSync(path.join(repository,'package.json'),JSON.stringify({name:'synthetic-repository',private:true}));
  fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({name:'synthetic-app',private:true}));
  fs.writeFileSync(path.join(app,'nuxt.config.ts'),'export default defineNuxtConfig({ devtools: { enabled: false } })\n');
  fs.writeFileSync(path.join(parent,marker),settings);
  const script=`import {loadNuxtConfig} from ${JSON.stringify(kit)};
    const config=await loadNuxtConfig({cwd:${JSON.stringify(app)},overrides:{dev:true}});
    console.log(JSON.stringify({rootDir:config.rootDir,workspaceDir:config.workspaceDir}));`;
  const result=spawnSync(process.env.PITBOX_BUILD_NODE||process.execPath,['--input-type=module','--eval',script],{
    cwd:app,env:{...process.env,NUXT_TELEMETRY_DISABLED:'1'},encoding:'utf8',timeout:20000,maxBuffer:1024*1024,windowsHide:true
  });
  expect(result.status,result.stderr).toBe(0);
  const config=JSON.parse(result.stdout.trim());
  expect(path.resolve(config.rootDir)).toBe(app);
  // The repository or app is a valid boundary; the settings-only parent is not.
  expect([repository,app]).toContain(path.resolve(config.workspaceDir));
});
