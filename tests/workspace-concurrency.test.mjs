import fs from 'node:fs';
import path from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';
import {spawnSync} from 'node:child_process';
import {isolatedCli,cli} from './fixtures/isolated-cli.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {replaceDirectoryFromCopy} from '../scripts/lib/directory-swap.mjs';
import {acquireLock} from '../scripts/lib/concurrency.mjs';
import {hashTree} from '../scripts/lib/hashing.mjs';
import {loadWorkspace} from '../scripts/lib/workspace.mjs';
import {skipNonInstalledEntry} from '../scripts/lib/copy-set.mjs';
import {recordReviewed} from './fixtures/reviewed.mjs';

const fixtures=[];
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.resetModules();for(const f of fixtures.splice(0))f.cleanup();});
function fixture(){
  const f=isolatedCli(),seed=createWorkspaceFixture();fixtures.push(f);
  try{fs.cpSync(seed,f.root,{recursive:true});}finally{fs.rmSync(seed,{recursive:true,force:true});}
  fs.mkdirSync(path.join(f.home,'.agents/skills'),{recursive:true});
  // MCP serves Skill text and metadata only for reviewed Skills (plan 0.1.1 E5).
  recordReviewed(f.root);
  return f;
}
function raw(f,args){
  const result=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000});
  expect(result.error).toBeUndefined();
  const reply=JSON.parse(result.stdout);
  expect(result.status).toBe(reply.ok?0:1);
  return reply;
}
function proposal(f,extraFiles=[]){
  const content=fs.readFileSync(path.join(f.root,'skills/active/meta/sample-skill/SKILL.md'),'utf8').replace('# sample-skill','# Approved winner');
  const [reply]=f.mcp([{method:'tools/call',params:{name:'propose_skill',_meta:{clientInfo:{name:'claude-code'}},arguments:{name:'sample-skill',agent:'fixture-agent',description:'Reviewed change',files:[{path:'SKILL.md',content},...extraFiles]}}}]);
  const request=JSON.parse(reply.result.content[0].text);expect(request.queued).toBe(true);
  return request.request_id;
}
it('blocks competing writes and reads the complete published bundle while the lock is held',()=>{
  const f=fixture(),id=proposal(f);
  const commands=[['requests','approve',id],['edit','sample-skill','--description','Losing edit'],['sync','sample-skill','--target','agents'],['edit','sample-helper','--description','Independent progress']];
  const plans=commands.map(args=>f.run(args).data.plan_ref);
  const logFile=path.join(f.root,'registry/operations.jsonl'),logBefore=fs.readFileSync(logFile,'utf8');
  const live=path.join(f.root,'skills/active/meta/sample-skill'),source=path.join(f.base,'candidate');
  fs.cpSync(live,source,{recursive:true});fs.writeFileSync(path.join(source,'unique.txt'),'committed winner');
  const expected=hashTree(source),other=hashTree(path.join(f.root,'skills/active/meta/sample-helper'));
  const lock=acquireLock(path.join(f.root,'private/local/ui-actions.lock'));
  let replies=[],outcomes=[],gap=false;
  try{
    replaceDirectoryFromCopy({source,destination:live,stagingRoot:path.join(f.root,'registry/_edits'),copy:(a,b)=>fs.cpSync(a,b,{recursive:true}),rename(from,to){
      if(from===live)outcomes=commands.map((args,i)=>raw(f,[...args,'--yes','--expect',plans[i]]));
      fs.renameSync(from,to);
      if(to!==live)return;
      gap=true;
      replies.push(raw(f,['search','sample']));
      const messages=f.mcp(['skill_detail','registry_status'].map(name=>({method:'tools/call',params:{name,arguments:{name:'sample-skill'}}})));
      replies.push(...messages.map(message=>JSON.parse(message.result.content[0].text)));
    }});
  }finally{
    lock.release();
    // Integrity checks run even when the overlap itself throws.
    expect(loadWorkspace(f.root).map(r=>r.manifest.name).sort()).toEqual(['sample-helper','sample-skill']);
    expect(hashTree(live)).toBe(expected);
    expect(hashTree(path.join(f.root,'skills/active/meta/sample-helper'))).toBe(other);
    expect(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(f.root,'registry/_requests',id+'.json'))).status).toBe('pending');
    expect(fs.existsSync(path.join(f.home,'.agents/skills/sample-skill'))).toBe(false);
    expect(fs.readFileSync(logFile,'utf8')).toBe(logBefore);
    expect(f.run(['validate']).ok).toBe(true);
    f.apply(['registry','build']);expect(f.run(['registry','check']).ok).toBe(true);
  }
  expect(gap).toBe(true);
  expect(replies[0]).toMatchObject({ok:true,data:expect.not.objectContaining({operation_running:true})});
  // The swapped-in bytes were never scanned, so the review gate shows name and state only (plan 0.1.1 E5);
  // the read still answers while the lock is held.
  expect(replies[1]).toMatchObject({name:'sample-skill',state:'scan-stale',servable:false});
  expect(replies[1]).not.toHaveProperty('error');
  expect(replies[2]).toMatchObject({total:1,stale:false,skills:[{name:'sample-skill'}]});
  for(const outcome of outcomes){expect(outcome.ok).toBe(false);expect(JSON.stringify(outcome.errors)).toMatch(/busy|running/i);}
  recordReviewed(f.root,['sample-skill']);
  const [reply]=f.mcp([{method:'tools/call',params:{name:'skill_detail',arguments:{name:'sample-skill'}}}]);
  expect(JSON.parse(reply.result.content[0].text)).toMatchObject({name:'sample-skill',stale:false});
  f.apply(commands[3]);
  expect(hashTree(live)).toBe(expected);
  expect(hashTree(path.join(f.root,'skills/active/meta/sample-helper'))).not.toBe(other);
});

