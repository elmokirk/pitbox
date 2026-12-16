import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';

// Include every file, including governance metadata and nested references.
function fullBundleHash(directory){
  const files=[];
  function visit(relative=''){
    for(const entry of fs.readdirSync(path.join(directory,relative),{withFileTypes:true})){
      const name=relative?`${relative}/${entry.name}`:entry.name;
      if(entry.isDirectory())visit(name);
      else{
        expect(entry.isFile()).toBe(true);
        files.push([name,createHash('sha256').update(fs.readFileSync(path.join(directory,name))).digest('hex')]);
      }
    }
  }
  visit();
  return createHash('sha256').update(JSON.stringify(files.sort(([a],[b])=>a.localeCompare(b)))).digest('hex');
}

function reviewed(f,args){
  const preview=f.run(args);
  expect(preview.ok).toBe(true);
  expect(preview.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
  expect(f.run([...args,'--yes','--expect',preview.data.plan_ref]).ok).toBe(true);
  return preview;
}

// Each call launches a fresh initialized stdio server, not a cached agent session.
function freshMcp(f,name,args={}){
  const replies=f.mcp([{method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'registry-story',version:'1'}}},
    {method:'tools/call',params:{name,arguments:args}}]);
  expect(replies).toHaveLength(2);
  for(const reply of replies)expect(reply.error).toBeUndefined();
  expect(replies[1].result.isError).not.toBe(true);
  return JSON.parse(replies[1].result.content[0].text);
}

it('reports a hand-broken Skill through CLI and fresh MCP, then clears it after repair',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    const dir=path.join(f.root,'skills/inbox/meta/broken-skill');
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'skill.yaml'),'name: [\n');
    const report=f.run(['registry','report']);
    expect(report.ok).toBe(true);
    expect(report.data.load_failures).toMatchObject({total:1,items:[{name:'broken-skill',code:'invalid-manifest'}],truncated:false});
    expect(report.warnings[0].type).toBe('skill-load-failures');
    expect(freshMcp(f,'registry_status').load_failures).toEqual({total:1,items:[{
      name:'broken-skill',path:'skills/inbox/meta/broken-skill',code:'invalid-manifest',
      message:expect.stringContaining('skills/inbox/meta/broken-skill/skill.yaml'),
      hint:expect.stringContaining('pitbox validate')
    }],truncated:false});
    fs.rmSync(dir,{recursive:true});
    expect(f.run(['registry','report']).data.load_failures).toEqual({total:0,items:[],truncated:false});
    expect(freshMcp(f,'registry_status').load_failures.total).toBe(0);
  }finally{f.cleanup();}
});

it('central registry: ingest once, discover, install independently, remove and restore a reviewed selection',()=>{
  const f=isolatedCli(),name='quartz-navigation',query='quartz navigation';
  try{
    f.apply(['init',f.root,'--adopt','none']);
    fs.mkdirSync(path.join(f.home,'.pi','agent'),{recursive:true});
    const source=path.join(f.base,'source');
    writeSkill(source,name);
    fs.mkdirSync(path.join(source,'references'));
    fs.writeFileSync(path.join(source,'references','route.md'),'Synthetic quartz navigation route.\n');
    f.apply(['ingest-from',source,'--rename',name]);
    const activation=reviewed(f,['activate',name]);
    const canonical=path.join(f.root,activation.plan.find(item=>item.type==='activate').destination);
    const canonicalHash=fullBundleHash(canonical);
    const cliSearch=f.run(['search',query,'--k','5']).data.results;
    expect(cliSearch[0].name).toBe(name);
    expect(cliSearch[0].score).toBeGreaterThan(0);
    const search=()=>freshMcp(f,'registry_search',{query,k:5}).data.results;
    // MCP rounds the score to one decimal (plan 0.1.1, parity with the plugin search).
    expect(search()).toEqual(cliSearch.map(hit=>({...hit,score:Math.round(hit.score*10)/10,origin_url:null,origin_kind:'local',source_id:expect.stringMatching(/^folder:[0-9a-f]{16}$/),source_label:'source',scope:'registry',copies:[]})));

    const claude=path.join(f.home,'.claude','skills',name);
    const pi=path.join(f.home,'.pi','agent','skills',name);
    const install=['sync-all','--skills',name,'--target','claude-code,pi'];
    reviewed(f,install);
    expect(fs.realpathSync(claude)).not.toBe(fs.realpathSync(pi));
    expect(search()[0]).toMatchObject({
      name,scope:'global',
      copies:expect.arrayContaining([
        expect.objectContaining({copy_id:expect.stringMatching(/^[a-f0-9]{24}$/),agents:expect.arrayContaining(['Claude Code']),matches_canonical:true}),
        expect.objectContaining({copy_id:expect.stringMatching(/^[a-f0-9]{24}$/),agents:expect.arrayContaining(['Pi']),matches_canonical:true})
      ])
    });
    expect(new Set(search()[0].copies.map(copy=>copy.copy_id)).size).toBe(2);
    const claudeHash=fullBundleHash(claude),piHash=fullBundleHash(pi);
    expect(fs.readFileSync(path.join(pi,'references','route.md'),'utf8')).toBe(fs.readFileSync(path.join(source,'references','route.md'),'utf8'));
    reviewed(f,['deactivate-selected','--skills',name,'--harness','pi']);
    expect(fs.existsSync(pi)).toBe(false);
    expect(fullBundleHash(canonical)).toBe(canonicalHash);
    expect(fullBundleHash(claude)).toBe(claudeHash);
    f.run(['harness','audit']); // drift_report reads this explicitly refreshed snapshot.
    const removed=freshMcp(f,'drift_report').skills.find(skill=>skill.name===name);
    expect(removed.targets.pi.kind).toBe('missing');
    expect(removed.targets['claude-code'].state).toBe('in_sync');
    // Canonical discovery remains available; removal makes no claim about erased agent context.
    expect(freshMcp(f,'registry_search',{query,k:5}).data.results[0].name).toBe(name);

    reviewed(f,install);
    expect(fullBundleHash(pi)).toBe(piHash);
    expect(fullBundleHash(claude)).toBe(claudeHash);
    expect(fullBundleHash(canonical)).toBe(canonicalHash);
    f.run(['harness','audit']);
    expect(freshMcp(f,'drift_report').skills.find(skill=>skill.name===name).targets.pi.state).toBe('in_sync');

    const shared=f.run(['sync',name,'--target','agents','--require-plan']);
    expect(shared.plan.find(item=>item.target===`${name} -> agents`).shared_with.sort()).toEqual(['codex','cursor','opencode','pi']);
    expect(fs.existsSync(path.join(f.home,'.agents','skills',name))).toBe(false);
    expect(fullBundleHash(canonical)).toBe(canonicalHash);
    expect(fullBundleHash(claude)).toBe(claudeHash);
    expect(fullBundleHash(pi)).toBe(piHash);
    expect(f.run(['status']).data.skills.filter(skill=>skill.name===name)).toHaveLength(1);
    expect(f.run(['validate']).ok).toBe(true);
    expect(f.run(['registry','check']).ok).toBe(true);
  }finally{f.cleanup();}
});
