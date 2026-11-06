import fs from 'node:fs';
import path from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';

const fixtures=[];
afterEach(()=>{for(const fixture of fixtures.splice(0))fixture.cleanup();});
function fixture(){const f=isolatedCli();fixtures.push(f);f.apply(['init',f.root]);return f;}
const tool=(f,name,args={})=>{
  const [reply]=f.mcp([{method:'tools/call',params:{name,arguments:args}}]);
  expect(reply.error).toBeUndefined();
  return JSON.parse(reply.result.content[0].text);
};

it('MCP follow-up: fresh reads, pending request, owner rejection and status without side effects',()=>{
  const f=fixture(),report=path.join(f.root,'registry/install-status.json');
  expect(fs.existsSync(report)).toBe(false);
  expect(tool(f,'skill_detail',{name:'pitbox'})).toMatchObject({name:'pitbox',source:'live',stale:false});
  const queued=tool(f,'sync_request',{skill:'pitbox',targets:['claude-code'],reason:'Review fixture'});
  expect(tool(f,'request_status',{id:queued.request_id})).toMatchObject({status:'pending',skill:'pitbox',action:'sync'});
  f.apply(['requests','deny',queued.request_id,'--reason','Not needed']);
  expect(tool(f,'request_status',{id:queued.request_id})).toMatchObject({status:'denied',reason:'Not needed',next_step:'Denied: Not needed. Do not retry without a new reason.'});
  expect(fs.existsSync(report)).toBe(false);
  expect(fs.existsSync(path.join(f.home,'.claude/skills/pitbox'))).toBe(false);
});

it.each([undefined,'Owner decision'])('MCP denial keeps request and owner reasons separate: %s',reason=>{
  const f=fixture();
  const queued=tool(f,'sync_request',{skill:'pitbox',targets:['claude-code'],reason:'Agent request'});
  f.apply(['requests','deny',queued.request_id,...(reason?['--reason',reason]:[])]);
  expect(tool(f,'request_status',{id:queued.request_id})).toMatchObject({
    status:'denied',reason:reason||'',request_reason:'Agent request',
    next_step:reason?`Denied: ${reason}. Do not retry without a new reason.`:'Denied by the owner without a reason. Ask the owner before filing again.'
  });
});

it('F1: init, audit, adopt all and activate; installed originals stay unchanged',()=>{
  const f=isolatedCli();fixtures.push(f);
  const source=path.join(f.home,'.claude','skills','foreign-tool');writeSkill(source,'foreign-tool');
  const original=fs.readFileSync(path.join(source,'SKILL.md'),'utf8');
  f.apply(['init',f.root,'--adopt','none']);
  expect(f.run(['harness','audit']).ok).toBe(true);
  f.apply(['adopt','--all']);
  expect(f.run(['status']).data.skills.find(skill=>skill.name==='foreign-tool').lifecycle).toBe('in-progress');
  f.apply(['activate','foreign-tool']);
  expect(f.run(['status']).data.skills.find(skill=>skill.name==='foreign-tool').lifecycle).toBe('active');
  expect(fs.readFileSync(path.join(source,'SKILL.md'),'utf8')).toBe(original);
});

it('F3: install selected Skills in two targets and remove only one target',()=>{
  const f=fixture();fs.mkdirSync(path.join(f.home,'.pi','agent'),{recursive:true});
  f.apply(['sync-all','--skills','pitbox','--target','claude-code,pi']);
  const own=path.join(f.home,'.pi','agent','skills','pitbox','SKILL.md');
  const claude=path.join(f.home,'.claude','skills','pitbox','SKILL.md');
  expect(fs.existsSync(own)&&fs.existsSync(claude)).toBe(true);
  f.apply(['deactivate-selected','--skills','pitbox','--harness','pi']);
  expect(fs.existsSync(own)).toBe(false);expect(fs.existsSync(claude)).toBe(true);
});

it('F6: audit, inspect differences and keep the reviewed workspace version',()=>{
  const f=fixture();
  f.apply(['sync','pitbox','--target','claude-code']);
  const installed=path.join(f.home,'.claude','skills','pitbox','SKILL.md');
  const original=fs.readFileSync(installed,'utf8');fs.appendFileSync(installed,'\nAn external edit.\n');
  f.run(['harness','audit']);
  const diff=f.run(['diff','pitbox','--target','claude-code']);expect(JSON.stringify(diff)).toContain('An external edit');
  expect(tool(f,'drift_report')).toBeTruthy();
  f.apply(['sync','pitbox','--target','claude-code','--replace-divergent','--require-plan']);
  expect(fs.readFileSync(installed,'utf8')).toBe(original);
});

it('F7: MCP proposal, CLI diff and scan, reviewed approval applies staged files',()=>{
  const f=fixture();
  const proposed='---\nname: proposed-tool\ndescription: Offline proposal.\n---\n# Proposed tool\nSafe instructions.\n';
  const request=tool(f,'propose_skill',{name:'proposed-tool',description:'Offline proposal.',agent:'fixture-agent',reason:'Offline acceptance test',files:[{path:'SKILL.md',content:proposed},{path:'docs/nested/readme.md',content:'Nested proposal.'}]});
  expect(request.queued).toBe(true);
  const id=request.request_id;
  expect(JSON.stringify(f.run(['requests','list']))).toContain(id);
  expect(JSON.stringify(f.run(['requests','show',id,'--diff']))).toContain('proposed-tool');
  const preview=f.run(['requests','approve',id]);
  expect(preview.plan.some(entry=>entry.scan?.summary.high===0)).toBe(true);
  f.apply(['requests','approve',id]);
  expect(f.run(['status']).data.skills.find(skill=>skill.name==='proposed-tool').lifecycle).toBe('in-progress');
  expect(JSON.stringify(f.run(['skill-file','proposed-tool','--file','SKILL.md']))).toContain('Safe instructions.');
  expect(f.run(['scan','proposed-tool']).ok).toBe(true);
  expect(JSON.stringify(f.run(['skill-file','proposed-tool','--file','docs/nested/readme.md']))).toContain('Nested proposal.');
});

it('README quickstart: local source replaces the network URL; CLI steps run in order',()=>{
  const f=fixture(),source=path.join(f.base,'source');writeSkill(source,'example-tool');
  f.apply(['ingest-from',source,'--rename','example-tool']);
  expect(f.run(['validate']).ok).toBe(true);
  f.apply(['activate','example-tool']);
  f.apply(['sync','example-tool','--target','claude-code']);
  expect(f.run(['status']).data.skills.some(skill=>skill.name==='example-tool')).toBe(true);
  expect(f.run(['harness','audit']).ok).toBe(true);
  f.run(['registry','report']);
  expect(tool(f,'registry_status').skills.some(skill=>skill.name==='example-tool')).toBe(true);
});