it('rejects stale sync prereads under the action lock and preserves the committed edit',async()=>{
  const f=fixture(),args=['sync','sample-skill','--target','agents'];
  const preview=f.run(args),bundle=path.join(f.root,'skills/active/meta/sample-skill');
  for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME','PITBOX_DEBUG','PITBOX_NPM_CLI_DIR'])vi.stubEnv(key,f.env[key]);
  vi.resetModules();
  const {syncCommand}=await import('../scripts/commands/sync.mjs');
  const open=fs.openSync;let winnerHash,interleaved=false;
  vi.spyOn(fs,'openSync').mockImplementation((file,flags,...rest)=>{
    if(String(file).endsWith(path.join('sync-runs','install.lock'))&&flags==='wx'&&!interleaved){
      interleaved=true;f.apply(['edit','sample-skill','--description','Committed before sync lock']);winnerHash=hashTree(bundle);
    }
    return open(file,flags,...rest);
  });
  try{await expect(syncCommand('sample-skill',{target:'agents',json:true,yes:true,expect:preview.data.plan_ref})).rejects.toThrow(/Plan changed/);}
  finally{
    expect(interleaved).toBe(true);expect(hashTree(bundle)).toBe(winnerHash);
    expect(fs.existsSync(path.join(f.home,'.agents/skills/sample-skill'))).toBe(false);
    expect(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(false);
    expect(fs.existsSync(path.join(f.root,'private/local/sync-runs/install.lock'))).toBe(false);
    expect(f.run(['validate']).ok).toBe(true);expect(f.run(['registry','check']).ok).toBe(true);
  }
});

it('holds the canonical lock from sync revalidation through the last installed byte',async()=>{
  const f=fixture(),bundle=path.join(f.root,'skills/active/meta/sample-skill');
  const manifest=path.join(bundle,'skill.yaml');
  fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, pi]'));
  fs.appendFileSync(path.join(f.root,'registry/harnesses.yaml'),'  pi: {enabled: true}\n');
  fs.mkdirSync(path.join(f.home,'.pi/agent/skills'),{recursive:true});
  const preview=f.run(['sync','sample-skill','--target','pi']);
  const editArgs=['edit','sample-skill','--description','Losing writer'],editPlan=f.run(editArgs).data.plan_ref;
  const before=hashTree(bundle);
  for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME'])vi.stubEnv(key,f.env[key]);
  vi.resetModules();
  const {syncCommand}=await import('../scripts/commands/sync.mjs');
  const copy=fs.copyFileSync;let refusal;
  vi.spyOn(fs,'copyFileSync').mockImplementation((from,to,...rest)=>{
    if(!refusal&&String(to).includes('.pitbox-install-'))refusal=raw(f,[...editArgs,'--yes','--expect',editPlan]);
    return copy(from,to,...rest);
  });
  vi.spyOn(console,'log').mockImplementation(()=>{});
  try{await syncCommand('sample-skill',{target:'pi',json:true,yes:true,expect:preview.data.plan_ref});}
  finally{
    expect.soft(hashTree(bundle)).toBe(before);
    // A global copy holds the installed file set, without skill.yaml (plan 0.1.1 B2).
    expect.soft(hashTree(path.join(f.home,'.pi/agent/skills/sample-skill'))).toBe(hashTree(bundle,{skip:skipNonInstalledEntry}));
    expect.soft(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(false);
    expect.soft(fs.existsSync(path.join(f.root,'private/local/sync-runs/install.lock'))).toBe(false);
    expect.soft(f.run(['validate']).ok).toBe(true);
  }
  expect(refusal.ok).toBe(false);expect(JSON.stringify(refusal.errors)).toMatch(/busy|running/i);
  expect(f.run(['ops','log','100']).data.entries.filter(entry=>entry.command==='edit')).toEqual([]);
});

it('keeps a confirmed Off edit from racing a bulk installation',async()=>{
  const f=fixture(),name='sample-skill',bundle=path.join(f.root,'skills/active/meta',name);
  const manifest=path.join(bundle,'skill.yaml'),proposal=path.join(f.base,'off.yaml');
  const destination=path.join(f.home,'.pi/agent/skills',name);
  const original=fs.readFileSync(manifest,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, pi]');
  fs.writeFileSync(manifest,original);
  fs.writeFileSync(proposal,original+'enabled: false\n');
  fs.appendFileSync(path.join(f.root,'registry/harnesses.yaml'),'  pi: {enabled: true}\n');
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  const edit=['edit',name,'--file','skill.yaml','--content-file',proposal];
  const reviewedEdit=[...edit,'--yes','--expect',f.run(edit).data.plan_ref];
  const {plan_ref}=f.run(['sync-all','--skills',name,'--target','pi']).data;
  for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME'])vi.stubEnv(key,f.env[key]);
  vi.resetModules();
  const {syncAllCommand}=await import('../scripts/commands/sync.mjs');
  const copy=fs.copyFileSync;
  let attemptedEdit;
  vi.spyOn(fs,'copyFileSync').mockImplementation((from,to,...rest)=>{
    if(!attemptedEdit&&String(to).includes('.pitbox-install-'))attemptedEdit=raw(f,reviewedEdit);
    return copy(from,to,...rest);
  });
  const output=vi.spyOn(console,'log').mockImplementation(()=>{});
  const exitCode=process.exitCode;
  try{
    await syncAllCommand({skills:name,target:'pi',yes:true,json:true,expect:plan_ref});
    const {ok,actions}=JSON.parse(output.mock.calls.at(-1)[0]);
    const current=loadWorkspace(f.root).find(record=>record.manifest.name===name);
    expect.soft(current.manifest.enabled===false&&fs.existsSync(destination)).toBe(false);
    expect.soft(attemptedEdit).toMatchObject({ok:false,errors:[{
      code:'workspace-busy',message:expect.stringContaining('Pitbox runs one write at a time.'),hint:'Run pitbox status to follow it.'
    }]});
    expect.soft(ok).toBe(true);
    expect.soft(actions[0]).toMatchObject({result:'completed',applied:[name]});
    expect(fs.readFileSync(path.join(destination,'SKILL.md'),'utf8')).toBe(fs.readFileSync(path.join(bundle,'SKILL.md'),'utf8'));
  }finally{process.exitCode=exitCode;}
});


it('applies a proposal once, rejects overlapping and duplicate approvals and makes progress on an independent Skill',async()=>{
  const f=fixture(),id=proposal(f),args=['requests','approve',id],plan=f.run(args).data.plan_ref;
  const bundle=path.join(f.root,'skills/active/meta/sample-skill');
  const beforeOther=hashTree(path.join(f.root,'skills/active/meta/sample-helper'));
  for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME'])vi.stubEnv(key,f.env[key]);
  vi.resetModules();
  const {writeRequestDecision}=await import('../scripts/commands/requests.mjs');
  const rename=fs.renameSync;let overlap;
  vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{
    if(to===path.join(f.root,'registry/_requests',id+'.json'))overlap=raw(f,[...args,'--yes','--expect',plan]);
    return rename(from,to);
  });
  const applied=writeRequestDecision(id,'approved',[],'',{json:true,yes:true,expect:plan}),winner=hashTree(bundle);
  let duplicate;
  try{duplicate=raw(f,[...args,'--yes','--expect',plan]);}
  finally{
    expect(applied.decision.status).toBe('approved');expect(hashTree(bundle)).toBe(winner);
    expect(hashTree(path.join(f.root,'skills/active/meta/sample-helper'))).toBe(beforeOther);
    expect(JSON.parse(fs.readFileSync(path.join(f.root,'registry/_requests',id+'.json'))).status).toBe('approved');
    const entries=f.run(['ops','log','100']).data.entries.filter(e=>e.command==='requests approve');
    expect(entries).toHaveLength(1);expect(entries[0]).toMatchObject({actor:'mcp:claude-code',result:0});
    expect(f.run(['validate']).ok).toBe(true);expect(f.run(['registry','check']).ok).toBe(true);
  }
  expect(overlap.ok).toBe(false);expect(JSON.stringify(overlap.errors)).toMatch(/busy|running|plan-stale/i);
  expect(duplicate.ok).toBe(false);expect(JSON.stringify(duplicate.errors)).toMatch(/already approved|changed/i);
  f.apply(['edit','sample-helper','--description','Independent progress']);
  expect(hashTree(bundle)).toBe(winner);
  expect(hashTree(path.join(f.root,'skills/active/meta/sample-helper'))).not.toBe(beforeOther);
});

