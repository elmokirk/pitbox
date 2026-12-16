// Removal must preserve the other physical destination, even with the real installer available.
import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {createSandbox,bumpWorkspace} from './helpers/sandbox.mjs';
import {copyPath,removePath} from '../scripts/lib/fs-safe.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const installer=fileURLToPath(new URL('../node_modules/skills/dist/cli.mjs',import.meta.url));
describe('removal respects physical plan boundaries',()=>{
  it.each(['claude-code','agents'])('removes %s and preserves the other physical copy',target=>{
    const workspace=createWorkspaceFixture(),home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-removal-home-'));
    try{
      const file=path.join(workspace,'skills','active','meta','sample-skill','skill.yaml');
      fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, claude-code]'));
      for(const folder of ['.agents','.claude'])fs.cpSync(path.dirname(file),path.join(home,folder,'skills','sample-skill'),{recursive:true});
      const bin=path.join(workspace,'real-installer-runner');fs.mkdirSync(bin);
      const marker=path.join(workspace,'remover-called');
      fs.writeFileSync(path.join(bin,'npx-cli.js'),`require('node:fs').writeFileSync(${JSON.stringify(marker)},'called');const {spawnSync}=require('node:child_process');const result=spawnSync(process.execPath,[${JSON.stringify(installer)},...process.argv.slice(3)],{env:process.env,encoding:'utf8'});process.stdout.write(result.stdout||'');process.stderr.write(result.stderr||'');process.exit(result.status??1);`);
      const env={...process.env,PITBOX_ROOT:workspace,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:'',XDG_CONFIG_HOME:'',CODEX_HOME:path.join(home,'.codex'),PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin,SKILLS_CLI_SPEC:'',DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',npm_config_offline:'true'};
      const run=args=>spawnSync(process.execPath,[cli,'deactivate','sample-skill','--harness',target,...args,'--json'],{env,encoding:'utf8',timeout:20000});
      const preview=run([]);expect(preview.status,preview.stdout).toBe(0);
      const result=run(['--yes','--expect',JSON.parse(preview.stdout).data.plan_ref]);
      expect(result.status,result.stdout+result.stderr).toBe(0);
      expect(fs.existsSync(marker)).toBe(false);
      const removed=target==='agents'?'.agents':'.claude',retained=target==='agents'?'.claude':'.agents';
      expect(fs.existsSync(path.join(home,removed,'skills','sample-skill'))).toBe(false);
      expect(fs.existsSync(path.join(home,retained,'skills','sample-skill','SKILL.md'))).toBe(true);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  });
});

describe('installer source integrity',()=>{
  it.each([
    ['Codex copy',['-a','codex','--copy']],
    ['shared copy and Claude Code link',['-a','claude-code','-a','codex']],
    ['two agent copies',['-a','claude-code','-a','codex','--copy']]
  ])('refreshes an adopted %s without changing its foreign installer entry',(_label,agents)=>{
    const sb=createSandbox({name:'adopted-refresh'});
    try{
      const name='adopted-refresh',source=sb.source(name);
      const installed=spawnSync(process.execPath,[installer,'add',source,'-g','--skill',name,...agents,'-y'],{
        cwd:sb.base,env:sb.env,encoding:'utf8',timeout:30000
      });
      expect(installed.status,installed.stdout+installed.stderr).toBe(0);
      const lockBefore=fs.readFileSync(sb.lockFile());
      sb.apply(['adopt',name,'--activate']);
      bumpWorkspace(sb,name,'Reviewed replacement after adoption.');
      const args=['sync',name,'--target','agents','--replace-divergent'];
      const preview=sb.exec(args);
      expect(preview.status,preview.text).toBe(0);
      expect(preview.json.plan[0].detail).toContain('preserve the original installer entry');
      expect(preview.json.data.invocation).toEqual([]);
      const apply=sb.exec([...args,'--yes','--expect',preview.json.data.plan_ref],{
        env:{PITBOX68_INSTALLER:path.join(sb.base,'must-not-start.mjs')}
      });
      expect(apply.status,apply.text).toBe(0);
      expect(fs.readFileSync(path.join(sb.installed('agents',name),'SKILL.md')))
        .toEqual(fs.readFileSync(path.join(sb.skillDir(name),'SKILL.md')));
      expect(fs.readFileSync(sb.lockFile())).toEqual(lockBefore);
      expect(apply.json.data.restore).toHaveLength(1);
      bumpWorkspace(sb,name,'A second reviewed update.');
      expect(sb.applyRaw(args).status).toBe(0);
      expect(fs.readFileSync(path.join(sb.installed('agents',name),'SKILL.md')))
        .toEqual(fs.readFileSync(path.join(sb.skillDir(name),'SKILL.md')));
      expect(fs.readFileSync(sb.lockFile())).toEqual(lockBefore);
    }finally{sb.cleanup();}
  },45000);

  it('removes a fresh unverified copy and its new lock entry through the real installer',()=>{
    const sb=createSandbox({name:'discard-failed'});
    try{
      const name='discard-failed',shim=path.join(sb.base,'corrupt-copy.mjs');
      const log=path.join(sb.base,'installer-actions');
      sb.apply(['add',sb.source(name)]);
      sb.apply(['activate',name]);
      fs.writeFileSync(shim,`import fs from 'node:fs';import {spawn,spawnSync} from 'node:child_process';
const args=process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)},args[0]+'\\n');
const result=spawnSync(process.execPath,[${JSON.stringify(installer)},...args],{env:process.env,timeout:30000});
if(args[0]==='add'&&result.status===0)
  fs.appendFileSync(${JSON.stringify(path.join(sb.installed('agents',name),'SKILL.md'))},'Changed after installation.');
process.exit(result.status??1);`);
      const result=sb.applyRaw(['sync',name,'--target','agents'],{env:{PITBOX68_INSTALLER:shim}});
      expect(result.status).not.toBe(0);
      expect(result.json.errors[0].message).toContain('did not copy the reviewed bytes');
      expect(fs.readFileSync(log,'utf8').trim().split(/\r?\n/)).toEqual(['add','remove']);
      expect(sb.readLock().skills[name]).toBeUndefined();
      expect(fs.existsSync(sb.installed('agents',name))).toBe(false);
      expect(fs.existsSync(path.join(sb.root,'registry','_install-src',name))).toBe(false);
    }finally{sb.cleanup();}
  },45000);
});

it('refuses concurrent harness sync while an installer refresh holds its snapshot',async()=>{
  const sb=createSandbox({name:'held-installer-refresh'});
  try{
    const first='held-first',second='held-second';
    sb.addInstalled(first,'agents');
    bumpWorkspace(sb,first,'Reviewed refresh.\n');
    sb.apply(['add',sb.source(second)]);
    sb.apply(['activate',second]);
    const args=['sync',first,'--target','agents'];
    const harness=['harness','sync','--target','agents','--skill',second];
    const preview=sb.run(args),otherPreview=sb.run(harness);
    const ready=path.join(sb.base,'installer-ready'),release=path.join(sb.base,'release');
    const double=path.join(sb.base,'held-installer.mjs');
    const lock=sb.lockFile();
    fs.writeFileSync(double,`import fs from 'node:fs';import path from 'node:path';
const args=process.argv.slice(2),source=args[1],name=args[args.indexOf('--skill')+1];
const lock=${JSON.stringify(lock)},before=JSON.parse(fs.readFileSync(lock));
const body=fs.readFileSync(path.join(source,'SKILL.md'));
fs.writeFileSync(${JSON.stringify(ready)},'held');
const until=Date.now()+20000;
while(!fs.existsSync(${JSON.stringify(release)})&&Date.now()<until)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25);
if(!fs.existsSync(${JSON.stringify(release)}))process.exit(3);
const dst=path.join(process.env.HOME,'.agents','skills',name);
fs.writeFileSync(path.join(dst,'SKILL.md'),body);
before.skills[name]={...before.skills[name],source,updatedAt:new Date().toISOString()};
fs.writeFileSync(lock,JSON.stringify(before));`);
    const child=spawn(process.execPath,[sb.product.cli,...args,'--yes','--expect',preview.data.plan_ref,'--json'],{
      cwd:sb.base,env:{...sb.env,PITBOX68_INSTALLER:double},stdio:['ignore','pipe','pipe'],timeout:30000
    });
    let stdout='',stderr='';
    child.stdout.on('data',data=>stdout+=data);
    child.stderr.on('data',data=>stderr+=data);
    const closed=new Promise((resolve,reject)=>{
      child.once('error',reject);
      child.once('close',resolve);
    });
    let other;
    try{
      const deadline=Date.now()+12000;
      while(!fs.existsSync(ready)&&Date.now()<deadline)await delay(25);
      expect(fs.existsSync(ready),stderr).toBe(true);
      other=sb.exec([...harness,'--yes','--expect',otherPreview.data.plan_ref],{timeout:10000});
    }finally{fs.writeFileSync(release,'');await closed;}
    expect(other.status,other.text).toBe(1);
    expect(other.json.errors[0].code).toBe('workspace-busy');
    expect(await closed,stdout+stderr).toBe(0);
    const source=sb.readLock().skills[first].source;
    expect(fs.readFileSync(path.join(source,'SKILL.md'))).toEqual(fs.readFileSync(path.join(sb.skillDir(first),'SKILL.md')));
    expect(fs.existsSync(sb.installed('agents',second))).toBe(false);
    expect(sb.readLock().skills[second]).toBeUndefined();
  }finally{sb.cleanup();}
},45000);

it('leaves a foreign agents copy intact when the Skill was adopted from Claude Code',()=>{
  const sb=createSandbox({name:'foreign-copy'});
  try{
    const name='foreign-copy',source=sb.source(name);
    const foreign=spawnSync(process.execPath,[installer,'add',source,'-g','--skill',name,'-a','codex','--copy','-y'],{
      cwd:sb.base,env:sb.env,encoding:'utf8',timeout:30000
    });
    expect(foreign.status,foreign.stdout+foreign.stderr).toBe(0);
    const copy=path.join(sb.installed('agents',name),'SKILL.md');
    const before=fs.readFileSync(copy),lock=fs.readFileSync(sb.lockFile());
    const claude=sb.installed('claude-code',name);
    fs.mkdirSync(claude,{recursive:true});
    fs.writeFileSync(path.join(claude,'SKILL.md'),'---\nname: foreign-copy\ndescription: Claude original.\n---\nClaude bytes.\n');
    sb.apply(['adopt','--path',claude,'--activate']);
    const args=['sync',name,'--target','agents','--replace-divergent'];
    const preview=sb.run(args);
    expect(preview.plan[0]).toMatchObject({type:'skip',code:'foreign-installer-entry',
      reason:expect.stringContaining('could not verify')});
    expect(preview.plan[0].detail).toBeUndefined();
    expect(preview.data.invocation).toEqual([]);
    const apply=sb.applyRaw(args);
    expect(apply.status).toBe(1);
    expect(apply.json.errors[0].code).toBe('foreign-installer-entry');
    expect(fs.readFileSync(copy)).toEqual(before);
    expect(fs.readFileSync(sb.lockFile())).toEqual(lock);
  }finally{sb.cleanup();}
},45000);

it.each([
  ['spaces', 'with spaces'],
  ['Unicode', 'with \u00e4\u00f6\u00fc\u00df\u00e9\u4e2d']
])('RISK-F7T-08 resolves the real installer through paths with %s and ignores ancestor executables',(_label,segment)=>{
  const sb=createSandbox({name:`real-npm-resolver ${segment}`});
  try{
    const packageSpec='skills@1.11.0';
    const cache=path.join(sb.base,'npm-cache'),temp=path.join(sb.base,'resolver-temp');
    fs.mkdirSync(temp);
    const npmEnv={...sb.env,TMP:temp,TEMP:temp,TMPDIR:temp,npm_config_cache:cache,
      npm_config_offline:'false',npm_config_prefer_offline:'true'};
    delete npmEnv.PITBOX_DEBUG;
    delete npmEnv.PITBOX_NPM_CLI_DIR;
    delete npmEnv.PITBOX68_INSTALLER;
    const npmCli=path.join(path.dirname(process.execPath),'node_modules','npm','bin','npx-cli.js');
    const installerArgs=['--yes',packageSpec,'--version'];
    const warm=spawnSync(process.platform==='win32'?process.execPath:'npx',
      process.platform==='win32'?[npmCli,...installerArgs]:installerArgs,
      {cwd:sb.base,env:npmEnv,encoding:'utf8',timeout:60000});
    expect(warm.status,warm.error?.message||warm.stderr).toBe(0);
    expect(warm.stdout.trim()).toBe('1.11.0');
    const bin=path.join(sb.base,'node_modules','.bin');
    fs.mkdirSync(bin,{recursive:true});
    const marker=path.join(sb.base,'node-shadow-called');
    const fake=path.join(bin,process.platform==='win32'?'node.cmd':'node');
    const program=process.platform==='win32'?'@echo called>"%PITBOX_TEST_NODE_MARKER%"\r\n@exit /b 31\r\n'
      :'#!/bin/sh\nprintf called > "$PITBOX_TEST_NODE_MARKER"\nexit 31\n';
    fs.writeFileSync(fake,program,{mode:0o755});
    const name='warm-cache-install';
    sb.apply(['add',sb.source(name)]);
    sb.apply(['activate',name]);
    const shellMarker=path.join(sb.base,'shell-shadow-called');
    if(process.platform!=='win32'){
      fs.writeFileSync(path.join(bin,'sh'),'#!/bin/sh\nprintf called > "$PITBOX_TEST_SHELL_MARKER"\nexit 32\n',{mode:0o755});
    }
    const env={PITBOX_DEBUG:'0',PITBOX_NPM_CLI_DIR:'',TMP:temp,TEMP:temp,TMPDIR:temp,
      npm_config_cache:cache,npm_config_offline:'true',PITBOX_TEST_NODE_MARKER:marker,PITBOX_TEST_SHELL_MARKER:shellMarker};
    if(process.platform==='win32'){
      copyPath(process.execPath,path.join(bin,'cmd.exe'));
      env.ComSpec='';
    }
    const result=sb.applyRaw(['sync',name,'--target','agents'],{env,timeout:60000});
    expect(result.status,result.text).toBe(0);
    expect(fs.existsSync(marker)).toBe(false);
    expect(fs.existsSync(shellMarker)).toBe(false);
    const entry=sb.readLock().skills[name];
    expect(entry.source).toBe(path.join(sb.root,'registry','_install-src',name));
    const reviewed=fs.readFileSync(path.join(sb.skillDir(name),'SKILL.md'));
    expect(fs.readFileSync(path.join(entry.source,'SKILL.md'))).toEqual(reviewed);
    expect(fs.readFileSync(path.join(sb.installed('agents',name),'SKILL.md'))).toEqual(reviewed);
  }finally{sb.cleanup();}
},120000);

it.each(['fresh','refresh'])('completes an interrupted %s when the copy was written before its installer entry',async kind=>{
  const sb=createSandbox({name:'interrupted-'+kind});
  try{
    const name='interrupted-copy',args=['sync',name,'--target','agents'];
    if(kind==='refresh'){
      sb.addInstalled(name,'agents');
      bumpWorkspace(sb,name,'Reviewed refresh after interruption.\n');
    }else{
      sb.apply(['add',sb.source(name)]);
      sb.apply(['activate',name]);
    }
    const before=sb.readLock().skills[name];
    const preview=sb.run(args),marker=path.join(sb.base,'copy-written'),double=path.join(sb.base,'pause-before-lock.mjs');
    const target=sb.installed('agents',name);
    const copyHelper=new URL('../scripts/lib/fs-safe.mjs',import.meta.url).href;
    fs.writeFileSync(double,`import fs from 'node:fs';import {copyPath} from ${JSON.stringify(copyHelper)};
copyPath(process.argv[3],${JSON.stringify(target)},{recursive:true});
fs.writeFileSync(${JSON.stringify(marker)},String(process.pid));
setTimeout(()=>{},25000);`);
    const child=spawn(process.execPath,[sb.product.cli,...args,'--yes','--expect',preview.data.plan_ref,'--json'],{
      cwd:sb.base,env:{...sb.env,PITBOX68_INSTALLER:double},stdio:'ignore',timeout:35000
    });
    const closed=new Promise((resolve,reject)=>{
      child.once('error',reject);
      child.once('close',resolve);
    });
    let installerPid,stopError;
    try{
      const deadline=Date.now()+15000;
      while(!fs.existsSync(marker)&&Date.now()<deadline)await delay(25);
      expect(fs.existsSync(marker)).toBe(true);
      installerPid=Number(fs.readFileSync(marker,'utf8'));
      expect(Number.isSafeInteger(installerPid)&&installerPid>0).toBe(true);
    }finally{
      // The double never writes a lock entry. End only the two processes started by the test.
      child.kill('SIGKILL');
      await closed;
      if(Number.isSafeInteger(installerPid)&&installerPid>0){
        try{process.kill(installerPid,'SIGKILL');}
        catch(error){if(error.code!=='ESRCH')stopError=error;}
      }
    }
    expect(stopError).toBeUndefined();
    expect(await closed).not.toBe(0);
    expect(sb.readLock().skills[name]).toEqual(before);
    expect(fs.readFileSync(path.join(target,'SKILL.md'))).toEqual(fs.readFileSync(path.join(sb.skillDir(name),'SKILL.md')));
    for(const file of ['ui-actions.lock','sync-runs/install.lock'])
      removePath(path.join(sb.root,'private','local',file),{force:true});
    const recovered=sb.run(args);
    expect(recovered.plan[0].type).toBe('refresh');
    const applied=sb.run([...args,'--yes','--expect',recovered.data.plan_ref]);
    expect(applied.data.already_installed).toBeUndefined();
    const snapshot=sb.readLock().skills[name].source;
    expect(fs.readFileSync(path.join(snapshot,'SKILL.md'))).toEqual(fs.readFileSync(path.join(target,'SKILL.md')));
    expect(fs.existsSync(path.join(path.dirname(snapshot),'.pitbox-src-'+name))).toBe(false);
  }finally{sb.cleanup();}
},50000);

it('uninstalls through the original installer and settles only the named stale snapshot journal',()=>{
  const sb=createSandbox({name:'uninstall-journal'});
  try{
    const name='journal-remove',other='journal-keep';
    sb.addInstalled(name,'agents');
    sb.addInstalled(other,'agents');
    const entry=sb.readLock().skills[name];
    const makeJournal=(name,entry)=>{
      const dir=path.join(path.dirname(entry.source),'.pitbox-src-'+name);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir,'entry.json'),JSON.stringify(entry));
      copyPath(entry.source,path.join(dir,'backup'),{recursive:true});
      return dir;
    };
    const pending=makeJournal(name,entry);
    const untouched=makeJournal(other,sb.readLock().skills[other]);
    const unrelatedBefore=fs.readFileSync(path.join(untouched,'entry.json'));
    sb.apply(['deactivate',name,'--harness','agents']);
    expect(fs.existsSync(pending)).toBe(false);
    expect(fs.existsSync(entry.source)).toBe(false);
    expect(fs.existsSync(sb.installed('agents',name))).toBe(false);
    expect(sb.readLock().skills[name]).toBeUndefined();
    expect(fs.readFileSync(path.join(untouched,'entry.json'))).toEqual(unrelatedBefore);
  }finally{sb.cleanup();}
},45000);
