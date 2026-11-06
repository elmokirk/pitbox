import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {stressFixture} from './stress/fixture.mjs';
import {installTargets,scanTargetInstallations} from '../scripts/lib/harness-paths.mjs';

const tool=(f,name,args)=>JSON.parse(f.mcp([{method:'tools/call',params:{name,arguments:args}}])[0].result.content[0].text);

it.each(['activate','deactivate','sync','unsync'])('derives approved %s completion from current state without writing request files',action=>{
  const f=stressFixture({count:1}),skill='generated-0000',targets=['pi','agents'];
  try{
    if(action==='activate')f.apply(['deactivate',skill]);
    if(action==='unsync')f.apply(['sync',skill,'--target',targets.join(',')]);
    const queued=tool(f,'lifecycle_request',{skill,action,targets}),id=queued.request_id;
    expect(tool(f,'request_status',{id})).toMatchObject({status:'pending',completed:false});
    f.apply(['requests','approve',id]);
    const file=path.join(f.root,'registry/_requests',id+'.json');
    const requestText=fs.readFileSync(file,'utf8'),mtime=fs.statSync(file).mtimeMs;
    const listed=()=>f.run(['requests','list']).data.decided.find(r=>r.id===id);
    expect(tool(f,'request_status',{id})).toMatchObject({status:'approved',completed:false});
    expect(listed()).toMatchObject({id,status:'approved',completed:false});
    if(action==='sync'||action==='unsync'){
      const args=target=>action==='sync'?['sync',skill,'--target',target]:['deactivate',skill,'--harness',target];
      f.apply(args(targets[0]));
      expect(tool(f,'request_status',{id}).completed).toBe(false);
      f.apply(args(targets[1]));
    }else f.apply([action,skill]);
    const status=tool(f,'request_status',{id});
    expect(status).toMatchObject({status:'approved',completed:true,next_step:expect.stringContaining('Approved and done:')});
    expect(status.next_step).toContain(skill);
    expect(listed()).toMatchObject({id,status:'approved',completed:true});
    expect(fs.readFileSync(file,'utf8')).toBe(requestText);expect(fs.statSync(file).mtimeMs).toBe(mtime);
  }finally{f.cleanup();}
});

it('never treats an invalid copy, unknown Skill, unscoped or unknown target request as completed',async()=>{
  const f=stressFixture({count:1});
  try{
    const dir=path.join(f.home,'.pi/agent/skills/generated-0000');fs.mkdirSync(dir,{recursive:true});
    const {requestCompleted}=await import('../scripts/lib/requests.mjs');
    const request={skill:'generated-0000',action:'sync',status:'approved',targets:['pi']};
    const context={installations:scanTargetInstallations(f.home),targets:installTargets(f.home)};
    for(const change of [{},{targets:[]},{targets:['unknown']},{skill:'missing'},{status:'pending'}])expect(requestCompleted({...request,...change},f.root,context)).toBe(false);
    expect(requestCompleted({...request,action:'unsync'},f.root,context)).toBe(false);
  }finally{f.cleanup();}
});

it('completion follows Codex aliases and linked target folders',async()=>{
  const f=stressFixture({count:1});
  try{
    f.apply(['sync','generated-0000','--target','agents']);
    const pi=path.join(f.home,'.pi/agent/skills');fs.rmSync(pi,{recursive:true});
    fs.symlinkSync(path.join(f.home,'.agents/skills'),pi,'junction');
    const {requestCompleted}=await import('../scripts/lib/requests.mjs');
    const context={installations:scanTargetInstallations(f.home),targets:installTargets(f.home)};
    for(const target of ['codex','pi']){
      const request={skill:'generated-0000',action:'sync',status:'approved',targets:[target]};
      expect(requestCompleted(request,f.root,context)).toBe(true);
      expect(requestCompleted({...request,action:'unsync'},f.root,context)).toBe(false);
    }
  }finally{f.cleanup();}
});
