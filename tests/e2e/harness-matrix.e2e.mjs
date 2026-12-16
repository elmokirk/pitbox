import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';
import {stressFixture} from '../stress/fixture.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';

const results=fileURLToPath(new URL('../stress/results/',import.meta.url));
function measured(name,action,start=performance.now()){
  let error;
  try{return action();}catch(cause){error=cause;throw cause;}
  finally{
    const duration=Math.ceil(performance.now()-start);
    process.stdout.write(`${name}: ${duration}ms (${error?'fail':'pass'})\n`);
    fs.mkdirSync(results,{recursive:true});
    fs.appendFileSync(path.join(results,new Date().toISOString().slice(0,10)+'.jsonl'),JSON.stringify({scenario:name,duration_ms:duration,budget_ms:null,over_budget:false,status:error?'fail':'pass',error:error?.message?.slice(0,2000)||null})+'\n');
  }
}
function reviewed(f,args){
  const preview=f.run(args);
  expect(preview.ok).toBe(true);expect(preview.data.plan_ref).toEqual(expect.any(String));
  return f.run([...args,'--yes','--expect',preview.data.plan_ref]);
}

it('rejects a retired target from an older workspace without changing its files',()=>{
  const f=stressFixture({count:1});
  try{
    const retiredTarget='github-copilot';
    fs.appendFileSync(path.join(f.root,'registry/harnesses.yaml'),`  ${retiredTarget}: {enabled: true}\n`);
    const manifest=path.join(f.root,'skills/active/meta/generated-0000/skill.yaml');
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace(/^(targets: \[.+)\]$/m,`$1, ${retiredTarget}]`));
    writeSkill(path.join(f.home,'.copilot/skills/generated-0000'),'generated-0000');
    const audit=f.run(['harness','audit']).data;
    expect(audit.install_targets.map(target=>target.id)).toEqual(['claude-code','agents','pi','opencode','cursor']);
    audit.install_targets.push({id:retiredTarget});
    fs.writeFileSync(path.join(f.root,'registry/harness-audit.json'),JSON.stringify(audit));
    const intake=path.join(f.base,'new-intake');
    writeSkill(intake,'new-intake');
    const before=[hashTree(f.root),hashTree(f.home)];
    const tip='Remove github-copilot from registry/harnesses.yaml and from the targets list in each listed skill.yaml.';
    const notice='GitHub Copilot is no longer a Pitbox target (removed in v0.1.0). Copies in ~/.copilot/skills stay in place. Delete them by hand if you no longer need them.';
    for(const command of ['doctor','status']){
      const {warnings,data}=f.run([command]);
      expect(warnings.filter(warning=>warning.type==='retired-target')).toEqual([{type:'retired-target',message:notice,hint:tip}]);
      if(command==='doctor')expect(data.checks).toContainEqual(expect.objectContaining({id:'retired-target',status:'warn',message:notice,hint:tip}));
      const human=spawnSync(process.execPath,[cli,command],{cwd:f.base,env:f.env,encoding:'utf8'});
      expect(human.status,human.stdout+human.stderr).toBe(0);
      expect(human.stdout.split(/\r?\n/).filter(line=>line.includes('GitHub Copilot'))).toEqual([`WARN ${notice}`]);
      expect(human.stdout).toContain(`TIP: ${tip}`);
    }
    const commands=[
      ['sync','generated-0000','--target',retiredTarget],
      ['sync-all','--target',retiredTarget],
      ['harness','sync','--target',retiredTarget],
      ['diff','generated-0000','--target',retiredTarget],
      ['deactivate','generated-0000','--harness',retiredTarget],
      ['adopt','generated-0000','--install',retiredTarget],
      ['add',intake,'--install',retiredTarget],
      ['sync-all','--target',retiredTarget+',unrecognized-target']
    ];
    for(const args of commands){
      const result=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
      expect(result.status,result.stdout+result.stderr).toBe(1);
      expect(JSON.parse(result.stdout).errors).toContainEqual(expect.objectContaining({
        code:'unknown-target',
        message:args.at(-1).includes(',')?`${notice} Unsupported agent: unrecognized-target.`:notice,
        hint:'Supported: Claude Code, Codex, Grok Build, OpenCode, Pi (IDs: claude-code, agents, pi, opencode, cursor). Codex uses agents.'
      }));
    }
    const [,request,drift]=f.mcp([
      {method:'initialize'},
      {method:'tools/call',params:{name:'lifecycle_request',arguments:{skill:'generated-0000',action:'sync',targets:[retiredTarget]}}},
      {method:'tools/call',params:{name:'drift_report'}}
    ]);
    expect(JSON.stringify(request)).toContain('unknown-target');
    expect(JSON.stringify(drift)).toContain('harness-audit-incompatible');
    expect(JSON.stringify(drift)).not.toContain(retiredTarget);
    expect([hashTree(f.root),hashTree(f.home)]).toEqual(before);
    audit.install_targets.pop();
    audit.storage_groups.find(group=>group.id==='agents').members.push(retiredTarget);
    fs.writeFileSync(path.join(f.root,'registry/harness-audit.json'),JSON.stringify(audit));
    const [oldGroup]=f.mcp([{method:'tools/call',params:{name:'drift_report'}}]);
    expect(JSON.parse(oldGroup.result.content[0].text)).toMatchObject({code:'harness-audit-incompatible',stale:true});
  }finally{f.cleanup();}
});

