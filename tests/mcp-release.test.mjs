import {describe,it,expect,afterEach} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout,clearTimeout} from 'node:timers';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url)),roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
function fixture(){const root=createWorkspaceFixture();roots.push(root);return root;}
// A reviewed state through the product's own scan path; the review gate serves Skill text only after it.
function review(root){
  const scan=spawnSync(process.execPath,[path.join(repo,'scripts/skillctl.mjs'),'scan','--all','--json'],
    {encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
  expect(scan.status,scan.stdout+scan.stderr).toBe(0);
}
function session(root){
  const child=spawn(process.execPath,[path.join(repo,'scripts/mcp-server.mjs')],{env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root,CLAUDE_CONFIG_DIR:path.join(root,'.claude'),XDG_CONFIG_HOME:path.join(root,'.config')}});
  let output='',pending=[];
  child.stdout.on('data',chunk=>{
    output+=chunk;
    let i;
    while((i=output.indexOf('\n'))>=0){pending.shift()(JSON.parse(output.slice(0,i)));output=output.slice(i+1);}
  });
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('stdio timeout')),10000);
    pending.push(value=>{clearTimeout(timer);resolve(value);});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method,params})+'\n');
  });
  return {call,tool:async(name,args={})=>JSON.parse((await call('tools/call',{name,arguments:args})).result.content[0].text),close:()=>child.kill()};
}
const draft=()=>({name:'sample',description:'Example draft',agent:'team-agent',files:[{path:'SKILL.md',content:'---\nname: sample\ndescription: Test.\n---\n# Sample'}]});