it('keeps synthetic Pack integrity during a confirmed writer and fresh CLI/MCP reads',async()=>{
  const f=fixture(),names=['sample-skill','sample-helper'];
  const canonical=path.join(f.root,'skills'),bundle=path.join(canonical,'active/meta/sample-skill');
  const helper=path.join(canonical,'active/meta/sample-helper'),reference=path.join(bundle,'references/guide.txt');
  fs.mkdirSync(path.dirname(reference));fs.writeFileSync(reference,'old reference');
  // Two tiny canonical Skills, one Pack, and copies in two isolated harnesses.
  for(const target of [path.join(f.home,'.agents/skills'),path.join(f.env.XDG_CONFIG_HOME,'opencode/skills')]){
    for(const name of names)fs.cpSync(path.join(canonical,'active/meta',name),path.join(target,name),{recursive:true});
  }
  const packFile=path.join(f.root,'registry/packs.yaml');
  fs.writeFileSync(packFile,'schema_version: 1\npacks:\n  - name: fixture-pack\n    description: Synthetic shortlist\n    members: [sample-skill, sample-helper]\n');
  f.apply(['registry','build']);
  const packBefore=fs.readFileSync(packFile),pack=f.run(['pack','list']).data;
  expect(pack.packs).toEqual([{name:'fixture-pack',description:'Synthetic shortlist',members:names}]);
  expect(f.run(['pack','show','fixture-pack']).data.pack).toMatchObject({members:names,missing_members:[]});
  const readMcp=()=>f.mcp([
    ['skill_detail',{name:'sample-skill'}],['registry_status',{}],
    ['registry_search',{query:'sample'}],['pack_list',{}]
  ].map(([name,args])=>({method:'tools/call',params:{name,arguments:args}}))).map(reply=>{
    expect(reply.error).toBeUndefined();
    return JSON.parse(reply.result.content[0].text);
  });
  recordReviewed(f.root);
  const initial=readMcp();
  expect(initial[0]).toMatchObject({version:'1.0.0',source:'live',stale:false});
  expect(initial[3]).toMatchObject({ok:true,data:pack});
  expect(f.run(['validate']).ok).toBe(true);expect(f.run(['registry','check']).ok).toBe(true);
  const id=proposal(f,[{path:'references/guide.txt',content:'new reference'}]);
  const args=['requests','approve',id],plan=f.run(args).data.plan_ref;
  const before=hashTree(bundle),other=hashTree(helper),harnesses=hashTree(f.home);
  const requestFile=path.join(f.root,'registry/_requests',id+'.json'),requestBefore=fs.readFileSync(requestFile);
  const logFile=path.join(f.root,'registry/operations.jsonl'),logBefore=fs.readFileSync(logFile);
  for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME'])vi.stubEnv(key,f.env[key]);
  vi.resetModules();
  const {writeRequestDecision}=await import('../scripts/commands/requests.mjs');
  const rename=fs.renameSync;
  let overlap=false;
  vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{
    if(from!==bundle||overlap)return rename(from,to);
    overlap=true;
    // The full old bundle remains visible until the writer enters the swap.
    expect(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(true);
    expect(fs.readFileSync(path.join(bundle,'SKILL.md'),'utf8')).not.toContain('# Approved winner');
    expect(fs.readFileSync(reference,'utf8')).toBe('old reference');
    expect(raw(f,['search','sample'])).toMatchObject({ok:true,data:expect.not.objectContaining({operation_running:true})});
    expect(raw(f,['pack','show','fixture-pack'])).toMatchObject({ok:true,data:{pack:{members:names,missing_members:[]}}});
    const [detail,status,search,list]=readMcp();
    expect(detail).toMatchObject({version:'1.0.0',stale:false});
    expect(status.skills.find(row=>row.name==='sample-skill').version).toBe('1.0.0');
    expect(search).toMatchObject({ok:true,data:expect.not.objectContaining({operation_running:true})});
    expect(list).toMatchObject({ok:true,data:pack});
    expect(f.run(['pack','list']).data).toEqual(pack);
    expect(fs.readFileSync(packFile)).toEqual(packBefore);
    expect(hashTree(helper)).toBe(other);expect(hashTree(f.home)).toBe(harnesses);
    expect(fs.readFileSync(requestFile)).toEqual(requestBefore);
    expect(fs.readFileSync(logFile)).toEqual(logBefore);
    return rename(from,to);
  });
  let applied;
  try{applied=writeRequestDecision(id,'approved',[],'',{json:true,yes:true,requirePlan:true,expect:plan});}
  finally{vi.restoreAllMocks();}
  expect(overlap,'the confirmed writer must reach the real canonical rename').toBe(true);
  expect(applied.decision.status).toBe('approved');
  expect(applied.applied).toMatchObject({version_from:'1.0.0',version_to:'1.0.1'});
  expect(fs.readFileSync(reference,'utf8')).toBe('new reference');
  expect(hashTree(bundle)).not.toBe(before);
  const winner=hashTree(canonical);
  const [detail,status,search,list]=readMcp();
  expect(detail).toMatchObject({version:'1.0.1',source:'live',stale:false,skill_md_excerpt:expect.stringContaining('# Approved winner')});
  expect(status).toMatchObject({source:'live',stale:false,total:2});
  expect(status.skills.map(row=>row.name).sort()).toEqual([...names].sort());
  expect(status.skills.find(row=>row.name==='sample-skill').version).toBe('1.0.1');
  expect(search.ok).toBe(true);expect(f.run(['search','sample']).ok).toBe(true);
  expect(list).toMatchObject({ok:true,data:pack});expect(f.run(['pack','list']).data).toEqual(pack);
  expect(f.run(['pack','show','fixture-pack']).data).toEqual({pack:{...pack.packs[0],missing_members:[]},revision:pack.revision});
  const audit=f.run(['harness','audit']).data.skills.find(row=>row.name==='sample-skill');
  expect(audit).toMatchObject({registry:{version:'1.0.1'},installed:{codex:{sha_match:false},opencode:{sha_match:false}}});
  expect(f.run(['validate']).ok).toBe(true);expect(f.run(['registry','check']).ok).toBe(true);
  expect(loadWorkspace(f.root).map(row=>row.manifest.name).sort()).toEqual([...names].sort());
  expect(hashTree(canonical)).toBe(winner);expect(hashTree(helper)).toBe(other);
  expect(hashTree(f.home)).toBe(harnesses);expect(fs.readFileSync(packFile)).toEqual(packBefore);
  expect(JSON.parse(fs.readFileSync(requestFile,'utf8')).status).toBe('approved');
  expect(f.run(['ops','log','100']).data.entries.filter(entry=>entry.command==='requests approve')).toHaveLength(1);
  for(const file of ['ui-actions.lock','request-decisions.lock'])expect(fs.existsSync(path.join(f.root,'private/local',file))).toBe(false);
  expect(fs.existsSync(path.join(f.root,'registry/.packs.lock'))).toBe(false);
});

