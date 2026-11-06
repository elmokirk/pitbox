import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';
import {campaignCli,campaignSession,bundleSnapshot,reviewedOperation,seededPacing,fourClientOverlap,quiescentChecks} from './campaign-helper.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';

// Explicit diagnostic only: it is not a shortened release campaign.
it.runIf(process.env.PITBOX_PACING_CONTROL==='1')('500-Skill four-client pacing positive control',async()=>{
  const file=new URL(`./results/pacing-${randomUUID()}.jsonl`,import.meta.url);
  fs.mkdirSync(new URL('./results/',import.meta.url),{recursive:true});
  const log=row=>fs.appendFileSync(file,JSON.stringify(row)+'\n');
  log({type:'start',source:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),seed:53001});
  const f=stressFixture({count:500}),sessions=[],events=[];
  let failure,installed=false,changes=0,sequence=0;
  const before=bundleSnapshot(f);
  const invoke=async(client,method,action,options={})=>{
    const event={client,method,start_ms:performance.now(),operation_id:++sequence,...options};
    try{
      const reply=await action(),value=reply.value??reply;
      const ok=!value.error&&!value.errors?.length&&value.ok!==false;
      event.outcome=ok?'success':/busy|another.*(?:running|active|holds)|retry shortly|plan changed|changed meanwhile/i.test(JSON.stringify(value))?'busy_stale':'unexplained';
      expect(event.outcome).not.toBe('unexplained');
      return {...event,value};
    }finally{event.end_ms=performance.now();events.push(event);log(event);expect(event.end_ms-event.start_ms).toBeLessThan(30000);}
  };
  try{
    delete f.env.PITBOX_ACTOR;delete f.env.PITBOX_UI_BRIDGE;
    expect((await campaignCli(f,['registry','build','--yes'])).ok).toBe(true);
    for(let i=0;i<2;i++){const session=campaignSession(f);sessions.push(session);await session.initialize();}
    for(const paced of [false,true]){
      const start=events.length,done={owner:false,installer:false};
      const reader=async(client,session)=>{
        const pause=seededPacing(53001,client);
        for(let i=0;i<12||(paced&&i<24&&(!done.owner||!done.installer));i++){
          if(paced&&i)await pause(2);
          await invoke(client,'registry_status',()=>session.tool('registry_status',{name:'generated-0003'}));
        }
      };
      const writer=async(client,args)=>{
        const result=await reviewedOperation((args,options)=>invoke(client,args[0],()=>campaignCli(f,args),options),args,'loaded',paced?seededPacing(53001,client):undefined);
        done[client]=result.applied?.outcome==='success';
        if(done[client]){changes++;if(client==='installer')installed=true;}
      };
      const outcomes=await Promise.allSettled([
        reader('reader',sessions[0]),reader('proposer',sessions[1]),
        writer('owner',['edit','generated-0001','--description',`Pacing control ${paced}`]),
        writer('installer',['sync','generated-0003','--target','claude-code'])
      ]);
      log({type:'control',paced,done,overlap:fourClientOverlap(events.slice(start))});
      for(const result of outcomes)if(result.status==='rejected')throw result.reason;
      expect(fourClientOverlap(events.slice(start))).not.toBeNull();
      if(paced)expect(done).toEqual({owner:true,installer:true});
      if(paced)for(const client of ['owner','installer']){
        expect(events.slice(start).some(event=>event.client===client&&event.write&&event.outcome==='success'&&events.slice(start).some(read=>['reader','proposer'].includes(read.client)&&read.start_ms<event.end_ms&&event.start_ms<read.end_ms)),'each committed apply overlaps an actual reader request').toBe(true);
      }
    }
  }catch(error){failure=error;}
  finally{
    try{
      const after=bundleSnapshot(f);
      expect(Object.keys(after)).toHaveLength(500);
      for(const [name,value] of Object.entries(before)){
        if(name!=='generated-0001')expect(after[name]).toEqual(value);
        else {expect(after[name].payload_hash).toBe(value.payload_hash);if(changes)expect(after[name].actor).toBe('cli');}
      }
      if(installed)expect(hashTree(path.join(f.home,'.claude/skills/generated-0003'))).toBe(hashTree(path.join(f.root,'skills/active/meta/generated-0003')));
      const checks=await quiescentChecks(args=>campaignCli(f,args));
      for(const check of checks)expect(check.status==='fulfilled'&&check.value.ok).toBe(true);
      const ops=fs.readFileSync(path.join(f.root,'registry/operations.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
      expect(ops.filter(op=>op.result===0&&op.actor==='cli'&&['edit','sync'].includes(op.command))).toHaveLength(changes);
      for(const base of ['private/local','registry'])expect(fs.readdirSync(path.join(f.root,base),{recursive:true}).filter(name=>/\.lock(?:\.recovery)?$/.test(name))).toEqual([]);
      log({type:'invariants',hashes:Object.fromEntries(Object.entries(after).map(([name,item])=>[name,item.hash])),changes,installed,status:'pass'});
    }catch(error){failure ||= error;}
    for(const session of sessions)await session.close();
    f.cleanup();log({type:'summary',status:failure?'fail':'pass'});
  }
  if(failure)throw failure;
},120000);
