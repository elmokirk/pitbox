import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {setTimeout,clearTimeout} from 'node:timers';
import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';
import {cli} from '../fixtures/isolated-cli.mjs';
import {loadWorkspace,recordForDir} from '../../scripts/lib/workspace.mjs';
import {hashTree,lfBytes} from '../../scripts/lib/hashing.mjs';
import {writeManifest} from '../../scripts/lib/manifest.mjs';

function scenario(name,count,action){
  it(name,async()=>{
    const f=stressFixture({count}),start=performance.now();let error;
    try{await action(f);}catch(cause){error=cause;throw cause;}
    finally{
      const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
      fs.appendFileSync(new URL(`${new Date().toISOString().slice(0,10)}.jsonl`,results),JSON.stringify({scenario:name,duration_ms:Math.ceil(performance.now()-start),budget_ms:null,status:error?'fail':'pass',error:error?.message||null})+'\n');
      f.cleanup();
    }
  },120000);
}
function run(f,args,env={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[cli,...args,'--json'],{cwd:f.base,env:{...f.env,...env},windowsHide:true,shell:false});
    let text='';const timer=setTimeout(()=>child.kill(),60000);
    child.stdout.on('data',bytes=>{text+=bytes;});child.stderr.resume();child.once('error',reject);
    child.once('close',code=>{clearTimeout(timer);try{resolve({code,...JSON.parse(text)});}catch{reject(new Error('Invalid CLI reply'));}});
  });
}
scenario('history-labels-500',500,f=>{
  const labels=Object.fromEntries(loadWorkspace(f.root).map(record=>[record.manifest.name,['history-fixture']]));
  f.apply(['provenance','set','--labels-map',JSON.stringify(labels)]);
  const records=loadWorkspace(f.root);expect(records).toHaveLength(500);
  for(const record of records)expect(record.manifest.provenance_meta).toMatchObject({labels:['history-fixture'],updated_at:expect.any(String),updated_by:'cli'});
});
scenario('history-labels-file-600',600,f=>{
  const tags=Array.from({length:20},(_,i)=>'history-tag-'+i);
  const labels=Object.fromEntries(loadWorkspace(f.root).map(record=>[record.manifest.name,tags]));
  const file=path.join(fs.realpathSync(f.base),'labels.json');
  fs.writeFileSync(file,JSON.stringify(labels));
  const args=['provenance','set','--labels-map-file',file];
  const preview=f.run(args);
  expect(preview.plan.filter(item=>item.type==='provenance')).toHaveLength(600);
  expect(f.run([...args,'--yes','--expect',preview.data.plan_ref]).data.updated).toBe(600);
  const records=loadWorkspace(f.root);
  expect(records).toHaveLength(600);
  for(const record of records)expect(record.manifest.provenance_meta.labels).toEqual(tags);
});
scenario('history-migrate-legacy-100',100,f=>{
  const target=f.targets.find(target=>target.id==='claude-code');
  const records=loadWorkspace(f.root);
  for(const record of records){
    // Pitbox migrates legacy dates only when they match its own provenance; other dates belong to the author.
    writeManifest(record,{...record.manifest,provenance_meta:{...record.manifest.provenance_meta,
      ingested_at:'2026-01-02T08:00:00.000Z',updated_at:'2026-02-03T08:00:00.000Z'}},'cli',{stamp:false});
    const legacy=record.skillText.replace('  pitbox_schema_version: "1"',
      '  schema_version: 1\n  created_at: 2026-01-02\n  updated_at: 2026-02-03');
    fs.writeFileSync(record.skillPath,legacy);
    fs.cpSync(record.dir,path.join(target.destination,record.manifest.name),{recursive:true});
  }
  const preview=f.run(['metadata-sync','--all']);
  expect(preview.plan.filter(item=>item.legacy_keys?.length===3)).toHaveLength(100);
  expect(f.run(['metadata-sync','--all','--yes']).actions).toHaveLength(100);
  expect(f.run(['validate']).warnings).toEqual([]);
  const audit=f.run(['harness','audit','--all']).data.skills;
  expect(audit).toHaveLength(100);
  expect(new Set(audit.map(skill=>skill.targets[target.id].state))).toEqual(new Set(['in_sync']));
});
scenario('history-two-writers',1,f=>{
  const first=loadWorkspace(f.root)[0],second=recordForDir(f.root,first.dir);
  writeManifest(first,{...first.manifest,summary:'first writer'},'cli');
  const bytes=fs.readFileSync(first.manifestPath,'utf8');
  expect(()=>writeManifest(second,{...second.manifest,summary:'second writer'},'pitbox-ui')).toThrow('Skill changed meanwhile; preview again');
  expect(fs.readFileSync(first.manifestPath,'utf8')).toBe(bytes);
});
scenario('history-concurrent-approve-edit-sync',1,async f=>{
  const name='generated-0000';
  const [reply]=f.mcp([{method:'tools/call',params:{name:'propose_skill',_meta:{clientInfo:{name:'claude-code'}},arguments:{name,agent:'fixture-agent',description:'History proposal',files:[{path:'SKILL.md',content:`---\nname: ${name}\ndescription: Proposal change\nmetadata:\n  author: example\n  version: 1.0.0\n  pitbox_schema_version: "1"\n---\n# Safe changed instructions\n`}]}}}]);
  const request=JSON.parse(reply.result.content[0].text);expect(request.queued).toBe(true);
  const args=[['requests','approve',request.request_id],['edit',name,'--description','Concurrent UI edit'],['sync',name,'--target','pi']];
  const plans=args.map(args=>f.run(args).data.plan_ref);
  // Replay the winner against an untouched independent fixture. Compare every
  // file, including manifest fields; only the receipt timestamp may differ.
  const reference=stressFixture({count:1});
  fs.cpSync(path.join(f.root,'registry/_requests'),path.join(reference.root,'registry/_requests'),{recursive:true});
  const digest=dir=>hashTree(dir,{content:(rel,bytes)=>{
    if(rel==='skill.yaml'){
      const manifest=YAML.parse(bytes.toString());delete manifest.provenance_meta.updated_at;
      return Buffer.from(YAML.stringify(manifest,{sortMapEntries:true}));
    }
    return lfBytes(bytes);
  }});
  const bundle=path.join(f.root,'skills/active/meta',name),expected=path.join(reference.root,'skills/active/meta',name),before=digest(bundle);
  let settled=[];
  const failures=[],check=assertion=>{try{return assertion();}catch(error){failures.push(error);}};
  try{
    settled=await Promise.allSettled(args.map((args,i)=>run(f,[...args,'--yes','--expect',plans[i]],i===1?{PITBOX_ACTOR:'pitbox-ui',PITBOX_UI_BRIDGE:'1'}:{})));
  }finally{
    try{
      const outcomes=settled.map(result=>result.status==='fulfilled'?result.value:null);
      const winners=outcomes.slice(0,2).flatMap((outcome,i)=>outcome?.ok?[i]:[]);
      check(()=>expect(winners.length).toBeLessThanOrEqual(1));
      if(winners.length===1){
        if(winners[0]===1){reference.env.PITBOX_ACTOR='pitbox-ui';reference.env.PITBOX_UI_BRIDGE='1';}
        check(()=>reference.apply(args[winners[0]]));
      }
      check(()=>expect(loadWorkspace(f.root).map(record=>record.manifest?.name)).toEqual([name]));
      check(()=>expect(digest(bundle)).toBe(digest(expected)));
      if(winners.length)check(()=>expect(loadWorkspace(f.root)[0].manifest.provenance_meta.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/));
      check(()=>expect(JSON.parse(fs.readFileSync(path.join(f.root,'registry/_requests',request.request_id+'.json'))).status).toBe(winners[0]===0?'approved':'pending'));
      const installed=path.join(f.targets.find(target=>target.id==='pi').destination,name);
      check(()=>expect(fs.existsSync(installed)).toBe(outcomes[2]?.ok===true));
      if(fs.existsSync(installed))check(()=>expect([before,digest(expected)]).toContain(digest(installed)));
      const log=check(()=>f.run(['ops','log','100']).data.entries)||[];
      // Operation detail rows (with op) accompany each change; count the change rows.
      const changes=log.filter(entry=>['edit','requests approve'].includes(entry.command)&&entry.result===0&&!entry.op);
      check(()=>expect(changes).toHaveLength(winners.length));
      if(winners.length)check(()=>expect(changes[0].actor).toBe(winners[0]===0?'mcp:claude-code':'pitbox-ui'));
      for(const file of ['ui-actions.lock','request-decisions.lock','sync-runs/install.lock'])check(()=>expect(fs.existsSync(path.join(f.root,'private/local',file))).toBe(false));
      check(()=>expect(f.run(['validate']).ok).toBe(true));
      // A no-change winner (sync) need not have built the initial registry yet.
      if(!winners.length)check(()=>f.apply(['registry','build']));
      check(()=>expect(f.run(['registry','check']).ok).toBe(true));
      for(const [i,outcome] of outcomes.entries()){
        check(()=>expect(outcome,JSON.stringify(settled[i])).not.toBeNull());
        if(outcome&&!outcome.ok)check(()=>expect(JSON.stringify(outcome.errors)).toMatch(/changed|preview|running|busy/i));
      }
      check(()=>expect(outcomes.some(outcome=>outcome?.ok)).toBe(true));
    }finally{reference.cleanup();}
  }
  if(failures.length)throw new AggregateError(failures,failures.map(error=>error.message).join('\n'));
});