it('never hashes a missing tree as a current empty bundle',()=>{
  const f=isolatedCli();fixtures.push(f);
  expect(()=>hashTree(path.join(f.root,'missing'))).toThrow(/changed meanwhile|preview again/i);
});

it('reports traversal disappearance as retryable stale instead of raw filesystem failure',()=>{
  const f=isolatedCli();fixtures.push(f);
  const dir=path.join(f.base,'tree');fs.mkdirSync(path.join(dir,'nested'),{recursive:true});
  fs.writeFileSync(path.join(dir,'nested','file.txt'),'bytes');
  expect(()=>hashTree(dir,{skip:entry=>{if(entry.name==='nested')fs.rmSync(path.join(dir,'nested'),{recursive:true});return false;}})).toThrow(/changed meanwhile|preview again/i);
});

it('keeps explicit sync apply locked across its initial read and checked plan',async()=>{
  const f=fixture(),args=['sync','sample-skill','--target','agents'];
  f.apply(['registry','build']);
  const preview=f.run(args),bundle=path.join(f.root,'skills/active/meta/sample-skill');
  const before=hashTree(bundle),destination=path.join(f.home,'.agents/skills/sample-skill');
  const lockFile=path.join(f.root,'private/local/ui-actions.lock');
  for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME','PITBOX_DEBUG','PITBOX_NPM_CLI_DIR'])vi.stubEnv(key,f.env[key]);
  vi.resetModules();
  const {syncCommand}=await import('../scripts/commands/sync.mjs');
  const {fsSafeHooks}=await import('../scripts/lib/fs-safe.mjs');
  const remove=fsSafeHooks.removePath;let intervened=false,released=0;
  // Deterministic competing reader at the observed release/reacquire boundary.
  // Its fresh lock must refuse reacquisition; no scheduling or timeout assumptions.
  vi.spyOn(fsSafeHooks,'removePath').mockImplementation((file,...rest)=>{
    const result=remove(file,...rest);
    if(String(file)===lockFile)released++;
    if(String(file)===lockFile&&!fs.existsSync(destination)&&!intervened){
      intervened=true;fs.writeFileSync(lockFile,JSON.stringify({pid:process.pid,token:'competing-reader'}));
    }
    return result;
  });
  vi.spyOn(console,'log').mockImplementation(()=>{});
  try{
    await syncCommand('sample-skill',{target:'agents',json:true,yes:true,expect:preview.data.plan_ref});
    expect(intervened).toBe(false);
    // The seam is wired: the hook saw the lock release (a negative result alone would prove nothing).
    expect(released).toBeGreaterThan(0);
    expect(hashTree(destination)).toBe(hashTree(bundle,{skip:skipNonInstalledEntry}));
  }finally{
    if(intervened)remove(lockFile,{force:true});
    expect(hashTree(bundle)).toBe(before);
    expect(fs.existsSync(lockFile)).toBe(false);
    expect(fs.existsSync(path.join(f.root,'private/local/sync-runs/install.lock'))).toBe(false);
    expect(f.run(['validate']).ok).toBe(true);
    expect(f.run(['registry','check']).ok).toBe(true);
  }
});

