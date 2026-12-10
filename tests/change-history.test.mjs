import {afterEach,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {recordForDir,syncMirrors} from '../scripts/lib/workspace.mjs';
import {resolveActor} from '../scripts/lib/actor.mjs';
import {stampManifest,writeManifest} from '../scripts/lib/manifest.mjs';

let root;
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.resetModules();if(root)fs.rmSync(root,{recursive:true,force:true});});
it('bounds client labels and refuses reserved environment actors',()=>{
  expect(resolveActor({env:{}})).toBe('cli');
  expect(resolveActor({env:{PITBOX_ACTOR:'my-agent'}})).toBe('my-agent');
  for(const value of ['cli','pitbox-ui','upstream:github','mcp:agent','Not safe','a'.repeat(65)])expect(()=>resolveActor({env:{PITBOX_ACTOR:value}})).toThrow();
  expect(resolveActor({client:'pitbox-ui'})).toBe('mcp:pitbox-ui');
  expect(resolveActor({client:''})).toBe('mcp:agent');
  expect(resolveActor({ui:true})).toBe('pitbox-ui');
});
it('stamps added bundles and atomically rejects the second writer without taking a lock',()=>{
  root=createWorkspaceFixture();
  const dir=path.join(root,'skills/active/meta/sample-skill'),first=recordForDir(root,dir),second=recordForDir(root,dir);
  const manifest=stampManifest(first.manifest,'cli','2026-10-01T12:00:00.000Z');
  expect(manifest.provenance_meta).toMatchObject({updated_at:'2026-10-01T12:00:00.000Z',updated_by:'cli'});
  writeManifest(first,{...first.manifest,summary:'first'},'cli');
  const saved=fs.readFileSync(first.manifestPath,'utf8');
  expect(()=>writeManifest(second,{...second.manifest,summary:'second'},'pitbox-ui')).toThrow('Skill changed meanwhile; preview again');
  expect(fs.readFileSync(first.manifestPath,'utf8')).toBe(saved);
  expect(YAML.parse(saved).provenance_meta.updated_by).toBe('cli');
});
it('mirrors the recorded date without changing history on a metadata sync',()=>{
  root=createWorkspaceFixture();
  const dir=path.join(root,'skills/active/meta/sample-skill'),record=recordForDir(root,dir);
  writeManifest(record,{...record.manifest,provenance_meta:{ingested_at:'2025-01-02T12:00:00Z'}},'cli',{stamp:false});
  syncMirrors(recordForDir(root,dir));
  const before=fs.readFileSync(record.skillPath,'utf8');
  expect(before).toContain('pitbox_updated_at: "2025-01-02"');
  expect(before).not.toContain('updated_by');
  syncMirrors(recordForDir(root,dir));
  expect(fs.readFileSync(record.skillPath,'utf8')).toBe(before);
});

it('routes existing manifest mutations through the single writer; direct writes only build candidates',()=>{
  const allowed=new Set([
    "scripts/commands/edit.mjs:fs.writeFileSync(path.join(candidate,'skill.yaml'),manifestDoc.toString());",
    "scripts/commands/ingest.mjs:atomicWriteFile(path.join(skillDir,'skill.yaml'),YAML.stringify(manifest,{lineWidth:0}));",
    "scripts/commands/requests.mjs:writeYaml(path.join(temp,'skill.yaml'),withSafeOrigin({...rec.manifest,version}));"
  ]);
  const scan=directory=>fs.readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?scan(path.join(directory,entry.name)):[path.join(directory,entry.name)]);
  for(const file of scan(fileURLToPath(new URL('../scripts/',import.meta.url)))){
    const relative=path.relative(fileURLToPath(new URL('..',import.meta.url)),file).replaceAll('\\','/');
    const text=fs.readFileSync(file,'utf8');
    for(const line of text.split('\n'))if(/(?:fs\.writeFileSync|atomicWriteFile|writeYaml)\([^\n]*['"]skill\.yaml['"]/.test(line))expect(allowed.has(`${relative}:${line.trim()}`),`${relative}: ${line}`).toBe(true);
  }
  for(const name of ['edit','lifecycle','requests'])expect(fs.readFileSync(new URL(`../scripts/commands/${name}.mjs`,import.meta.url),'utf8')).toContain("from '../lib/manifest.mjs'");
});

it('checks every labels-map manifest before any write when another writer changes a later Skill',async()=>{
  root=createWorkspaceFixture();
  vi.stubEnv('PITBOX_ROOT',root);vi.stubEnv('HOME',root);vi.stubEnv('USERPROFILE',root);vi.resetModules();
  const {provenanceSet}=await import('../scripts/commands/lifecycle.mjs');
  const first=path.join(root,'skills/active/meta/sample-skill/skill.yaml'),second=path.join(root,'skills/active/meta/sample-helper/skill.yaml');
  const before=fs.readFileSync(first,'utf8'),write=fs.writeFileSync;
  vi.spyOn(fs,'writeFileSync').mockImplementation((file,...args)=>{
    const result=write(file,...args);
    if(String(file).replaceAll('\\','/').match(/provenance-[^/]+\/1\.yaml$/))write(second,fs.readFileSync(second,'utf8')+'summary: concurrent change\n');
    return result;
  });
  await expect(provenanceSet([],{labelsMap:JSON.stringify({'sample-skill':['new'],'sample-helper':['new']}),yes:true,json:true})).rejects.toThrow('Skill changed meanwhile; preview again');
  expect(fs.readFileSync(first,'utf8')).toBe(before);
  expect(fs.readFileSync(second,'utf8')).toContain('summary: concurrent change');
  expect(YAML.parse(fs.readFileSync(second,'utf8')).provenance_meta.updated_by).toBeUndefined();
});

it('labels MCP actors as reported by the client in the human operations log',()=>{
  root=createWorkspaceFixture();
  fs.writeFileSync(path.join(root,'registry/operations.jsonl'),JSON.stringify({ts:'2026-01-01',command:'edit',actor:'mcp:example-client'})+'\n'+JSON.stringify({ts:'2025-01-01',command:'edit'})+'\n');
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url)),'ops','log'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root},timeout:15000});
  expect(result.status,result.stderr).toBe(0);
  expect(result.stdout).toContain('mcp:example-client (reported by the client)');
  expect(result.stdout).toContain('unknown (before v0.1)');
});
