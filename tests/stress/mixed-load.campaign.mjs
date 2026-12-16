import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';
import {bundleSnapshot,campaignCli,campaignSession,percentile95,requireCampaignOutcome,reviewedOperation,quiescentChecks,fourClientOverlap,seededPacing,readPair,loadedBatch,isLoadedClientRead} from './campaign-helper.mjs';
import {loadWorkspace,parseSkill} from '../../scripts/lib/workspace.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';
import {isInstalledFile} from '../../scripts/lib/copy-set.mjs';

const limits=JSON.parse(fs.readFileSync(new URL('./campaign-budgets.json',import.meta.url)));
const methods=['registry_search','skill_detail','registry_status'];
const readName='generated-0003',editName='generated-0001',proposalName='generated-0002',target='claude-code';
const argsFor=method=>method==='registry_search'?{query:readName,k:1}:{name:readName};
const proposalText=sequence=>`---\nname: ${proposalName}\ndescription: Campaign proposal ${sequence}\nmetadata:\n  author: example\n  version: 1.0.0\n  pitbox_schema_version: "1"\n---\n# ${proposalName}\nUnique proposal payload ${sequence}.\n`;
const success=value=>!value.error&&!(value.errors?.length)&&value.ok!==false;
const refusal=value=>/workspace-busy|cannot be activated from its current state|plan changed|changed meanwhile|another.*(?:running|active|holds)|registry busy|request queue busy|retry shortly/i.test(JSON.stringify(value));
const decidedApproval=value=>value.errors?.some(error=>/^request \S+ is already approved$/.test(error.message));
function assertRead(method,value){
  if(!success(value))return;
  if(method==='registry_search'||method==='search')expect(value.data.results.map(r=>r.name)).toContain(readName);
  // During a write, registry_status reports stale together with the running operation.
  if(method==='registry_status'){expect(value).toMatchObject({total:1,skills:[{name:readName}]});expect(value.stale).toBe(value.operation_running===true);}
  if(method==='skill_detail')expect(value).toMatchObject({name:readName,stale:false});
}