it.each(['audit hash','scoped audit hash','audit publication','registry publication','registry text scan'])('allows a confirmed writer during %s without taking the edit lock',async phase=>{
  const f=fixture(),bundle=path.join(f.root,'skills/active/meta/sample-skill');
  const reference=path.join(bundle,'references/guide.txt');
  fs.mkdirSync(path.dirname(reference));fs.writeFileSync(reference,'old reference');
  const installed=path.join(f.home,'.agents/skills/sample-skill');
  fs.cpSync(bundle,installed,{recursive:true});
  const id=proposal(f,[{path:'references/guide.txt',content:'new reference'}]);
  const args=['requests','approve',id],plan=f.run(args).data.plan_ref;
  const before=hashTree(bundle),copyBefore=hashTree(installed),other=hashTree(path.join(f.root,'skills/active/meta/sample-helper'));
  for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME'])vi.stubEnv(key,f.env[key]);
  vi.resetModules();
  const {harnessAuditCommand}=await import('../scripts/commands/harness.mjs');
  const {registryReport}=await import('../scripts/commands/registry.mjs');
  const auditFile=path.join(f.root,'registry/harness-audit.json');
  const sentinel='existing global audit';fs.writeFileSync(auditFile,sentinel);
  const read=fs.readFileSync,rename=fs.renameSync,readdir=fs.readdirSync,open=fs.openSync,stat=fs.statSync;
  let writer,hashedReference,lockAcquisitions=0;
  const compete=()=>{if(!writer)writer=raw(f,[...args,'--yes','--expect',plan]);};
  vi.spyOn(fs,'openSync').mockImplementation((file,flags,...rest)=>{
    if(String(file)===path.join(f.root,'private/local/ui-actions.lock')&&flags==='wx')lockAcquisitions++;
    return open(file,flags,...rest);
  });
  vi.spyOn(fs,'readFileSync').mockImplementation((file,...rest)=>{
    const hashing=String(file)===reference&&new Error().stack.includes('loadRegistryContentHashMap');
    const bytes=read(file,...rest);
    if(hashing)hashedReference=bytes.toString();
    return bytes;
  });
  vi.spyOn(fs,'statSync').mockImplementation((file,...rest)=>{
    if(phase.endsWith('hash')&&String(file)===bundle&&new Error().stack.includes('loadRegistryContentHashMap'))compete();
    return stat(file,...rest);
  });
  vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{
    if(phase==='audit publication'&&to===auditFile||phase==='registry publication'&&to===path.join(f.root,'registry/install-status.json'))compete();
    return rename(from,to);
  });
  vi.spyOn(fs,'readdirSync').mockImplementation((dir,...rest)=>{
    if(phase==='registry text scan'&&String(dir)===path.dirname(installed))compete();
    return readdir(dir,...rest);
  });
  const output=[];vi.spyOn(console,'log').mockImplementation(line=>output.push(line));
  // These cases verify retries within the deadline. The writer is a synchronous
  // subprocess in this fixture, so keep its startup time out of the read clock.
  if(phase.endsWith('hash'))vi.spyOn(Date,'now').mockReturnValue(Date.now());
  if(phase.startsWith('registry'))registryReport({json:phase!=='registry text scan'});
  else harnessAuditCommand({json:true,...(phase.startsWith('scoped')?{skill:'sample-skill'}:{})});
  vi.restoreAllMocks();
  expect(writer,'the real filesystem boundary must be reached').toBeDefined();
  if(phase.endsWith('hash')){
    const observation=JSON.parse(output[0]).data.skills.find(row=>row.name==='sample-skill');
    expect({metadataVersion:observation.registry.version,referenceHashed:hashedReference,writerApplied:writer.ok})
      .toEqual({metadataVersion:'1.0.1',referenceHashed:'new reference',writerApplied:true});
    expect(observation.installed.codex.sha_match).toBe(false);
  }
  expect(writer.ok).toBe(true);
  expect(lockAcquisitions).toBe(0);
  expect(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(false);
  if(phase.startsWith('scoped'))expect(fs.readFileSync(auditFile,'utf8')).toBe(sentinel);
  expect(fs.readFileSync(reference,'utf8')).toBe('new reference');
  expect(fs.readFileSync(path.join(bundle,'SKILL.md'),'utf8')).toContain('# Approved winner');
  expect(hashTree(bundle)).not.toBe(before);expect(hashTree(installed)).toBe(copyBefore);
  expect(hashTree(path.join(f.root,'skills/active/meta/sample-helper'))).toBe(other);
  const observed=f.run(['harness','audit']).data.skills.find(row=>row.name==='sample-skill');
  expect(observed).toMatchObject({registry:{version:'1.0.1'},targets:{agents:{state:'older_copy',registry_version:'1.0.1',installed_version:'1.0.0'}},installed:{codex:{sha_match:false}}});
  f.run(['registry','report']);
  expect(JSON.parse(fs.readFileSync(path.join(f.root,'registry/install-status.json'),'utf8')).skills.find(row=>row.name==='sample-skill').version).toBe('1.0.1');
  const entries=f.run(['ops','log','100']).data.entries.filter(entry=>entry.command==='requests approve');
  expect(entries.filter(entry=>!entry.op)).toHaveLength(1);
  expect(entries.filter(entry=>entry.op)).toHaveLength(1);
  expect(f.run(['validate']).ok).toBe(true);expect(f.run(['registry','check']).ok).toBe(true);
});

