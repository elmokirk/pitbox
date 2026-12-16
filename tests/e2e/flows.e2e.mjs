import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach,expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';
import {commandArgv,createSandbox} from '../helpers/sandbox.mjs';

const fixtures=[];
afterEach(()=>{for(const fixture of fixtures.splice(0))fixture.cleanup();});
function fixture(){const f=isolatedCli();fixtures.push(f);f.apply(['init',f.root]);return f;}
const tool=(f,name,args={})=>{
  const [reply]=f.mcp([{method:'tools/call',params:{name,arguments:args}}]);
  expect(reply.error).toBeUndefined();
  return JSON.parse(reply.result.content[0].text);
};

it('keeps piped reads short and the saved audit complete',()=>{
  const f=fixture();
  for(let i=0;i<22;i++)writeSkill(path.join(f.home,'.agents','skills',`native-skill-${i}`),`native-skill-${i}`);
  const text=spawnSync(process.execPath,[cli,'adopt','--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
  expect(text.status,text.stderr).toBe(0);
  expect(text.stdout.trim().split('\n')).toHaveLength(1);
  const list=JSON.parse(text.stdout);
  expect(list.data.candidates).toHaveLength(20);
  expect(list.data.omitted).toEqual({candidates:2});
  expect(f.run(['adopt','--verbose']).data.candidates).toHaveLength(22);
  const search=f.run(['search','native-skill']);
  expect(search.data.installed_ungoverned).toHaveLength(20);
  expect(search.data.omitted).toEqual({installed_ungoverned:2});
  expect(f.run(['search','native-skill','--all']).data.installed_ungoverned).toHaveLength(22);
  const {data}=f.run(['harness','audit']);
  const projection=JSON.parse(fs.readFileSync(path.join(f.root,'registry/harness-audit.json'),'utf8'));
  expect(data.skills).toHaveLength(20);
  expect(data.omitted).toEqual({skills:3});
  expect(projection.generated).toBe(data.generated);
  expect(projection.skills).toHaveLength(23);
  expect(f.run(['doctor']).data.checks.every(check=>['warn','fail'].includes(check.status))).toBe(true);
  expect(f.run(['doctor','--verbose']).data.checks.some(check=>check.status==='pass')).toBe(true);
});

it('MCP follow-up: fresh reads, pending request, owner rejection and status without side effects',()=>{
  const f=fixture(),report=path.join(f.root,'registry/install-status.json');
  expect(fs.existsSync(report)).toBe(false);
  expect(tool(f,'skill_detail',{name:'pitbox'})).toMatchObject({name:'pitbox',source:'live',stale:false});
  const queued=tool(f,'lifecycle_request',{action:'sync',skill:'pitbox',targets:['claude-code'],reason:'Review fixture'});
  expect(tool(f,'request_status',{id:queued.request_id})).toMatchObject({status:'pending',skill:'pitbox',action:'sync'});
  f.apply(['requests','deny',queued.request_id,'--reason','Not needed']);
  expect(tool(f,'request_status',{id:queued.request_id})).toMatchObject({status:'denied',reason:'Not needed',next_step:'Denied: Not needed. Do not retry without a new reason.'});
  expect(fs.existsSync(report)).toBe(false);
  expect(fs.existsSync(path.join(f.home,'.claude/skills/pitbox'))).toBe(false);
});

it.each([undefined,'Owner decision'])('MCP denial keeps request and owner reasons separate: %s',reason=>{
  const f=fixture();
  const queued=tool(f,'lifecycle_request',{action:'sync',skill:'pitbox',targets:['claude-code'],reason:'Agent request'});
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
  expect(f.run(['status']).data.skills.find(skill=>skill.name==='foreign-tool').lifecycle).toBe('inbox');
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

it('F7: MCP proposal, CLI diff and scan, reviewed approval applies uploaded files',()=>{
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
  expect(f.run(['status']).data.skills.find(skill=>skill.name==='proposed-tool').lifecycle).toBe('inbox');
  expect(JSON.stringify(f.run(['skill-file','proposed-tool','--file','SKILL.md']))).toContain('Safe instructions.');
  expect(f.run(['scan','proposed-tool']).ok).toBe(true);
  expect(JSON.stringify(f.run(['skill-file','proposed-tool','--file','docs/nested/readme.md']))).toContain('Nested proposal.');
});

it('Docs staging flow: import, validate, activate, sync and inspect a local source',()=>{
  const f=fixture(),source=path.join(f.base,'source');writeSkill(source,'example-tool');
  f.apply(['ingest-from',source,'--rename','example-tool','--category','meta']);
  expect(tool(f,'skill_detail',{name:'example-tool'})).toMatchObject({name:'example-tool',state:'inbox',servable:false});
  expect(fs.readFileSync(path.join(f.root,'skills/inbox/meta/example-tool/skill.yaml'),'utf8')).toMatch(/^lifecycle: inbox$/m);
  expect(f.run(['validate']).ok).toBe(true);
  f.apply(['activate','example-tool']);
  f.apply(['sync','example-tool','--target','claude-code']);
  expect(f.run(['status']).data.skills.some(skill=>skill.name==='example-tool')).toBe(true);
  expect(f.run(['harness','audit']).ok).toBe(true);
  f.run(['registry','report']);
  expect(tool(f,'registry_status').skills.some(skill=>skill.name==='example-tool')).toBe(true);
  const waiting=path.join(f.base,'waiting');writeSkill(waiting,'waiting-tool');
  f.apply(['ingest-from',waiting,'--category','meta']);
  // Plan 0.1.1 E5: Inbox rows carry name and state only.
  const inbox = () => tool(f,'registry_status').skills.filter(skill=>skill.state==='inbox').length;
  const before = inbox();
  expect(before).toBe(1);
  f.apply(['deactivate','example-tool','--require-plan']);
  const off = {name:'example-tool', lifecycle:'active', enabled:false};
  fs.writeFileSync(path.join(f.root,'registry/operations.jsonl'),'');
  expect(inbox()).toBe(before);
  expect(tool(f,'skill_detail',{name:'example-tool'})).toEqual({name:'example-tool',state:'off',servable:false,note:expect.any(String)});
  expect(f.run(['status']).data.skills).toContainEqual(expect.objectContaining(off));
  const human = spawnSync(process.execPath,[cli,'status'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:15000});
  expect(human.status,human.stderr).toBe(0);
  expect(human.stdout).toMatch(/^example-tool +\S+ +Off\r?$/m);
  const audit = f.run(['harness','audit','--skill','example-tool']).data.skills[0];
  expect(audit.registry).toMatchObject({lifecycle:'active',enabled:false});
  expect(audit.targets['claude-code'].state).toBe('not_installed');
  expect(fs.existsSync(path.join(f.root,'skills/active/meta/example-tool/SKILL.md'))).toBe(true);
  expect(tool(f,'registry_status',{name:'example-tool'}).skills).toMatchObject([expect.objectContaining({name:'example-tool',installed_in:[]})]);
  f.apply(['activate','example-tool']);
  expect(tool(f,'skill_detail',{name:'example-tool'})).toMatchObject({...off,enabled:true,installed_in:[]});
  f.apply(['sync','example-tool','--target','claude-code']);
  expect(tool(f,'skill_detail',{name:'example-tool'}).installed_in).toContain('claude-code');
});

it('RISK-GLM3-01 doctor guides a non-interactive preview and apply for a workspace without a commit',()=>{
  const sb=createSandbox({name:'history-enable'});
  try{
    expect(sb.git(['symbolic-ref','HEAD','refs/heads/first-commit']).status).toBe(0);
    sb.apply(['settings','set','preferences.history.auto_commit','false']);
    const row=sb.run(['doctor']).warnings.find(warning=>warning.type==='history-auto-commit-off');
    const command=row.hint.match(/pitbox settings set [^.]+\.[^.]+\.[^ ]+ true --check/)?.[0];
    expect(command).toBe('pitbox settings set preferences.history.auto_commit true --check');
    const preview=sb.exec(commandArgv(command).slice(1),{json:false});
    expect(preview.status,preview.text).toBe(0);
    expect(sb.run(['settings','show']).data.settings.preferences.history.auto_commit).toBe(false);
    const next=preview.stdout.match(/^Next: (.*)$/m)?.[1];
    expect(next).toContain('--yes --expect');
    const result=sb.exec(commandArgv(next).slice(1),{json:false});
    expect(result.status,result.text).toBe(0);
    expect(result.stdout).toContain('Commit the workspace once with Git');
    expect(sb.run(['settings','show']).data.settings.preferences.history.auto_commit).toBe(true);
  }finally{sb.cleanup();}
},120000);
