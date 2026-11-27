import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {addDirectory,callCli,json,workspace,yaml} from '../contracts/fixture.mjs';
import {cli} from '../fixtures/isolated-cli.mjs';

it('J8 reviews multiple names, keeps mixed outcomes and activates remaining library roots', () => {
  const f=workspace();
  fs.writeFileSync(path.join(f.root,'registry/libraries.yaml'),'schema_version: 1\nlibraries:\n  fixture-library: {description: Synthetic}\n');
  for(const name of ['sample-one','sample-two','sample-three']){
    addDirectory(f,name);
    const file=path.join(f.root,'skills/inbox/meta',name,'skill.yaml');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/^library:.*$/m,'library: fixture-library'));
  }
  const unsafe=['C:/Users/Example/private/notes.txt','ghp_'+'a'.repeat(36)];
  const rejected=[...unsafe,...unsafe.map(value=>encodeURIComponent(value).replaceAll('_','%5F'))];
  const named=['activate','sample-one','sample-two',...rejected];
  const preview=callCli(f,named);
  expect(preview.plan.filter(step=>step.type==='activate').map(step=>step.target)).toEqual(['sample-one','sample-two']);
  const applied=callCli(f,[...named,'--yes','--expect',preview.data.plan_ref],1);
  expect(applied.data.items.filter(item=>item.status==='succeeded').map(item=>item.skill)).toEqual(['sample-one','sample-two']);
  expect(applied.data.items.filter(item=>item.status==='failed')).toHaveLength(4);
  for(const value of rejected)expect(JSON.stringify([preview,applied])).not.toContain(value);
  for(const error of applied.errors)expect(error).toMatchObject({code:'invalid-name',message:expect.stringMatching(/\S/),hint:expect.stringMatching(/\S/)});
  expect(json(f,'private/local/sync-runs/'+applied.data.run_id+'.json').outcomes).toEqual(applied.data.items);
  const off=['deactivate','sample-one'];
  callCli(f,[...off,'--yes','--expect',callCli(f,off).data.plan_ref]);
  fs.writeFileSync(path.join(f.root,'registry/operations.jsonl'),'');
  expect(yaml(f,'skills/active/meta/sample-one/skill.yaml')).toMatchObject({lifecycle:'active',enabled:false});
  const group=['activate','--library','fixture-library'];
  const remaining=callCli(f,group);
  expect(remaining.plan.filter(step=>step.type==='activate').map(step=>step.target)).toEqual(['sample-three']);
  expect(callCli(f,[...group,'--yes','--expect',remaining.data.plan_ref]).data.items).toEqual([{skill:'sample-three',status:'succeeded'}]);
});

it.each([
  {scope:'names',args:['activate','sample-one','sample-two']},
  {scope:'library',args:['activate','--library','fixture-library']},
  {scope:'library, including bytes outside registry fingerprints',args:['activate','--library','fixture-library'],file:'.gitkeep'}
])('keeps the reviewed $scope item unchanged when its source changes after confirmation', ({args,file='SKILL.md'}) => {
  const f=workspace();
  fs.writeFileSync(path.join(f.root,'registry/libraries.yaml'),'schema_version: 1\nlibraries:\n  fixture-library: {description: Synthetic}\n');
  for(const name of ['sample-one','sample-two']){
    addDirectory(f,name);
    const file=path.join(f.root,'skills/inbox/meta',name,'skill.yaml');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/^library:.*$/m,'library: fixture-library'));
  }
  const {data}=callCli(f,args);
  const source=path.join(f.root,'skills/inbox/meta/sample-two',file);
  const program=[
    "import fs from 'node:fs';",
    "const rename = fs.renameSync;",
    "let changed = false;",
    "fs.renameSync = function (from, file) {",
    "  rename.call(fs, from, file);",
    "  if (String(file).includes('sync-runs') && !changed) {",
    "    changed = true;",
    "    fs.appendFileSync("+JSON.stringify(source)+", '\\nUnreviewed change');",
    "  }",
    "};",
    "process.argv.splice(1, 0, "+JSON.stringify(cli)+");",
    "await import("+JSON.stringify(new URL('../../scripts/skillctl.mjs',import.meta.url).href)+");"
  ].join('\n');
  const applied=spawnSync(process.execPath,['--input-type=module','-e',program,'--',...args,'--json','--yes','--expect',data.plan_ref],{
    cwd:f.base,env:f.env,encoding:'utf8',timeout:20000
  });
  expect(applied.status,applied.stdout+applied.stderr).toBe(1);
  const result=JSON.parse(applied.stdout);
  expect(result.data,applied.stdout+applied.stderr).not.toBeNull();
  expect(result.data.items).toEqual([
    {skill:'sample-one',status:'succeeded'},
    expect.objectContaining({skill:'sample-two',status:'failed',error:expect.objectContaining({code:'plan-stale'})})
  ]);
  expect(fs.readFileSync(source,'utf8')).toContain('Unreviewed change');
});