it.each(['claude-code','agents','pi','opencode','cursor'])('harness matrix: %s install, workspace refresh with backup, removal',id=>measured(`harness-matrix-${id}`,()=>{
  const f=stressFixture({count:1});
  try{
    fs.unlinkSync(path.join(f.root,'skills/active/meta/generated-0000/near-limit.txt'));
    const targets=f.targets;
    const destination=path.join(targets.find(target=>target.id===id).destination,'generated-0000');
    const installed=path.join(destination,'SKILL.md');
    const state=()=>f.run(['harness','audit']).data.skills.find(skill=>skill.name==='generated-0000').targets[id].state;
    expect(state()).toBe('missing');
    const args=['sync','generated-0000','--target',id,'--require-plan'];
    reviewed(f,args);expect(fs.existsSync(installed)).toBe(true);expect(state()).toBe('in_sync');
    const beforeDiff=[hashTree(f.root),hashTree(f.home)];
    const comparison=f.run(['diff','generated-0000','--target',id]).data;
    expect(comparison.compared).toEqual({target:id,path:destination});
    expect(comparison.counts).toMatchObject({added:0,changed:0,removed:0});
    expect([hashTree(f.root),hashTree(f.home)]).toEqual(beforeDiff);
    const original=fs.readFileSync(installed,'utf8');
    f.apply(['edit','generated-0000','--description',`Updated fixture for ${id}`]);
    expect(['older_copy','differs']).toContain(state());
    const receipt=reviewed(f,args);
    expect(receipt.data.backups).toHaveLength(1);
    expect(fs.readFileSync(path.join(f.root,receipt.data.backups[0].backup_dir,'SKILL.md'),'utf8')).toBe(original);
    expect(fs.readFileSync(installed,'utf8')).toContain(`Updated fixture for ${id}`);
    expect(state()).toBe('in_sync');
    reviewed(f,['deactivate-selected','--skills','generated-0000','--harness',id]);
    expect(fs.existsSync(destination)).toBe(false);expect(state()).toBe('missing');
    expect(f.run(['status']).data.skills.find(skill=>skill.name==='generated-0000').lifecycle).toBe('active');
    // Unsync preserves declared active coverage; turning off removes that requirement.
    reviewed(f,['deactivate','generated-0000','--require-plan']);
    expect(state()).toBe('not_installed');
  }finally{f.cleanup();}
}));