describe('MCP release blockers',()=>{
  it.each(['','description: ""','description: "   "','description: 123','description: [notes]','description: [broken'])('rejects invalid proposal descriptions before queueing or consuming quota: %s',async field=>{
    const root=fixture(),s=session(root);
    try{
      const proposal=draft();proposal.files[0].content=`---\nname: sample\n${field}\n---\n# Notes\n`;
      const reply=await s.tool('propose_skill',proposal);
      expect(reply).toMatchObject({code:'invalid-frontmatter',message:expect.stringContaining('files[0].content')});
      expect(fs.existsSync(path.join(root,'registry/_requests'))).toBe(false);
      for(let i=0;i<5;i++)expect((await s.tool('propose_skill',draft())).queued).toBe(true);
      expect((await s.tool('propose_skill',draft())).error).toContain('for this agent');
    }finally{s.close();}
  });
  it('negotiates old and unknown legacy protocol versions',async()=>{
    const s=session(fixture());
    try{
      expect((await s.call('initialize',{protocolVersion:'2025-03-26'})).result.protocolVersion).toBe('2025-03-26');
      const reply=await s.call('initialize',{protocolVersion:'1999-01-01'});
      expect(reply.error).toBeUndefined();expect(reply.result.protocolVersion).toBe('2025-11-25');
      const _meta={'io.modelcontextprotocol/protocolVersion':'1999-01-01','io.modelcontextprotocol/clientCapabilities':{}};
      expect((await s.call('tools/list',{_meta})).error).toMatchObject({
        code:-32022,data:{requested:'1999-01-01',supported:['2026-07-28']}
      });
    }finally{s.close();}
  });
  it('reads pitbox over stdio immediately after init without writing a report',async()=>{
    const base=fixture(),root=path.join(base,'fresh');
    const init=spawnSync(process.execPath,[path.join(repo,'scripts/skillctl.mjs'),'init',root,'--yes','--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:'',HOME:base,USERPROFILE:base}});
    expect(init.status,init.stdout+init.stderr).toBe(0);
    const s=session(root);
    try{
      expect(await s.tool('skill_detail',{name:'pitbox'})).toMatchObject({name:'pitbox',source:'live',stale:false});
      expect(fs.existsSync(path.join(root,'registry/install-status.json'))).toBe(false);
    }finally{s.close();}
  });
  it('ignores cache age and always builds live data without changing the cache',async()=>{
    const root=fixture(),file=path.join(root,'registry/install-status.json');
    review(root);
    const s=session(root);
    fs.writeFileSync(file,JSON.stringify({skills:[{name:'cached-only'}]}));
    try{
      const status=await s.tool('registry_status');
      expect(status).toMatchObject({stale:false,source:'live'});
      expect(status.skills.some(row=>row.name==='cached-only')).toBe(false);
      fs.utimesSync(file,1,1);
      expect(await s.tool('skill_detail',{name:'sample-skill'})).toMatchObject({name:'sample-skill',stale:false,source:'live'});
      expect(JSON.parse(fs.readFileSync(file,'utf8')).skills[0].name).toBe('cached-only');
    }finally{s.close();}
  });
  it.each(['docs/a?.md','docs/CON.md','docs./a.md','docs /a.md','docs','DOCS/readme.md','.git/config','skill.yaml','node_modules/a.js','docs/.GIT/config','SKILL.md','skill.md'])('rejects managed or duplicate proposal path %s before quota accounting',async bad=>{
    const root=fixture(),s=session(root);
    try{
      const proposal=draft();proposal.files.push({path:bad,content:'bad'});
      if(bad==='docs'||bad==='DOCS/readme.md')proposal.files.push({path:bad==='docs'?'DOCS/readme.md':'docs',content:'conflict'});
      expect((await s.tool('propose_skill',proposal)).error).toBeTruthy();
      expect(fs.existsSync(path.join(root,'registry/_requests'))).toBe(false);
      for(let i=0;i<5;i++)expect((await s.tool('propose_skill',draft())).queued).toBe(true);
      expect((await s.tool('propose_skill',draft())).error).toContain('for this agent');
    }finally{s.close();}
  });
  it.each([['lifecycle_request','deactivate'],['lifecycle_request','sync'],['propose_skill','propose']])('returns follow-up ID and pending status for %s (%s)',async (name,action)=>{
    const s=session(fixture());
    try{
      const queued=await s.tool(name,name==='propose_skill'?draft():{skill:'sample-skill',action});
      expect(queued.note).toContain(queued.request_id);expect(queued.note).toContain('Check later with request_status');
      expect(await s.tool('request_status',{id:queued.request_id})).toMatchObject({id:queued.request_id,status:'pending',action,decided_at:null,next_step:expect.stringContaining('owner')});
    }finally{s.close();}
  });
  it.each(['approved','denied','rejected','expired'])('reports %s without claiming an approved action ran',async decision=>{
    const root=fixture(),s=session(root);
    try{
      const queued=await s.tool('lifecycle_request',{action:'sync',skill:'sample-skill',targets:['claude-code']});
      const file=path.join(root,'registry/_requests',queued.request_id+'.json'),request=JSON.parse(fs.readFileSync(file,'utf8'));
      fs.writeFileSync(file,JSON.stringify({...request,status:decision,decided_at:'2026-01-01',decision_reason:'Owner decision'}));
      const status=await s.tool('request_status',{id:queued.request_id});
      expect(status).toMatchObject({status:decision==='rejected'?'denied':decision,reason:'Owner decision',decided_at:'2026-01-01'});
      expect(status).not.toHaveProperty('files');
      // Plan 0.1.1 E7: approval applies; an approved request whose change is not in place says so and names requests show.
      if(decision==='approved'){expect(status.next_step).toContain('not in place');expect(status.next_step).not.toContain('is installed');}
      if(['denied','rejected'].includes(decision))expect(status.next_step).toContain('Do not retry without a new reason.');
    }finally{s.close();}
  });
  it('denial without an owner reason tells the agent to ask before filing again',async()=>{
    const root=fixture(),s=session(root);
    try{
      const queued=await s.tool('lifecycle_request',{action:'sync',skill:'sample-skill'});
      const file=path.join(root,'registry/_requests',queued.request_id+'.json'),request=JSON.parse(fs.readFileSync(file,'utf8'));
      fs.writeFileSync(file,JSON.stringify({...request,status:'denied'}));
      expect(await s.tool('request_status',{id:queued.request_id})).toMatchObject({status:'denied',next_step:'Denied by the owner without a reason. Ask the owner before filing again.'});
    }finally{s.close();}
  });
  it.each(['---\nname: other\ndescription: Test.\n---\n# Other','No frontmatter','---\ndescription: Missing name\n---\n'])('rejects unapprovable frontmatter before creating files or consuming proposal quota: %j',async content=>{
    const root=fixture(),s=session(root);
    try{
      const proposal=draft();proposal.files[0].content=content;
      expect((await s.tool('propose_skill',proposal)).error).toBeTruthy();
      expect(fs.existsSync(path.join(root,'registry/_requests'))).toBe(false);
      expect(fs.existsSync(path.join(root,'registry/proposal-queue.lock'))).toBe(false);
      for(let i=0;i<5;i++)expect((await s.tool('propose_skill',draft())).queued).toBe(true);
      expect((await s.tool('propose_skill',draft())).error).toContain('for this agent');
    }finally{s.close();}
  });
  it('reports expiry and rejects unknown, malformed, linked and oversized requests',async()=>{
    const root=fixture(),s=session(root);
    try{
      const queued=await s.tool('propose_skill',draft()),file=path.join(root,'registry/_requests',queued.request_id+'.json');
      const request=JSON.parse(fs.readFileSync(file,'utf8'));fs.writeFileSync(file,JSON.stringify({...request,requested_at:'2000-01-01',expires_at:'2000-01-08'}));
      const get=id=>s.tool('request_status',{id});
      const before=fs.readFileSync(file,'utf8'),mtime=fs.statSync(file).mtimeMs;
      expect((await get(queued.request_id)).status).toBe('expired');
      expect(fs.readFileSync(file,'utf8')).toBe(before);expect(fs.statSync(file).mtimeMs).toBe(mtime);
      for(const id of ['missing','../escape','/absolute','req.json'])expect((await get(id)).error).toBeTruthy();
      expect(await get('x'.repeat(129))).toMatchObject({code:'invalid-arguments'});
      fs.writeFileSync(file,'x'.repeat(1024*1024+1));expect((await get(queued.request_id)).error).toBeTruthy();
      fs.rmSync(file);fs.symlinkSync(path.join(root,'registry'),file,process.platform==='win32'?'junction':'dir');expect((await get(queued.request_id)).error).toBeTruthy();
    }finally{s.close();}
  });
});
