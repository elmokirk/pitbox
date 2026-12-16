import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';
import {campaignCli,campaignSession,percentile95,bundleSnapshot} from './campaign-helper.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';
import {isInstalledFile} from '../../scripts/lib/copy-set.mjs';

it('campaign fixture initializes persistent MCP, correlates IDs and uses offline CLI',async()=>{
  const f=stressFixture({count:4});
  let session;
  try{
    const before=bundleSnapshot(f);
    session=campaignSession(f);
    expect((await session.initialize()).result.protocolVersion).toBe('2024-11-05');
    expect((await campaignCli(f,['scan','generated-0001'])).ok).toBe(true);
    const first=await session.tool('skill_detail',{name:'generated-0001'});
    const second=await session.tool('registry_status',{name:'generated-0001'});
    expect(first.id).not.toBe(second.id);
    expect(first.value).toMatchObject({name:'generated-0001',state:'active',stale:false});
    expect(second.value).toMatchObject({total:1,stale:false});
    expect((await campaignCli(f,['search','generated-0001','--k','1'])).ok).toBe(true);
    expect(bundleSnapshot(f)).toEqual(before);
    expect(fs.existsSync(path.join(f.base,'tools/npx-cli.js'))).toBe(true);
  }finally{await session?.close();f.cleanup();}
},30000);

it('campaign p95 requires twenty samples and uses the nearest rank without pooling',()=>{
  expect(()=>percentile95([1,2])).toThrow('incomplete');
  expect(percentile95(Array.from({length:20},(_,i)=>i+1))).toBe(19);
});

it('canonical snapshot remains readable during an unrelated writer lock',()=>{
  const f=stressFixture({count:4});
  try{
    const before=bundleSnapshot(f);
    const lock=path.join(f.root,'private/local/ui-actions.lock');
    fs.mkdirSync(path.dirname(lock),{recursive:true});
    fs.writeFileSync(lock,JSON.stringify({pid:process.pid,command:'sync',token:'fixture-writer'}));
    expect(bundleSnapshot(f)).toEqual(before);
    fs.renameSync(lock,path.join(path.dirname(lock),'released-action.json'));
    expect(bundleSnapshot(f)).toEqual(before);
  }finally{f.cleanup();}
});

it('small command diagnostic verifies reviewed operations without running the timed load',async()=>{
  const f=stressFixture({count:4});let session;
  const reviewed=async args=>{
    const preview=await campaignCli(f,args);expect(preview.ok,JSON.stringify(preview.errors)).toBe(true);
    const result=await campaignCli(f,[...args,'--yes','--expect',preview.data.plan_ref]);
    expect(result.ok,JSON.stringify(result.errors)).toBe(true);return preview;
  };
  try{
    expect(Object.keys(bundleSnapshot(f))).toHaveLength(4);
    session=campaignSession(f);await session.initialize();
    const proposal=await session.tool('propose_skill',{name:'generated-0002',agent:'campaign-agent',description:'Diagnostic proposal',files:[{path:'SKILL.md',content:'---\nname: generated-0002\ndescription: Diagnostic proposal\nmetadata:\n  author: example\n  version: 1.0.0\n  pitbox_schema_version: "1"\n---\n# generated-0002\nUnique diagnostic.\n'}]});
    expect(proposal.value.queued).toBe(true);
    await reviewed(['requests','approve',proposal.value.request_id]);
    expect((await session.tool('request_status',{id:proposal.value.request_id})).value.status).toBe('approved');
    const args=['edit','generated-0001','--description','Diagnostic edit'];
    const preview=await reviewed(args);
    const committed=bundleSnapshot(f);
    expect((await campaignCli(f,[...args,'--yes','--expect',preview.data.plan_ref])).ok).toBe(false);
    expect(bundleSnapshot(f)).toEqual(committed);
    await reviewed(['deactivate','generated-0001']);
    expect(bundleSnapshot(f)['generated-0001'].manifest).toMatchObject({lifecycle:'active',enabled:false});
    await reviewed(['activate','generated-0001']);
    await reviewed(['sync','generated-0003','--target','claude-code']);
    const canonical=path.join(f.root,'skills/active/meta/generated-0003');
    const installed=path.join(f.home,'.claude/skills/generated-0003');
    expect(hashTree(installed)).toBe(hashTree(canonical,{include:isInstalledFile}));
    await reviewed(['deactivate-selected','--skills','generated-0003','--harness','claude-code']);
    expect((await campaignCli(f,['validate'])).ok).toBe(true);
    expect((await campaignCli(f,['registry','check'])).ok).toBe(true);
  }finally{await session?.close();f.cleanup();}
},60000);

it('campaign scale fixture contains exactly 500 unique full bundles',()=>{
  const f=stressFixture({count:500});
  try{
    const snapshot=bundleSnapshot(f);
    expect(Object.keys(snapshot)).toHaveLength(500);
    expect(new Set(Object.values(snapshot).map(item=>item.hash)).size).toBe(500);
  }finally{f.cleanup();}
},30000);
