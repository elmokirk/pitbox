import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {cli,isolatedCli} from '../fixtures/isolated-cli.mjs';
import {createWorkspaceFixture} from '../fixtures/workspace.mjs';
import vm from 'node:vm';

// npm installation is release-gated and covered by package tests. Exercise the
// copyable CLI steps with an isolated home and the existing offline installer seam.
it.each(['claude-code','agents'])('README first success installs and audits the bundled Skill in %s',target=>{
  const text=fs.readFileSync(new URL('../../README.md',import.meta.url),'utf8').replaceAll('\r','');
  const block=text.match(/<!-- e2e:first-success -->\s*```bash\n([\s\S]*?)```/);
  expect(block,'README first-success example is required').not.toBeNull();
  const lines=block[1].trim().split('\n');
  expect(lines.shift()).toBe('npm install --global @pitbox/cli');
  const f=isolatedCli();
  delete f.env.PITBOX_ROOT;
  try{
    for(const line of lines){
      const args=line.slice('pitbox '.length).split(' ').map(arg=>arg==='claude-code'?target:arg);
      const result=['init','sync'].includes(args[0])?f.apply(args):f.run(args);
      expect(result.ok).toBe(true);
      if(args[0]==='init'){
        expect(result.data.path).toBe(path.join(f.home,'pitbox'));
        expect(fs.existsSync(path.join(f.home,'.claude/skills/pitbox'))).toBe(false);
        expect(fs.existsSync(path.join(f.home,'.agents/skills/pitbox'))).toBe(false);
      }
      if(args[0]==='harness'){
        const targets=result.data.skills.find(skill=>skill.name==='pitbox').targets;
        expect(targets[target].state).toBe('in_sync');
        expect(targets[target==='agents'?'claude-code':'agents'].state).toBe('missing');
        const audit=spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000});
        expect(audit.status,audit.stdout+audit.stderr).toBe(0);
        expect(audit.stdout).toMatch(/NAME\s+Claude Code\s+\|\s+General agents/);
        expect(audit.stdout).toMatch(target==='agents'
          ?/^pitbox\s+Not installed yet\s*\| In sync\s+active/m
          :/^pitbox\s+In sync\s*\| Not installed yet\s+active/m);
      }
    }
    const source=fs.readFileSync(path.join(f.home,'pitbox/skills/active/meta/pitbox/SKILL.md'),'utf8');
    const installed=fs.readFileSync(path.join(f.home,target==='claude-code'?'.claude':'.agents','skills/pitbox/SKILL.md'),'utf8');
    expect(installed).toBe(source);
  }finally{f.cleanup();}
});