it('mixed-load campaign: three fixed seeds, four clients, hard acceptance budgets',async()=>{
  const started=performance.now(),runId=randomUUID(),source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
  const file=new URL(`campaign-${runId}.jsonl`,results);
  let seed=null,phase='unloaded',f,proposer,failure,sequence=0,proposalCount=0;
  let expected,installed=false,pendingApproval=null,ownerMode=0;
  const requests=new Map(),samples=new Map(),events=[];
  const totals={reads:0,write_attempts:0,successful_changes:0,intentional_conflicts:0,stale_replay_attempts:0,
    busy_stale:0,rate_limit:0,unexplained:0,owner:0,installer:0};
  const log=row=>fs.appendFileSync(file,JSON.stringify({run_id:runId,source_sha:source,seed,phase,...row})+'\n');
  const remaining=()=>limits.total_wall_ms-(performance.now()-started);
  const checkTime=()=>{if(remaining()<2*limits.operation_ms+10000)throw new Error('campaign total wall budget exhausted; incomplete');};
  log({type:'start',seeds:limits.seeds,versions:{node:process.version,npm:execFileSync(process.platform==='win32'?'npm.cmd':'npm',['--version'],{encoding:'utf8',shell:process.platform==='win32'}).trim(),vitest:JSON.parse(fs.readFileSync(new URL('../../node_modules/vitest/package.json',import.meta.url))).version,installer:'isolatedCli fake installer (offline)'},os:{platform:os.platform(),release:os.release(),arch:os.arch()},tracked_dirty:Boolean(execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim()),cache:{filesystem:'OS-managed; not flushed',compile_cache:'Node default; inherited NODE_DISABLE_COMPILE_CACHE recorded',disabled:process.env.NODE_DISABLE_COMPILE_CACHE||null},limits});

  async function operation(client,method,transport,timing,action,{write=false,intentional=false,read=false,requestId,skill,planRef}={}){
    checkTime();
    const event={type:'operation',operation_id:`${runId}:${++sequence}`,client,method,transport,timing,start_ms:performance.now()-started,start_at:new Date().toISOString(),phase,seed,write,read,request_id:requestId,skill,expected_plan_ref:planRef};
    log({...event,type:'operation_start'});
    if(write&&phase==='loaded')totals.write_attempts++;
    if(intentional)totals.stale_replay_attempts++;
    try{
      const reply=await action(),value=reply?.value??reply;
      event.rpc_id=reply?.id;event.request_id ||= value.request_id||value.id;event.plan_ref=value.data?.plan_ref;
      if(success(value))event.outcome='success';
      else if(/rate limit/i.test(JSON.stringify(value))){event.outcome='rate_limit';totals.rate_limit++;}
      else if(intentional&&method==='requests'?decidedApproval(value):refusal(value)){
        event.outcome=intentional?'intentional_conflict':'busy_stale';
        totals[event.outcome==='intentional_conflict'?'intentional_conflicts':'busy_stale']++;
      }
      else throw new Error(`unexplained ${transport} ${method} failure: ${JSON.stringify(value?.errors??value).slice(0,400)}`);
      if(intentional&&event.outcome!=='intentional_conflict')throw new Error('stale reviewed apply was not refused');
      if(read&&client!=='observer')assertRead(method,value);
      if(isLoadedClientRead(event))totals.reads++;
      event.value=value;
      return event;
    }catch(error){event.outcome='unexplained';totals.unexplained++;throw error;}
    finally{
      event.end_ms=performance.now()-started;event.end_at=new Date().toISOString();event.duration_ms=event.end_ms-event.start_ms;events.push(event);
      const safe={...event};delete safe.value;log(safe);
      if(read&&client!=='observer'&&event.outcome==='success'){const key=[phase,transport,timing,method].join('/');if(!samples.has(key))samples.set(key,[]);samples.get(key).push(event.duration_ms);}
      expect(event.duration_ms,'single operation deadline').toBeLessThanOrEqual(limits.operation_ms);
    }
  }
  const cli=(client,args,options={})=>operation(client,args[0],'cli','cold-process',()=>campaignCli(f,args),{
    requestId:args[0]==='requests'?args[2]:undefined,
    skill:client==='installer'?readName:args[0]==='requests'?proposalName:editName,
    planRef:args.includes('--expect')?args[args.indexOf('--expect')+1]:undefined,...options
  });
  const tool=(session,client,method,args,timing='warm')=>operation(client,method,'mcp',timing,()=>session.tool(method,args),{read:method!=='propose_skill'});
  async function coldAndWarm(method,pause){
    let reader;
    try{
      await readPair(method,async()=>{
        const cold=await operation('reader',method,'mcp','cold',async()=>{
          reader=campaignSession(f);await reader.initialize();return reader.tool(method,argsFor(method));
        },{read:true});
        requireCampaignOutcome(cold,phase);
        return reader;
      },async(session,name)=>{const result=await tool(session,'reader',name,argsFor(name));requireCampaignOutcome(result,phase);},pause);
    }finally{await reader?.close();}
  }
  async function propose(){
    expect(proposalCount).toBeLessThan(4);
    const number=++proposalCount;
    const result=await operation('proposer','propose_skill','mcp','warm',()=>proposer.tool('propose_skill',{name:proposalName,description:`Campaign proposal ${number}`,agent:'campaign-agent',files:[{path:'SKILL.md',content:proposalText(number)}]}));
    expect(result.value.queued).toBe(true);
    requests.set(result.value.request_id,{status:'pending',text:proposalText(number)});
    pendingApproval=result.value.request_id;
  }
  async function reviewed(client,args,pacing){
    return reviewedOperation((args,options)=>cli(client,args,options),args,phase,pacing);
  }
  function changed(client){totals.successful_changes++;totals[client]++;}

  // A quiescent checkpoint accounts for every outcome, including failed and refused
  // commands. No catch can skip it. Full hashes cover all 500 bundles, not SKILL.md alone.
  async function integrity(batchStart,allowed=new Map()){
    const after=bundleSnapshot(f);
    expect(Object.keys(after).sort()).toEqual(Object.keys(expected).sort());
    expect(Object.keys(after)).toHaveLength(500);
    for(const [name,before] of Object.entries(expected)){
      if(!allowed.has(name))expect(after[name],`unchanged bundle ${name}`).toEqual(before);
      else {
        expect(after[name].payload_hash,`unmodified bundle files ${name}`).toBe(before.payload_hash);
        const metadata=item=>{const result=structuredClone(item.manifest);delete result.version;delete result.lifecycle;delete result.enabled;delete result.provenance_meta.updated_at;delete result.provenance_meta.updated_by;delete result.provenance_meta.reviewed;return result;};
        expect(metadata(after[name])).toEqual(metadata(before));
        allowed.get(name)(after[name],before);
      }
    }
    const destination=path.join(f.targets.find(t=>t.id===target).destination,readName);
    expect(fs.existsSync(destination)).toBe(installed);
    if(installed){
      const record=loadWorkspace(f.root).find(r=>r.manifest.name===readName);
      expect(hashTree(destination)).toBe(hashTree(record.dir,{include:isInstalledFile}));
    }
    for(const base of ['private/local','registry']){
      const dir=path.join(f.root,base);
      if(fs.existsSync(dir))expect(fs.readdirSync(dir,{recursive:true}).filter(name=>/\.lock(?:\.recovery)?$/.test(name)),'no orphan lock').toEqual([]);
    }
    for(const [id,request] of requests){
      const status=await tool(proposer,'observer','request_status',{id});
      expect(status.value.status).toBe(request.status);
    }
    const detail=await tool(proposer,'observer','skill_detail',{name:editName});
    const edited=after[editName];
    if(edited.manifest.enabled===false){
      expect(detail.value).toMatchObject({name:editName,state:'off',servable:false});
      for(const field of ['skill_md_excerpt','version','lifecycle'])expect(detail.value).not.toHaveProperty(field);
    }else{
      expect(detail.value).toMatchObject({name:editName,version:String(edited.version),lifecycle:edited.lifecycle,stale:false});
      expect(detail.value.skill_md_excerpt).toBe(edited.text.slice(0,4000));
    }
    expect((await cli('observer',['validate'])).value.ok).toBe(true);
    expect((await cli('observer',['registry','check'])).value.ok).toBe(true);
    const opsFile=path.join(f.root,'registry/operations.jsonl');
    const ops=fs.existsSync(opsFile)?fs.readFileSync(opsFile,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
    for(const event of events.slice(batchStart).filter(e=>e.write)){
      const actor=event.method==='requests'?'mcp:campaign-agent':'cli';
      const command=event.method==='requests'?'requests approve':event.method==='deactivate-selected'?'unsync':event.method;
      const committed=ops.some(entry=>entry.result===0&&entry.actor===actor&&entry.command===command&&entry.skill===event.skill&&Date.parse(entry.ts)>=Date.parse(event.start_at)&&Date.parse(entry.ts)<=Date.parse(event.end_at));
      expect(committed,`operation actor/receipt ${event.operation_id}`).toBe(event.outcome==='success');
    }
    const hashes=Object.fromEntries(Object.entries(after).map(([name,item])=>[name,item.hash]));
    log({type:'invariants',operation_ids:events.slice(batchStart).map(e=>e.operation_id),canonical_hashes:hashes,installed,requests:[...requests].map(([id,r])=>({id,status:r.status})),status:'pass'});
    expected=after;
  }

  try{
    f=stressFixture({count:500});expected=bundleSnapshot(f);
    delete f.env.PITBOX_ACTOR;delete f.env.PITBOX_UI_BRIDGE;
    expect((await campaignCli(f,['registry','build','--yes'])).ok).toBe(true);
    expect(await campaignCli(f,['scan','--all'])).toMatchObject({ok:true,data:{recorded:500}});
    proposer=campaignSession(f);await proposer.initialize();
    expect((await tool(proposer,'proposer','registry_status',{name:readName},'priming')).outcome).toBe('success');
    await propose();
    // Twenty independent cold launches per reported method; warm requests reuse
    // that initialized process after its first completed tool request.
    for(let i=0;i<20;i++){
      for(const method of methods)await coldAndWarm(method);
      await cli('owner',['search',readName,'--k','1'],{read:true});
      await tool(proposer,'proposer','request_status',{id:pendingApproval});
    }
    await integrity(0);
    phase='loaded';
    for(const fixedSeed of limits.seeds){
      seed=fixedSeed;
      const seedStart=performance.now(),seedEvents=events.length;
      let round=0,state=seed;
      const readerPause=seededPacing(seed,'reader'),proposerPause=seededPacing(seed,'proposer');
      const ownerPause=seededPacing(seed,'owner'),installerPause=seededPacing(seed,'installer');
      // Seed controls method order and unique write payloads; no random retries.
      while(performance.now()-seedStart<limits.seed_duration_ms){
        checkTime();state=(Math.imul(state,1664525)+1013904223)>>>0;
        const batchStart=events.length,allowed=new Map();
        let staleApply;
        const approveId=pendingApproval;
        const owner=async()=>{
          let args,mode;
          if(approveId){args=['requests','approve',approveId];mode='approval';}
          else {mode=ownerMode%10===8?'deactivate':ownerMode%10===9?'activate':'edit';args=mode==='edit'?['edit',editName,'--description',`Seed ${seed} round ${round} value ${state}`]:[mode,editName];}
          const {applied,applyArgs}=await reviewed('owner',args,ownerPause);
          if(applied?.outcome==='success'){
            changed('owner');
            // Every reviewed owner change gets a stale replay that must be refused.
            staleApply=applyArgs;
            if(mode==='approval'){
              const request=requests.get(approveId);request.status='approved';pendingApproval=null;
              allowed.set(proposalName,(after,before)=>{
                const planned=parseSkill(request.text);planned.frontmatter.metadata.version=after.version;
                planned.frontmatter.metadata.pitbox_updated_at=after.manifest.provenance_meta.updated_at.slice(0,10);
                expect(parseSkill(after.text)).toEqual(planned);expect(after.actor).toBe('mcp:campaign-agent');
                expect(after.lifecycle).toBe(before.lifecycle);
              });
            }else{
              ownerMode++;
              allowed.set(editName,(after,before)=>{
                expect(after.actor).toBe('cli');
                if(mode==='edit'){
                  const planned=parseSkill(before.text);planned.frontmatter.description=args.at(-1);planned.frontmatter.metadata.version=after.version;
                  planned.frontmatter.metadata.pitbox_updated_at=after.manifest.provenance_meta.updated_at.slice(0,10);
                  expect(parseSkill(after.text)).toEqual(planned);expect(after.version).not.toBe(before.version);expect(after.lifecycle).toBe(before.lifecycle);
                }
                else {expect(after.text).toBe(before.text);expect(after.lifecycle).toBe('active');expect(after.manifest.enabled===false).toBe(mode==='deactivate');} // deactivate keeps the Skill in place, Off
              });
            }
          }
          await cli('owner',['search',readName,'--k','1'],{read:true});
        };
        const installer=async()=>{
          const args=installed?['deactivate-selected','--skills',readName,'--harness',target]:['sync',readName,'--target',target];
          const {applied}=await reviewed('installer',args,installerPause);
          if(applied?.outcome==='success'){installed=!installed;changed('installer');}
        };
        const proposing=async()=>{
          // Four total, one agent label, same workspace/rate-limit ledger across seeds.
          if(proposalCount<4&&!pendingApproval&&!approveId)await propose();
          const id=[...requests.keys()].at(-1);
          await tool(proposer,'proposer','request_status',{id});

        };
        const reading=async offset=>coldAndWarm(methods[(state+offset)%3],readerPause);
        // All four logical clients start together. Await settlement before integrity,
        // even if one rejects, so no detached writer races the assertions/cleanup.
        let outcomes;
        try{
          outcomes=await loadedBatch({reader:reading,proposer:proposing,owner,installer,readerPause,proposerPause});
          // Canonical reads acquire the same lock as the installer. Compare the
          // entire committed state only after every loaded client has settled.
          if(staleApply){
            const committed=bundleSnapshot(f);
            await cli('owner',staleApply,{write:true,intentional:true});
            expect(bundleSnapshot(f)).toEqual(committed);
          }
        }
        finally{await integrity(batchStart,allowed);}
        for(const result of outcomes)if(result.status==='rejected')throw result.reason;
        const overlap=fourClientOverlap(events.slice(batchStart));
        expect(overlap,'four actual operations overlap').not.toBeNull();
        log({type:'four_client_overlap',...overlap});
        round++;
      }
      const active=events.slice(seedEvents).filter(e=>e.phase==='loaded'&&e.client!=='observer');
      const overlap=active.filter(a=>a.write&&a.outcome==='success'&&active.some(b=>b.read&&['reader','proposer'].includes(b.client)&&a.start_ms<b.end_ms&&b.start_ms<a.end_ms));
      expect(new Set(overlap.map(e=>e.client)).size,'both successful writers overlap actual reader operations').toBe(2);
      log({type:'seed_complete',duration_ms:performance.now()-seedStart,rounds:round,overlapping_write_ids:overlap.map(e=>e.operation_id)});
    }
    expect(totals.reads).toBeGreaterThanOrEqual(200);expect(totals.write_attempts).toBeGreaterThanOrEqual(40);
    expect(totals.successful_changes).toBeGreaterThanOrEqual(20);expect(totals.intentional_conflicts).toBeGreaterThanOrEqual(20);
    expect(totals.stale_replay_attempts).toBe(totals.owner);
    expect(totals.intentional_conflicts).toBe(totals.stale_replay_attempts);
    expect(totals.owner).toBeGreaterThanOrEqual(5);expect(totals.installer).toBeGreaterThanOrEqual(5);
    expect(totals.unexplained).toBe(0);expect(proposalCount).toBe(4);
    expect([...requests.values()].every(request=>request.status==='approved'),'all four proposals approved').toBe(true);
    for(const load of ['unloaded','loaded']){
      const classes=[...methods.flatMap(method=>['cold','warm'].map(timing=>[load,'mcp',timing,method].join('/'))),`${load}/mcp/warm/request_status`,`${load}/cli/cold-process/search`];
      for(const key of classes){
        const values=samples.get(key)||[],p95=percentile95(values);
        const budget=key.includes('/warm/')?(load==='loaded'?limits.warm_loaded_p95_ms:limits.warm_unloaded_p95_ms):limits.cold_p95_ms;
        log({type:'latency',class:key,samples:values.length,p95_ms:p95,budget_ms:budget});
        expect(p95,key).toBeLessThanOrEqual(budget);
      }
    }
  }catch(error){failure=error;}
  finally{
    // Retain JSONL on every exit; cleanup never removes evidence.
    try{
      let checks=[];
      if(f){
        checks=await quiescentChecks(args=>campaignCli(f,args));
        log({type:'final_checks',checks:checks.map((result,i)=>({command:i?'registry check':'validate',ok:result.status==='fulfilled'&&result.value.ok===true}))});
      }
      if(f&&proposer&&expected)await integrity(events.length);
      for(const result of checks)expect(result.status==='fulfilled'&&result.value.ok===true).toBe(true);
    }
    catch(error){failure ||= error;}
    finally{
      try{await proposer?.close();f?.cleanup();}catch(error){failure ||= error;}
      const duration=performance.now()-started;
      if(duration>limits.total_wall_ms)failure ||= new Error('total wall budget exceeded, including cleanup');
      for(const [key,values] of samples)log({type:'sample_inventory',class:key,samples:values.length,complete:values.length>=20,p95_ms:values.length>=20?percentile95(values):null});
      log({type:'summary',status:failure?'fail':'pass',failure:failure?'See failing assertion in test output; no raw paths retained':null,totals,proposals:proposalCount,duration_ms:duration});
    }
  }
  if(failure)throw failure;
});