it.each(['audit read','audit publication','registry publication'])('releases the projection lock after a failed %s',async phase=>{
  const f=fixture(),bundle=path.join(f.root,'skills/active/meta/sample-skill');
  fs.mkdirSync(path.join(bundle,'references'));fs.writeFileSync(path.join(bundle,'references/guide.txt'),'unchanged');
  for(const key of ['PITBOX_ROOT','HOME','USERPROFILE','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME'])vi.stubEnv(key,f.env[key]);
  vi.resetModules();
  const {harnessAuditCommand}=await import('../scripts/commands/harness.mjs');
  const {registryReport}=await import('../scripts/commands/registry.mjs');
  const file=path.join(f.root,'registry',phase.startsWith('audit')?'harness-audit.json':'install-status.json');
  fs.writeFileSync(file,'previous report');
  const before=hashTree(bundle),read=fs.readFileSync,rename=fs.renameSync;
  if(phase==='audit read')vi.spyOn(fs,'readFileSync').mockImplementation((name,...rest)=>{
    if(String(name)===path.join(bundle,'references/guide.txt'))throw new Error('fixture read failure');
    return read(name,...rest);
  });
  else vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{
    if(to===file)throw new Error('fixture publication failure');
    return rename(from,to);
  });
  expect(()=>phase.startsWith('audit')?harnessAuditCommand({json:true}):registryReport({json:true})).toThrow(/fixture .* failure/);
  vi.restoreAllMocks();
  expect(fs.existsSync(path.join(f.root,'private/local/ui-actions.lock'))).toBe(false);
  expect(fs.readFileSync(file,'utf8')).toBe('previous report');
  expect(fs.readdirSync(path.dirname(file)).filter(name=>name.endsWith('.tmp'))).toEqual([]);
  expect(hashTree(bundle)).toBe(before);
  expect(f.run(['harness','audit']).ok).toBe(true);expect(f.run(['registry','report']).ok).toBe(true);
});