// Read the actual published examples so a changed flag or missing step fails E2E.
it.each(['docs/site/reference/commands.md'])('%s maintenance examples execute through the local CLI',file=>{
  const text=fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8').replaceAll('\r','');
  const block=text.match(/<!-- e2e:maintenance -->\s*```bash\n([\s\S]*?)```/);
  expect(block,'Marked maintenance example is required').not.toBeNull();
  const commands=block[1].split('\n').filter(line=>line.startsWith('pitbox '));
  expect(commands).toHaveLength(8);
  const f=isolatedCli();
  try{
    const seed=createWorkspaceFixture();
    try{fs.cpSync(seed,f.root,{recursive:true});}finally{fs.rmSync(seed,{recursive:true,force:true});}
    const skill=path.join(f.root,'skills/active/meta/pitbox');
    fs.renameSync(path.join(f.root,'skills/active/meta/sample-skill'),skill);
    fs.rmSync(path.join(f.root,'skills/active/meta/sample-helper'),{recursive:true});
    for(const name of ['SKILL.md','skill.yaml']){
      const file=path.join(skill,name);fs.writeFileSync(file,fs.readFileSync(file,'utf8').replaceAll('sample-skill','pitbox'));
    }
    const upstream=path.join(f.base,'upstream');fs.mkdirSync(upstream);
    fs.cpSync(skill,path.join(upstream,'pitbox'),{recursive:true});
    fs.appendFileSync(path.join(upstream,'pitbox/SKILL.md'),'\nReviewed upstream example.\n');
    for(const args of [['init'],['add','-A'],['-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-m','fixture']]){
      const result=spawnSync('git',args,{cwd:upstream,env:f.env,encoding:'utf8',timeout:15000});expect(result.status,result.stderr).toBe(0);
    }
    Object.assign(f.env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(upstream).href}.insteadOf`,GIT_CONFIG_VALUE_0:'https://github.com/example/skills',GIT_ALLOW_PROTOCOL:'file'});
    f.apply(['registry','build']);
    let planRef,report;
    for(const command of commands){
      const args=command.split(' # ')[0].slice('pitbox '.length).split(' ').map(arg=>arg==='PLAN_REF'?planRef:arg);
      expect(args.every(arg=>typeof arg==='string')).toBe(true);
      const result=f.run(args);
      if(args[0]==='doctor'){
        expect(result.ok).toBe(true);
        expect(result.data.installer_pin).toMatchObject({latest:null,status:'not-checked'});
      }
      if(args[0]==='provenance'&&!args.includes('--yes')){
        expect(result.actions).toEqual([]);planRef=result.data.plan_ref;
      }
      if(args[0]==='registry'){
        report=result.data;
        expect(report.tag_vocabulary).toContainEqual({label:'review',count:1});
        const snapshot=JSON.parse(fs.readFileSync(path.join(f.root,report.wrote),'utf8'));
        const row=snapshot.skills.find(skill=>skill.name==='pitbox');
        expect(row.updated).toEqual(expect.any(String));expect(row.updated_by).toBe('cli');
      }
      if(args[0]==='harness'){
        const row=result.data.skills.find(skill=>skill.name==='pitbox');
        expect(row.targets['claude-code'].state).toBe('not_installed');
        expect(row.targets.agents.state).toBe('missing');
      }
      if(args[0]==='update'&&args.includes('--check')){
        expect(result.actions).toEqual([]);planRef=result.data.plan_ref;
        expect(planRef).toEqual(expect.any(String));
      }
      if(args[0]==='update'&&args.includes('--yes')){expect(result.data.total).toBe(1);expect(result.data.updated).toBe(1);}
    }
    expect(report).toBeTruthy();
    const manifest=fs.readFileSync(path.join(f.root,'skills/active/meta/pitbox/skill.yaml'),'utf8');
    expect(manifest).toContain('review');
  }finally{f.cleanup();}
});

it('copy-ready agent instruction uses existing discovery, detail and installation-request tools',()=>{
  const doc=fs.readFileSync(new URL('../../docs/site/how-to/connect-agents.md',import.meta.url),'utf8');
  expect(doc).toContain('Before non-trivial tasks, call');
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);f.run(['registry','report']);
    const replies=f.mcp([{method:'tools/list'},
      {method:'tools/call',params:{name:'registry_search',arguments:{query:'pitbox',k:5}}},
      {method:'tools/call',params:{name:'skill_detail',arguments:{name:'pitbox'}}},
      {method:'tools/call',params:{name:'lifecycle_request',arguments:{skill:'pitbox',action:'sync',targets:['claude-code']}}}]);
    expect(replies[0].result.tools.map(tool=>tool.name)).toEqual(expect.arrayContaining(['registry_search','skill_detail','lifecycle_request']));
    expect(JSON.stringify(replies[1].result)).toContain('pitbox');
    expect(JSON.parse(replies[2].result.content[0].text).name).toBe('pitbox');
    expect(JSON.parse(replies[3].result.content[0].text).queued).toBe(true);
    expect(fs.existsSync(path.join(f.home,'.claude/skills/pitbox'))).toBe(false);
  }finally{f.cleanup();}
});

it('the documented proposal includes valid Skill frontmatter and queues without installation',()=>{
  const doc=fs.readFileSync(new URL('../../docs/site/how-to/connect-agents.md',import.meta.url),'utf8');
  const example=doc.match(/```\r?\npropose_skill (\{[\s\S]*?\})\r?\n```/);
  expect(example,'The connection guide needs a proposal example').not.toBeNull();
  const proposal=vm.runInNewContext(`(${example[1]})`,Object.create(null),{timeout:1000});
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const [reply]=f.mcp([{method:'tools/call',params:{name:'propose_skill',arguments:proposal}}]);
    expect(reply.result.isError).not.toBe(true);
    expect(JSON.parse(reply.result.content[0].text).queued).toBe(true);
    expect(f.run(['status']).data.skills.some(skill=>skill.name===proposal.name)).toBe(false);
    expect(fs.existsSync(path.join(f.home,'.agents/skills',proposal.name))).toBe(false);
  }finally{f.cleanup();}
});
