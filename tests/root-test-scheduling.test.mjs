import {expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const root=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(root,'node_modules/vitest/vitest.mjs');
const config=path.join(root,'vitest.config.mjs');

function vitest(args,{cwd=root,event='test'}={}){
  // Vitest uppercases worker env keys on Windows; avoid duplicate case variants in child processes.
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toLowerCase()!=='npm_lifecycle_event'));
  const result=spawnSync(process.execPath,[cli,...args],{
    cwd,env:{...env,npm_lifecycle_event:event},encoding:'utf8',timeout:30000
  });
  expect(result.status,`${result.error||''}\n${result.stdout}\n${result.stderr}`).toBe(0);
  return result.stdout;
}

function listed(args=[],event='test'){
  return JSON.parse(vitest(['list',...args,'--filesOnly','--json'],{event}))
    .map(entry=>path.relative(root,entry.file).replaceAll('\\','/')).sort();
}

it('finishes the notices file before another root file enters its test',()=>{
  const fixture=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-test-scheduling-')));
  try{
    fs.mkdirSync(path.join(fixture,'tests'));
    fs.copyFileSync(path.join(root,'tests/setup-home.mjs'),path.join(fixture,'tests/setup-home.mjs'));
    const imports=`import {expect,it,vi} from ${JSON.stringify(pathToFileURL(path.join(root,'node_modules/vitest/dist/index.js')).href)};
import fs from 'node:fs';
import {setTimeout,clearTimeout} from 'node:timers';
const fixture=${JSON.stringify(fixture)};
const marker=name=>fixture+'/'+name;
`;
    fs.writeFileSync(path.join(fixture,'tests/third-party-notices.test.mjs'),imports+`
it('holds the notices barrier',async()=>{
  await new Promise(resolve=>{
    const release=()=>{clearTimeout(timer);watcher.close();resolve();};
    const watcher=fs.watch(fixture,()=>{if(fs.existsSync(marker('peer-entered')))release();});
    // A bounded observation window lets a concurrently scheduled peer reach the barrier.
    // Sequential scheduling releases it without needing the later group to start.
    const timer=setTimeout(release,2000);
    fs.writeFileSync(marker('notices-entered'),'');
  });
  fs.writeFileSync(marker('notices-finished'),'');
});
`);
    fs.writeFileSync(path.join(fixture,'tests/peer.test.mjs'),imports+`
it('enters only after notices finish',async()=>{
  await vi.waitFor(()=>expect(fs.existsSync(marker('notices-entered'))).toBe(true));
  const finished=fs.existsSync(marker('notices-finished'));
  fs.writeFileSync(marker('peer-entered'),'');
  expect(finished,'root file overlapped the notices barrier').toBe(true);
});
`);
    const report=path.join(fixture,'report.json');
    vitest(['run','--root',fixture,'--config',config,'--reporter=verbose','--reporter=json',`--outputFile.json=${report}`],{cwd:fixture});
    const output=JSON.parse(fs.readFileSync(report,'utf8'));
    expect(output.numTotalTests).toBe(2);
    expect(output.numPassedTests).toBe(2);
    expect(output.testResults.map(result=>path.basename(result.name)).sort())
      .toEqual(['peer.test.mjs','third-party-notices.test.mjs']);
  }finally{fs.rmSync(fixture,{recursive:true,force:true});}
});

it('discovers every root and gate file exactly once and preserves positional filters',()=>{
  const expected=(directory,suffix)=>fs.readdirSync(path.join(root,directory),{withFileTypes:true})
    .filter(entry=>entry.isFile()&&entry.name.endsWith(suffix)).map(entry=>directory+'/'+entry.name).sort();
  expect(listed()).toEqual([...expected('tests','.test.mjs'),...expected('tests/contracts','.test.mjs'),'tests/repro/scale.repro.mjs'].sort());
  expect(listed([],'test:gate')).toEqual(expected('tests','.gate.mjs'));
  expect(listed(['tests/third-party-notices.test.mjs','tests/root-test-scheduling.test.mjs']))
    .toEqual(['tests/root-test-scheduling.test.mjs','tests/third-party-notices.test.mjs']);
  expect(listed(['tests/publish-gate.gate.mjs'],'test:gate')).toEqual(['tests/publish-gate.gate.mjs']);
});
