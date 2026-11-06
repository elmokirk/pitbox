import {expect,it} from 'vitest';
import {readPair,loadedBatch,isLoadedClientRead} from './campaign-helper.mjs';

it('counts only successful loaded reads from the four real clients',()=>{
  const read={read:true,phase:'loaded',outcome:'success',client:'reader'};
  const genuine=['reader','proposer','owner','installer'].map(client=>({...read,client}));
  const excluded=[
    {...read,phase:'unloaded'},
    ...['busy_stale','intentional_conflict','rate_limit','unexplained',undefined].map(outcome=>({...read,outcome})),
    ...['registry_status','skill_detail','validate'].map(method=>({...read,client:'observer',method})),
    {...read,client:'unknown'},
    {...read,read:false}
  ];
  for(const event of genuine)expect(isLoadedClientRead(event)).toBe(true);
  for(const event of excluded)expect(isLoadedClientRead(event)).toBe(false);
  expect([...genuine,...excluded].filter(isLoadedClientRead)).toHaveLength(4);
});

it('sixty cold launches retain exactly twenty matching warm samples per method',async()=>{
  const counts=new Map();let launches=0,closed=0;
  for(let i=0;i<20;i++)for(const method of ['search','detail','status']){
    let primed=false;
    await readPair(method,async name=>{expect(name).toBe(method);launches++;primed=true;return {close:async()=>closed++};},async(_session,name)=>{
      expect(primed).toBe(true);expect(name).toBe(method);
      counts.set(name,(counts.get(name)||0)+1);
    });
  }
  expect(launches).toBe(60);expect(closed).toBe(60);
  expect([...counts.values()]).toEqual([20,20,20]);
});

it('keeps bounded independent readers alive while approval and installer retry',async()=>{
  let reads=0,status=0;
  const calls=[];
  const writer=command=>async()=>{
    let previews=0;
    const result=await reviewedOperation(async(args)=>{
      calls.push(args);
      if(!args.includes('--yes')&&++previews<4)return {outcome:'busy_stale'};
      return {outcome:'success',value:{data:{plan_ref:'a'.repeat(64)}}};
    },[command],'loaded',async()=>{await Promise.resolve();});
    expect(result.applied.outcome).toBe('success');
    expect(reads).toBeGreaterThan(0);expect(status).toBeGreaterThan(0);
  };
  const outcomes=await loadedBatch({reader:async()=>reads++,proposer:async()=>status++,owner:writer('requests'),installer:writer('sync'),readerPause:async()=>{},proposerPause:async()=>{}});
  expect(outcomes.every(r=>r.status==='fulfilled')).toBe(true);
  expect(reads).toBeGreaterThanOrEqual(3);expect(reads).toBeLessThanOrEqual(24);
  expect(status).toBeGreaterThanOrEqual(3);expect(status).toBeLessThanOrEqual(24);
  expect(calls.filter(args=>args.includes('--yes')).map(args=>args[0]).sort()).toEqual(['requests','sync']);
});
import {decodeToolReply,requireCampaignOutcome,reviewedOperation,quiescentChecks,fourClientOverlap,seededPacing} from './campaign-helper.mjs';

it('retries refused previews with independent seeded pacing, without applying a refused plan',async()=>{
  const delays=[],calls=[];let previews=0;
  const pacing=seededPacing(53001,'owner',async ms=>delays.push(ms));
  const invoke=async(args)=>{
    calls.push(args);
    if(!args.includes('--yes')&&++previews<3)return {outcome:'busy_stale'};
    return {outcome:'success',value:{data:{plan_ref:'a'.repeat(64)}}};
  };
  expect((await reviewedOperation(invoke,['edit','sample'],'loaded',pacing)).applied.outcome).toBe('success');
  expect(calls.filter(args=>args.includes('--yes'))).toHaveLength(1);
  expect(delays).toHaveLength(2);
  const again=[];const other=[];
  for(const [client,out] of [['owner',again],['installer',other]]){
    const wait=seededPacing(53001,client,async ms=>out.push(ms));await wait(0);await wait(1);
  }
  expect(delays).toEqual(again);expect(delays).not.toEqual(other);
  let count=0;
  await reviewedOperation(async()=>{count++;return {outcome:'busy_stale'};},[],'loaded',pacing);
  expect(count).toBe(8);
});

