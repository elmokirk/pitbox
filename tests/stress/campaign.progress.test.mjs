import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';
import {campaignCli,campaignSession,bundleSnapshot,reviewedOperation,seededPacing,fourClientOverlap,quiescentChecks,loadedBatch,readPair} from './campaign-helper.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';

it.runIf(process.env.PITBOX_PACING_CONTROL==='1')('campaign schedule progresses approval, edit and both installation directions with live readers',async()=>{
  const file=new URL(`./results/progress-${randomUUID()}.jsonl`,import.meta.url);
  fs.mkdirSync(new URL('./results/',import.meta.url),{recursive:true});
  const log=row=>fs.appendFileSync(file,JSON.stringify(row)+'\n');
  log({type:'start',source_sha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),seed:53001});
  const f=stressFixture({count:500}),events=[];
  let proposer,failure,requestId,approved=false,edited=false,installed=false;
  let expected=bundleSnapshot(f);
  const invoke=async(client,method,action,options={})=>{
    const event={client,method,start_ms:performance.now(),operation_id:events.length+randomUUID(),...options};
    try{
      const reply=await action(),value=reply.value??reply;
      event.outcome=!value.error&&!value.errors?.length&&value.ok!==false?'success':/busy|another.*(?:running|active|holds)|retry shortly|plan changed|changed meanwhile/i.test(JSON.stringify(value))?'busy_stale':'unexplained';
      expect(event.outcome).not.toBe('unexplained');
      return {...event,value};
    }finally{event.end_ms=performance.now();events.push(event);log(event);expect(event.end_ms-event.start_ms).toBeLessThan(30000);}
  };
  const cli=(client,args,options)=>invoke(client,args[0],()=>campaignCli(f,args),options);
  const tool=(session,client,method,args)=>invoke(client,method,()=>session.tool(method,args),{read:true});
  const checkpoint=async()=>{
    const after=bundleSnapshot(f);
    expect(Object.keys(after)).toHaveLength(500);
    for(const [name,before] of Object.entries(expected)){
      if(name!=='generated-0001'&&name!=='generated-0002')expect(after[name]).toEqual(before);
      else expect(after[name].payload_hash).toBe(before.payload_hash);
    }
    if(approved){expect(after['generated-0002'].text).toContain('Unique approval control.');expect(after['generated-0002'].actor).toBe('mcp:campaign-agent');}
    if(edited){expect(after['generated-0001'].text).toContain('Progress control edit');expect(after['generated-0001'].actor).toBe('cli');}
    const destination=path.join(f.home,'.claude/skills/generated-0003');
    expect(fs.existsSync(destination)).toBe(installed);
    if(installed)expect(hashTree(destination)).toBe(hashTree(path.join(f.root,'skills/active/meta/generated-0003')));
    if(requestId)expect((await proposer.tool('request_status',{id:requestId})).value.status).toBe(approved?'approved':'pending');
    for(const result of await quiescentChecks(args=>campaignCli(f,args)))expect(result.status==='fulfilled'&&result.value.ok).toBe(true);
    for(const base of ['private/local','registry'])expect(fs.readdirSync(path.join(f.root,base),{recursive:true}).filter(name=>/\.lock(?:\.recovery)?$/.test(name))).toEqual([]);
    log({type:'invariants',hashes:Object.fromEntries(Object.entries(after).map(([name,item])=>[name,item.hash])),approved,edited,installed});
    expected=after;
  };
  try{
    delete f.env.PITBOX_ACTOR;delete f.env.PITBOX_UI_BRIDGE;
    expect((await campaignCli(f,['registry','build','--yes'])).ok).toBe(true);
    proposer=campaignSession(f);await proposer.initialize();
    const proposal=await proposer.tool('propose_skill',{name:'generated-0002',agent:'campaign-agent',description:'Approval control',files:[{path:'SKILL.md',content:'---\nname: generated-0002\ndescription: Approval control\nmetadata:\n  author: example\n  version: 1.0.0\n  pitbox_schema_version: "1"\n---\n# generated-0002\nUnique approval control.\n'}]});
    expect(proposal.value.queued).toBe(true);requestId=proposal.value.request_id;
    const readerPause=seededPacing(53001,'reader'),proposerPause=seededPacing(53001,'proposer');
    const ownerPause=seededPacing(53001,'owner'),installerPause=seededPacing(53001,'installer');
    for(let round=0;round<2;round++){
      const start=events.length;
      let staleArgs;
      const owner=async()=>{
        const args=round?['edit','generated-0001','--description','Progress control edit']:['requests','approve',requestId];
        const result=await reviewedOperation((args,options)=>cli('owner',args,options),args,'loaded',ownerPause);
        expect(result.applied?.outcome).toBe('success');
        if(round){edited=true;staleArgs=result.applyArgs;}else approved=true;
        await cli('owner',['search','generated-0003','--k','1'],{read:true});
      };
      const installer=async()=>{
        const args=round?['deactivate-selected','--skills','generated-0003','--harness','claude-code']:['sync','generated-0003','--target','claude-code'];
        const result=await reviewedOperation((args,options)=>cli('installer',args,options),args,'loaded',installerPause);
        expect(result.applied?.outcome).toBe('success');installed=!round;
      };
      const reader=async offset=>{
        const method=['registry_search','skill_detail','registry_status'][offset%3];
        const args=method==='registry_search'?{query:'generated-0003',k:1}:{name:'generated-0003'};
        let session;
        try{
          await readPair(method,async()=>{
            await invoke('reader',method,async()=>{session=campaignSession(f);await session.initialize();return session.tool(method,args);},{read:true});return session;
          },async current=>tool(current,'reader',method,args),readerPause);
        }finally{await session?.close();}
      };
      const proposing=async()=>{await tool(proposer,'proposer','request_status',{id:requestId});};
      const outcomes=await loadedBatch({reader,proposer:proposing,owner,installer,readerPause,proposerPause});
      try{
        for(const result of outcomes)if(result.status==='rejected')throw result.reason;
        const batch=events.slice(start);expect(fourClientOverlap(batch)).not.toBeNull();
        for(const client of ['owner','installer'])expect(batch.some(e=>e.client===client&&e.write&&e.outcome==='success'&&batch.some(r=>['reader','proposer'].includes(r.client)&&r.read&&e.start_ms<r.end_ms&&r.start_ms<e.end_ms))).toBe(true);
        if(staleArgs){const committed=bundleSnapshot(f);expect((await cli('owner',staleArgs,{write:true})).outcome).toBe('busy_stale');expect(bundleSnapshot(f)).toEqual(committed);}
      }finally{await checkpoint();}
    }
    const ops=fs.readFileSync(path.join(f.root,'registry/operations.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    for(const [command,actor] of [['requests approve','mcp:campaign-agent'],['edit','cli'],['sync','cli'],['unsync','cli']])expect(ops.filter(op=>op.result===0&&op.command===command&&op.actor===actor)).toHaveLength(1);
  }catch(error){failure=error;}
  finally{
    try{await checkpoint();}catch(error){failure ||= error;}
    await proposer?.close();f.cleanup();log({type:'summary',status:failure?'fail':'pass'});
  }
  if(failure)throw failure;
},120000);
