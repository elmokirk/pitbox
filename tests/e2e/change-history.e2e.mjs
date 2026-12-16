import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {afterEach,expect,it} from 'vitest';
import {isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';
import {loadWorkspace} from '../../scripts/lib/workspace.mjs';

const fixtures=[];
afterEach(()=>{for(const f of fixtures.splice(0))f.cleanup();});
function fixture(){const f=isolatedCli();fixtures.push(f);f.apply(['init',f.root]);return f;}
function manifest(f,name){
  return loadWorkspace(f.root).find(skill=>skill.manifest?.name===name).manifest;
}
function proposal(f,client,name){
  const replies=f.mcp([{method:'initialize',params:{clientInfo:{name:client}}},{method:'tools/call',params:{name:'propose_skill',arguments:{name,description:'Safe proposal',agent:'rate-limit-key',files:[{path:'SKILL.md',content:`---\nname: ${name}\ndescription: Safe proposal\n---\n# Safe instructions\n`}]}}}]);
  const queued=JSON.parse(replies[1].result.content[0].text);
  expect(queued.queued).toBe(true);
  f.apply(['requests','approve',queued.request_id,'--require-plan']);
  return manifest(f,name);
}

it('previews and migrates legacy metadata without invalidating old installed copies',()=>{
  const f=fixture(),name='legacy-history';
  const source=path.join(f.base,name);
  writeSkill(source,name);
  f.apply(['add',source]);
  const record=loadWorkspace(f.root).find(skill=>skill.manifest?.name===name);
  const added=record.manifest.provenance_meta.ingested_at.slice(0,10);
  const legacy=`---\nname: ${name}\ndescription: Generated offline test skill.\nmetadata:\n  author: external\n  version: 0.1.0\n  schema_version: 1\n  created_at: ${added}\n  updated_at: author note\n---\n# ${name}\nSafe fixture instructions.\n`;
  fs.writeFileSync(record.skillPath,legacy);
  const installed=path.join(f.home,'.claude','skills',name);
  fs.cpSync(record.dir,installed,{recursive:true});
  const validate=f.run(['validate']);
  expect(validate.ok).toBe(true);
  expect(JSON.stringify(validate.warnings)).toContain('legacy Pitbox metadata keys. Preview with `pitbox metadata-sync legacy-history --json`');
  const preview=f.run(['metadata-sync','--all']);
  expect(preview.plan).toContainEqual(expect.objectContaining({type:'mirror',target:name,legacy_keys:['schema_version','created_at']}));
  expect(fs.readFileSync(record.skillPath,'utf8')).toBe(legacy);
  f.run(['metadata-sync','--all','--yes']);
  const metadata=YAML.parse(fs.readFileSync(record.skillPath,'utf8').split('---\n')[1],{version:'1.1'}).metadata;
  expect(metadata).toEqual({author:'external',version:'0.1.0',pitbox_schema_version:'1',
    pitbox_created_at:added,pitbox_updated_at:record.manifest.provenance_meta.updated_at.slice(0,10),updated_at:'author note'});
  expect(f.run(['validate']).warnings).toEqual([]);
  const audit=f.run(['harness','audit','--skill',name]).data;
  expect(audit.skills.find(skill=>skill.name===name).targets['claude-code'].state).toBe('in_sync');
});

it('records CLI, UI bridge and MCP attribution; approval and adopt retain their existing locks',()=>{
  const f=fixture();
  f.apply(['edit','pitbox','--description','CLI history fixture']);
  expect(manifest(f,'pitbox').provenance_meta.updated_by).toBe('cli');
  // Same protected child environment as the tested UI bridge, without starting a server.
  f.env.PITBOX_ACTOR='pitbox-ui';f.env.PITBOX_UI_BRIDGE='1';
  f.apply(['edit','pitbox','--description','UI history fixture']);
  expect(manifest(f,'pitbox').provenance_meta.updated_by).toBe('pitbox-ui');
  delete f.env.PITBOX_ACTOR;delete f.env.PITBOX_UI_BRIDGE;
  expect(proposal(f,'claude-code','proposed-history').provenance_meta.updated_by).toBe('mcp:claude-code');
  expect(proposal(f,'claude-code','proposed-history').provenance_meta.updated_by).toBe('mcp:claude-code');
  expect(proposal(f,'pitbox-ui','reported-ui').provenance_meta.updated_by).toBe('mcp:pitbox-ui');
  writeSkill(path.join(f.home,'.claude/skills/adopt-history'),'adopt-history');
  f.apply(['adopt','adopt-history','--require-plan']);
  const added=manifest(f,'adopt-history').provenance_meta;
  expect(added).toMatchObject({
    upstream_name:'adopt-history',upstream_path:'.',declared_author:null,source_owner:null,
    changed_at:null,prefix:null,source_digest:{algorithm:'sha256',value:expect.stringMatching(/^[a-f0-9]{64}$/)},
    reviewed:{scan_fingerprint:expect.stringMatching(/^[a-f0-9]{64}$/)}
  });
  expect(added.updated_at).toBe(added.ingested_at);
  expect(added.updated_by).toBe('cli');
  fs.appendFileSync(path.join(f.root,'registry/operations.jsonl'),JSON.stringify({ts:'2025-01-01T00:00:00Z',agent:'pitbox',command:'legacy',result:0})+'\n');
  const entries=f.run(['ops','log','100']).data.entries;
  expect(entries.every(entry=>entry.agent==='pitbox'&&typeof entry.actor==='string')).toBe(true);
  expect(entries.map(entry=>entry.actor)).toEqual(expect.arrayContaining(['cli','pitbox-ui','mcp:claude-code','mcp:pitbox-ui','unknown (before v0.1)']));
  f.run(['registry','report']);
  const [detail]=f.mcp([{method:'tools/call',params:{name:'skill_detail',arguments:{name:'proposed-history'}}}]);
  // Plan 0.1.1 E5: the proposal lands in the Inbox, so MCP shows name and state only; the attribution is in the manifest.
  expect(JSON.parse(detail.result.content[0].text)).toMatchObject({name:'proposed-history',state:'inbox',servable:false});
  const proposedManifest=fs.readdirSync(path.join(f.root,'skills/inbox'),{recursive:true}).map(String)
    .find(rel=>rel.replaceAll('\\','/').endsWith('proposed-history/skill.yaml'));
  expect(fs.readFileSync(path.join(f.root,'skills/inbox',proposedManifest),'utf8')).toMatch(/updated_by: mcp:claude-code/);
},60000);

it('Pack export preserves stronger manifest privacy and re-imports successfully',()=>{
  const f=fixture(),source=path.join(f.base,'source'),out=path.join(f.base,'export');
  writeSkill(source,'export-history');
  f.apply(['ingest-from',source]);
  f.apply(['edit','export-history','--description','Exported safe fixture']);
  f.apply(['provenance','set','export-history','--layer','internal','--handle','example','--publication','eligible']);
  f.apply(['pack','create','history-pack','--members','export-history']);
  f.apply(['pack','export','history-pack','--repo','example/history-pack','--out',out,'--owner','Example']);
  const files=fs.readdirSync(out,{recursive:true}).filter(file=>fs.statSync(path.join(out,file)).isFile());
  expect(files.some(file=>path.basename(file)==='skill.yaml')).toBe(false);
  for(const file of files){
    const text=fs.readFileSync(path.join(out,file),'utf8');
    expect(text).not.toContain('updated_by');
    // Only the established SKILL.md date mirror is allowed.
    const withoutDate=text.replace(/^\s*pitbox_updated_at:\s*['"]?\d{4}-\d{2}-\d{2}['"]?\s*$/gm,'');
    expect(withoutDate).not.toContain('updated_at');
  }
  const receiver=fixture();receiver.apply(['ingest-from',out]);
  expect(manifest(receiver,'export-history').provenance_meta.updated_by).toBe('cli');
  expect(receiver.run(['validate']).ok).toBe(true);
},60000);

it('upstream update and snapshot restore record new changes without editing the snapshot',()=>{
  const f=fixture(),source=path.join(f.base,'upstream');
  writeSkill(source,'upstream-history');
  f.apply(['ingest-from',source]);
  fs.appendFileSync(path.join(source,'SKILL.md'),'\nUpdated upstream instructions.\n');
  f.apply(['update','upstream-history','--from',source,'--no-sync','--force']);
  expect(manifest(f,'upstream-history').provenance_meta.updated_by).toMatch(/^upstream:/);
  f.apply(['provenance','set','upstream-history','--origin','github','--url','https://github.com/example/skills/tree/main/skills/upstream-history','--ref','reviewed-base']);
  const upstream=manifest(f,'upstream-history').provenance_meta;
  const installed=path.join(f.home,'.claude/skills/upstream-history');
  fs.cpSync(loadWorkspace(f.root).find(skill=>skill.manifest?.name==='upstream-history').dir,installed,{recursive:true});
  fs.appendFileSync(path.join(installed,'SKILL.md'),'\nReviewed installed edit.\n');
  // Exercise the same environment and audited-copy command as Keep this installed version, without a server.
  f.env.PITBOX_ACTOR='pitbox-ui';f.env.PITBOX_UI_BRIDGE='1';
  f.apply(['update','upstream-history','--from',installed,'--no-sync']);
  delete f.env.PITBOX_ACTOR;delete f.env.PITBOX_UI_BRIDGE;
  const recovered=manifest(f,'upstream-history').provenance_meta;
  for(const key of ['origin','origin_url','origin_ref','upstream_name','upstream_path','origin_branch'])expect(recovered[key]).toEqual(upstream[key]);
  expect(recovered.updated_by).toBe('upstream:harness-copy');
  expect(f.run(['ops','log','20']).data.entries).toContainEqual(expect.objectContaining({command:'update',skill:'upstream-history',actor:'upstream:harness-copy'}));
  expect(f.run(['update','--all'])).toMatchObject({plan:[],data:{inbox_excluded:1}});
  const snapshots=path.join(f.root,'private/updates/upstream-history');
  const before=fs.readdirSync(snapshots).map(name=>({name,text:fs.readFileSync(path.join(snapshots,name,'skill.yaml'),'utf8')}));
  f.apply(['update','upstream-history','--restore-snapshot','--force']);
  expect(manifest(f,'upstream-history').provenance_meta.updated_by).toBe('cli');
  for(const snapshot of before)expect(fs.readFileSync(path.join(snapshots,snapshot.name,'skill.yaml'),'utf8')).toBe(snapshot.text);
},60000);

it('stateless MCP labels come from each request and never inherit a previous client',()=>{
  const f=fixture(),version={'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientCapabilities':{}};
  const replies=f.mcp([{method:'initialize',params:{clientInfo:{name:'earlier-client'}}},
    ...[{...version,'io.modelcontextprotocol/clientInfo':{name:'stateless-client',version:'1'}},version,{
      ...version,'io.modelcontextprotocol/clientInfo':{name:'pitbox-ui',version:'1'}
    }].map(meta=>({method:'tools/call',params:{name:'lifecycle_request',_meta:meta,arguments:{skill:'pitbox',action:'deactivate'}}}))]);
  const actors=replies.slice(1).map(reply=>{
    const queued=JSON.parse(reply.result.content[0].text);expect(queued.queued).toBe(true);
    return JSON.parse(fs.readFileSync(path.join(f.root,'registry/_requests',queued.request_id+'.json'),'utf8')).actor;
  });
  expect(actors).toEqual(['mcp:stateless-client','mcp:agent','mcp:pitbox-ui']);
},60000);