it('re-previews after a refused apply and never retries unclassified failures',async()=>{
  const calls=[];let applyCount=0,previewCount=0;
  const result=await reviewedOperation(async(args)=>{
    calls.push(args);
    if(args.includes('--yes'))return {outcome:++applyCount===1?'busy_stale':'success'};
    return {outcome:'success',value:{data:{plan_ref:String(++previewCount).repeat(64)}}};
  },['edit','sample'],'loaded',async()=>{});
  expect(result.applied.outcome).toBe('success');
  expect(calls[1].at(-1)).toBe('1'.repeat(64));expect(calls[3].at(-1)).toBe('2'.repeat(64));
  let waits=0;
  await expect(reviewedOperation(async()=>({outcome:'unexplained'}),[],'loaded',async()=>waits++)).rejects.toThrow();
  expect(waits).toBe(0);
});

it('preserves structured MCP tool failures but rejects protocol and malformed errors',()=>{
  const value={error:'Workspace busy: another writer holds ui-actions.lock',retry:'retry shortly'};
  expect(decodeToolReply({id:7,result:{isError:true,content:[{type:'text',text:JSON.stringify(value)}]}},'skill_detail')).toEqual({id:7,value});
  expect(()=>decodeToolReply({error:{message:'protocol failure'}},'skill_detail')).toThrow();
  expect(()=>decodeToolReply({result:{isError:true,content:[{text:'{}'}]}},'skill_detail')).toThrow();
  expect(()=>decodeToolReply({result:{content:[{text:'not JSON'}]}},'skill_detail')).toThrow();
});

it('allows only classified contention under load, never during unloaded checks',()=>{
  for(const outcome of ['busy_stale','intentional_conflict']){
    expect(()=>requireCampaignOutcome({outcome},'loaded')).not.toThrow();
    expect(()=>requireCampaignOutcome({outcome},'unloaded')).toThrow();
  }
  for(const outcome of ['rate_limit','unexplained',undefined])expect(()=>requireCampaignOutcome({outcome},'loaded')).toThrow();
  expect(()=>requireCampaignOutcome({outcome:'success'},'unloaded')).not.toThrow();
});

it('never applies a refused preview; successful previews keep their exact reviewed plan',async()=>{
  const calls=[];
  const busy=async args=>{calls.push(args);return {outcome:'busy_stale'};};
  expect(await reviewedOperation(busy,['edit','sample'],'loaded')).toEqual({applied:null});
  expect(calls).toHaveLength(1);
  await expect(reviewedOperation(busy,['edit','sample'],'unloaded')).rejects.toThrow();
  const plan='a'.repeat(64);
  const invoke=async args=>{calls.push(args);return args.includes('--yes')?{outcome:'busy_stale'}:{outcome:'success',value:{data:{plan_ref:plan}}};};
  expect((await reviewedOperation(invoke,['edit','sample'],'loaded')).applied.outcome).toBe('busy_stale');
  expect(calls.at(-1)).toEqual(['edit','sample','--yes','--expect',plan]);
  await expect(reviewedOperation(async()=>({outcome:'success',value:{data:{}}}),[],'loaded')).rejects.toThrow();
});

it('runs both final checks serially even when validation rejects',async()=>{
  const calls=[];let active=false;
  const checks=await quiescentChecks(async args=>{
    expect(active).toBe(false);active=true;calls.push(args);
    await Promise.resolve();active=false;
    if(args[0]==='validate')throw new Error('validation failed');
    return {ok:true};
  });
  expect(calls).toEqual([['validate'],['registry','check']]);
  expect(checks.map(r=>r.status)).toEqual(['rejected','fulfilled']);
});

it('proves four simultaneous operations even when the first requests do not overlap',()=>{
  const event=(client,start_ms,end_ms)=>({client,start_ms,end_ms,operation_id:`${client}:${start_ms}`});
  const events=[event('reader',0,1),event('reader',4,9),event('proposer',2,8),event('owner',3,7),event('installer',5,6)];
  expect(fourClientOverlap(events)).toMatchObject({start_ms:5,end_ms:6,operation_ids:['reader:4','proposer:2','owner:3','installer:5']});
  expect(fourClientOverlap(events.filter(e=>e.client!=='installer'))).toBeNull();
  expect(fourClientOverlap([event('reader',0,1),event('proposer',1,2),event('owner',0,3),event('installer',0,3)])).toBeNull();
});
