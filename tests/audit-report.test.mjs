import {afterAll,beforeAll,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
let workspace;
beforeAll(()=>{
  workspace=createWorkspaceFixture();
  const privateDir=path.join(workspace,'private','settings');
  fs.mkdirSync(privateDir,{recursive:true});
  fs.writeFileSync(path.join(privateDir,'secret-context.md'),'top secret personal context');
  fs.writeFileSync(path.join(workspace,'registry','pitbox.settings.json'),JSON.stringify({preferences:{sync:{link_kind:'copy'}}}));
});
afterAll(()=>{if(workspace)fs.rmSync(workspace,{recursive:true,force:true});});
function invoke(...args){
  const run=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:30000,env:{...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace}});
  return {status:run.status,stdout:run.stdout,stderr:run.stderr};
}
function jsonInvoke(...args){
  const run=invoke(...args,'--json');
  return {...run,body:JSON.parse(run.stdout)};
}
function auditState(){
  const run=jsonInvoke('audit','report','--out','out/report.html');
  return run.body;
}
function setHarnessAudit(data){
  fs.mkdirSync(path.join(workspace,'registry'),{recursive:true});
  fs.writeFileSync(path.join(workspace,'registry','harness-audit.json'),JSON.stringify(data));
}

describe('audit report CLI',()=>{
  it('previews a plan and writes nothing without --yes',()=>{
    expect(auditState().plan).toEqual([expect.objectContaining({type:'write',target:'out/report.html'})]);
    expect(auditState().actions).toEqual([]);
    expect(fs.existsSync(path.join(workspace,'out'))).toBe(false);
    const plain=invoke('audit','report','--out','out/report.html');
    expect(plain.status).toBe(0);
    expect(plain.stdout).toContain('PLAN write out/report.html');
    expect(fs.existsSync(path.join(workspace,'out'))).toBe(false);
  });
  it('requires --out and keeps the target under the workspace root',()=>{
    expect(jsonInvoke('audit','report').status).not.toBe(0);
    expect(jsonInvoke('audit','report','--out').status).not.toBe(0);
    for(const bad of ['../escape.html','..',path.join(os.tmpdir(),'escape.html')]){
      const run=jsonInvoke('audit','report','--out',bad);
      expect(run.status).not.toBe(0);
      expect(run.body.errors[0].message).toContain('workspace root');
    }
  });
  it('writes deterministic byte-identical HTML with --yes and stays L1-safe',()=>{
    invoke('audit','report','--out','out/report.html','--yes');
    const first=fs.readFileSync(path.join(workspace,'out','report.html'),'utf8');
    invoke('audit','report','--out','out/report.html','--yes');
    const second=fs.readFileSync(path.join(workspace,'out','report.html'),'utf8');
    expect(second).toBe(first);
    expect(first).toContain('<h2>Summary</h2>');
    expect(first).toContain('coverage gap');
    expect(first).not.toMatch(/private[/\\]/);
    expect(first).not.toContain('secret-context');
    expect(first).not.toContain('link_kind');
    expect(first).not.toMatch(/<script/i);
    for(const name of ['sample-skill','sample-helper','example'])expect(first).not.toContain(name);
    expect(first).not.toContain('https://github.com/example/skills');
    expect(first).not.toMatch(/private[/\\]/);
  },30000);
  it('reports an explicit coverage gap instead of invented counts when the audit projection is missing',()=>{
    fs.rmSync(path.join(workspace,'registry','harness-audit.json'),{force:true});
    const body=auditState();
    expect(body.data.counts.coverage_gaps).toBe(1);
    expect(body.data.counts.ungoverned).toBe(null);
    expect(body.data.counts.stale).toBe(null);
    const drift=body.data.sections.find(s=>s.id==='drift');
    expect(drift.status).toBe('gap');
    expect(fs.readFileSync(path.join(workspace,'out','report.html'),'utf8')).toContain('Coverage gap: registry/harness-audit.json is missing.');
  });
  it('redacts skill names by default when a manifest lacks an explicit publication field',()=>{
    const fixtures=path.join(workspace,'skills','active','meta','sample-skill','skill.yaml');
    const original=fs.readFileSync(fixtures,'utf8');
    fs.writeFileSync(fixtures,original.replace('\npublication: private\n','\n'));
    try{
      const body=auditState();
      expect(body.data.counts.privacy.skills_redacted).toBe(2);
      invoke('audit','report','--out','out/report.html','--yes');
      const html=fs.readFileSync(path.join(workspace,'out','report.html'),'utf8');
      expect(html).toContain('&lt;redacted-1&gt;');
      expect(html).not.toContain('sample-helper');
    }finally{fs.writeFileSync(fixtures,original);}
  });
  it('reports legacy content drift without a version order and counts installed Inbox Skills',()=>{
    setHarnessAudit({schema_version:2,generated:new Date().toISOString(),skills:[
      {drift:{direction:'behind',kind:'content'},registry:{lifecycle:'inbox'},targets:{agents:{kind:'copy'}}},
      {drift:{direction:'behind',kind:'version'},registry:{lifecycle:'active'},targets:{agents:{kind:'copy'}}},
      {registry:{lifecycle:'inbox'},targets:{agents:{kind:'invalid',reason:'missing SKILL.md'}}}
    ]});
    const {counts}=auditState().data;
    expect(counts.drift).toEqual({behind:1,ahead:0,content:1});
    expect(counts.stale).toBe(1);
    expect(invoke('audit','report','--out','out/report.html','--yes').status).toBe(0);
    const html=fs.readFileSync(path.join(workspace,'out','report.html'),'utf8');
    expect(html).toContain('<td>diverged</td><td>content</td>');
    expect(html).toContain('<td>install drift findings</td><td>2</td>');
  });
  it('marks a projection with an old generated timestamp as a coverage gap despite schema_version 2',()=>{
    setHarnessAudit({schema_version:2,generated:new Date(Date.now()-26*60*60*1000).toISOString(),skills:[]});
    const body=auditState();
    expect(body.data.counts.coverage_gaps).toBe(1);
    expect(body.data.counts.drift).toBe(null);
    invoke('audit','report','--out','out/report.html','--yes');
    const html=fs.readFileSync(path.join(workspace,'out','report.html'),'utf8');
    expect(html).toContain('older than 25h');
    setHarnessAudit({schema_version:2,generated:new Date(Date.now()-1*60*60*1000).toISOString(),skills:[]});
    const fresh=auditState();
    expect(fresh.data.counts.coverage_gaps).toBe(0);
  });
});