it('pinned skills 1.11.0 installs a local Skill offline into Claude Code',context=>{
  const f=isolatedCli();
  try{
    const packageRoot=fileURLToPath(new URL('../../node_modules/skills/',import.meta.url));
    expect(JSON.parse(fs.readFileSync(path.join(packageRoot,'package.json'),'utf8')).version).toBe('1.11.0');
    const source=path.join(f.base,'local-source');writeSkill(source,'offline-installer');
    const start=performance.now();
    const result=spawnSync(process.execPath,[path.join(packageRoot,'bin/cli.mjs'),'add',source,'--skill','offline-installer','-a','claude-code','--copy','-g','-y'],{cwd:f.base,env:{...f.env,DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',CI:'1'},encoding:'utf8',timeout:30000});
    const output=result.stdout+result.stderr;
    if(result.status!==0&&output.includes('network forbidden in isolated suite')){
      process.stdout.write('SKIP pinned installer: local package requires network; network blocker refused the connection.\n');
      fs.mkdirSync(results,{recursive:true});
      fs.appendFileSync(path.join(results,new Date().toISOString().slice(0,10)+'.jsonl'),JSON.stringify({scenario:'harness-matrix-pinned-installer',duration_ms:Math.ceil(performance.now()-start),budget_ms:null,over_budget:false,status:'skip',error:'Local installer requires network; blocked offline.'})+'\n');
      context.skip();return;
    }
    measured('harness-matrix-pinned-installer',()=>{
      expect(result.error).toBeUndefined();expect(result.status,output).toBe(0);
      expect(fs.readFileSync(path.join(f.home,'.claude/skills/offline-installer/SKILL.md'),'utf8')).toBe(fs.readFileSync(path.join(source,'SKILL.md'),'utf8'));
    },start);
  }finally{f.cleanup();}
});

it('connect uses a fake Claude user-scope CLI and isolated Codex config, preserving conflicts',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const bin=path.join(f.base,'fake claude');fs.mkdirSync(bin);
    const script=path.join(bin,'claude.js'),log=path.join(f.base,'claude-calls.jsonl');
    fs.writeFileSync(script,`const fs=require('node:fs');const args=process.argv.slice(2);fs.appendFileSync(process.env.CLAUDE_LOG,JSON.stringify(args)+'\\n');if(args[1]==='get')process.exit(1);`);
    if(process.platform==='win32')fs.writeFileSync(path.join(bin,'claude.cmd'),`@echo off\r\n"${process.execPath}" "%~dp0claude.js" %*\r\n`);
    else {fs.writeFileSync(path.join(bin,'claude'),`#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`);fs.chmodSync(path.join(bin,'claude'),0o755);}
    // Use only the shim directory: the real Claude binary cannot be resolved.
    for(const key of Object.keys(f.env))if(key.toLowerCase()==='path')delete f.env[key];
    f.env.PATH=bin;f.env.CLAUDE_LOG=log;f.env.CODEX_HOME=path.join(f.home,'.codex');
    f.run(['connect','claude-code']);
    expect(fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse)).toEqual([['mcp','get','pitbox']]);
    f.run(['connect','claude-code','--yes']);
    const calls=fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);
    expect(calls.slice(0,-1).every(args=>args.join(' ')==='mcp get pitbox')).toBe(true);
    expect(calls.at(-1)).toEqual(['mcp','add','--scope','user','pitbox','-e',`PITBOX_ROOT=${f.root}`,'--','node',expect.stringContaining('mcp-server.mjs')]);
    expect(fs.existsSync(path.join(f.home,'.claude.json'))).toBe(false);
    expect(fs.existsSync(path.join(f.base,'.mcp.json'))).toBe(false);
    const config=path.join(f.env.CODEX_HOME,'config.toml');
    f.run(['connect','codex']);expect(fs.existsSync(config)).toBe(false);
    f.run(['connect','codex','--yes']);
    expect(fs.readFileSync(config,'utf8')).toContain('[mcp_servers.pitbox]');
    expect(fs.readFileSync(config,'utf8')).toContain(JSON.stringify(f.root));
    const conflict='[mcp_servers.pitbox]\ncommand = "different-tool"\n';fs.writeFileSync(config,conflict);
    const refused=spawnSync(process.execPath,[cli,'connect','codex','--yes','--json'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:15000});
    expect(refused.status).toBe(1);expect(refused.stdout).toContain('different');expect(fs.readFileSync(config,'utf8')).toBe(conflict);
  }finally{f.cleanup();}
});
