import {afterAll, expect, it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {nodeCliInvocation} from '../scripts/lib/node-cli.mjs';
import {parsePackManifest} from '../scripts/lib/pack-ui-checks.mjs';
import {leakScan} from '../scripts/commands/export.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const built=fs.existsSync(path.join(root,'ui/.output/server/index.mjs'));
if(!built)console.warn('Notices regeneration check skipped: build the UI first; prepack always verifies it.');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-notices-'));
afterAll(()=>fs.rmSync(temp,{recursive:true,force:true}));

it('ships non-empty third-party notices with runtime names, versions and SPDX identifiers',()=>{
  const invocation=nodeCliInvocation('npm',['pack','--dry-run','--ignore-scripts','--offline','--json']);
  const result=spawnSync(invocation.file,invocation.args,{cwd:root,encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024});
  expect(result.status,result.stderr).toBe(0);
  const pack=parsePackManifest(result.stdout);
  expect(pack.files.find(file=>file.path==='THIRD-PARTY-NOTICES.md')?.size).toBeGreaterThan(0);
  const notices=fs.readFileSync(path.join(root,'THIRD-PARTY-NOTICES.md'),'utf8');
  for(const name of ['vue','vue-router','markdown-it']){
    expect(notices).toMatch(new RegExp(`### ${name} @ [0-9]+[.][0-9]+[.][0-9]+[^\n]*\n\nSPDX: MIT`));
    const dir=path.join(root,'ui/node_modules',name);
    const license=fs.readdirSync(dir).find(file=>/^license(?:[.]|$)/i.test(file));
    expect(notices).toContain(fs.readFileSync(path.join(dir,license),'utf8'));
  }
  for(const name of ['lightningcss','node-forge','esbuild','rollup','@parcel/watcher-wasm','eslint'])expect(notices).not.toContain(`### ${name} @`);
  const entry={rel:'THIRD-PARTY-NOTICES.md',bytes:Buffer.from(notices)};
  expect(leakScan([entry]).errors).toEqual([]);
  expect(leakScan([entry],{denyTerms:['third-party']}).errors.some(error=>error.code==='leak-deny-term')).toBe(true);
  const changed={...entry,bytes:Buffer.from(`${notices}\n${['private','personal.dev'].join('@')}`)};
  expect(leakScan([changed]).errors.some(error=>error.code==='leak-email')).toBe(true);
  expect(leakScan([{...entry,rel:'README.md'}]).errors.some(error=>error.code==='leak-email')).toBe(true);
});

it.skipIf(!built)('reproduces the committed notices from the built runtime and installed production packages',()=>{
  const output=path.join(temp,'THIRD-PARTY-NOTICES.md');
  const result=spawnSync(process.execPath,[path.join(root,'scripts/build-third-party-notices.mjs'),output],{cwd:root,encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
  expect(result.status,result.stderr).toBe(0);
  expect(fs.readFileSync(output)).toEqual(fs.readFileSync(path.join(root,'THIRD-PARTY-NOTICES.md')));
},90000);
