import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';

function fixture(){
  const f=isolatedCli();
  try{
    const checkout=path.join(f.base,'upstream');
    const bare=path.join(f.base,'upstream.git');
    const folder='skills/example-tool';
    const upstream=path.join(checkout,folder,'SKILL.md');
    const local=path.join(f.root,'skills/inbox/knowledge/example-tool/SKILL.md');
    const url='https://github.com/example/update-fixture';
    const source=url+'/tree/main/'+folder;
    Object.assign(f.env,{
      GIT_ALLOW_PROTOCOL:'file',
      GIT_CONFIG_COUNT:'1',
      GIT_CONFIG_KEY_0:`url.${pathToFileURL(bare).href}.insteadOf`,
      GIT_CONFIG_VALUE_0:url+'.git'
    });
    writeSkill(path.dirname(upstream),'example-tool');
    const git=(...args)=>{
      const result=spawnSync('git',args,{cwd:checkout,env:f.env,encoding:'utf8',timeout:15000});
      expect(result.status,result.error?.message||result.stderr).toBe(0);
    };
    const commit=()=>{
      git('add','-A');
      git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-m','fixture');
    };
    git('init','-b','main');
    commit();
    git('clone','--bare','.',bare);
    f.apply(['init',f.root]);
    f.apply(['ingest-from',source]);
    const args=['update','example-tool','--from',source,'--no-sync','--force'];
    const preview=()=>f.run([...args,'--check']);
    const apply=ref=>spawnSync(process.execPath,[cli,...args,'--yes','--expect',ref,'--json'],{
      cwd:f.base,env:f.env,encoding:'utf8',timeout:60000
    });
    const changeSource=()=>{
      fs.appendFileSync(upstream,'\nRevised upstream instructions.\n');
      commit();
      git('push',bare,'main');
    };
    return {preview,apply,local,changeSource,cleanup:f.cleanup};
  }catch(error){f.cleanup();throw error;}
}

it('reuses the reference across unchanged GitHub previews and accepts it on apply',()=>{
  const f=fixture();
  try{
    const first=f.preview().data,second=f.preview().data;
    expect(first.changed).toBe(false);
    expect(second.plan_ref).toMatch(/^[0-9a-f]{64}$/);
    expect(second.plan_ref).toBe(first.plan_ref);
    const applied=f.apply(second.plan_ref);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(JSON.parse(applied.stdout).data).toMatchObject({changed:false,plan_ref:second.plan_ref});
  }finally{f.cleanup();}
},120000);

it('refuses an unchanged preview reference after the upstream source changes',()=>{
  const f=fixture();
  try{
    const before=fs.readFileSync(f.local,'utf8');
    const reviewed=f.preview().data.plan_ref;
    f.changeSource();
    const current=f.preview().data;
    expect(current.changed).toBe(true);
    expect(current.plan_ref).not.toBe(reviewed);
    const applied=f.apply(reviewed);
    expect(applied.status,applied.stdout+applied.stderr).toBe(1);
    expect(JSON.parse(applied.stdout).errors).toContainEqual(expect.objectContaining({
      message:expect.stringContaining('Plan changed')
    }));
    expect(fs.readFileSync(f.local,'utf8')).toBe(before);
  }finally{f.cleanup();}
},120000);

it('requires a fresh update preview when installed targets resolve under another home',()=>{
  const f=isolatedCli();
  try{
    const source=path.join(f.base,'example-tool');
    writeSkill(source,'example-tool');
    f.apply(['init',f.root]);
    f.apply(['ingest-from',source]);
    f.apply(['activate','example-tool']);
    f.apply(['sync','example-tool','--target','codex']);
    const otherHome=path.join(f.base,'other-home');
    const relative=path.join('.agents','skills','example-tool');
    const installed=path.join(f.home,relative);
    const other=path.join(otherHome,relative);
    fs.mkdirSync(path.dirname(other),{recursive:true});
    fs.cpSync(installed,other,{recursive:true});
    const before=fs.readFileSync(path.join(other,'SKILL.md'),'utf8');
    fs.appendFileSync(path.join(source,'SKILL.md'),'\nRevised instructions.\n');
    const args=['update','example-tool','--from',source,'--force'];
    const reviewed=f.run([...args,'--check']).data.plan_ref;
    Object.assign(f.env,{HOME:otherHome,USERPROFILE:otherHome});
    const apply=ref=>spawnSync(process.execPath,[cli,...args,'--yes','--expect',ref,'--json'],{
      cwd:f.base,env:f.env,encoding:'utf8',timeout:30000
    });
    const stale=apply(reviewed);
    expect(stale.status,stale.stdout+stale.stderr).toBe(1);
    expect(JSON.parse(stale.stdout).errors).toContainEqual(expect.objectContaining({
      message:expect.stringContaining('Plan changed')
    }));
    expect(fs.readFileSync(path.join(other,'SKILL.md'),'utf8')).toBe(before);
    const fresh=apply(f.run([...args,'--check']).data.plan_ref);
    expect(fresh.status,fresh.stdout+fresh.stderr).toBe(0);
    expect(fs.readFileSync(path.join(other,'SKILL.md'),'utf8')).toContain('Revised instructions.');
    expect(fs.readFileSync(path.join(installed,'SKILL.md'),'utf8')).toBe(before);
  }finally{f.cleanup();}
},120000);

it('keeps adopt references stable beside invalid archives and refuses changed archive bytes',()=>{
  const f=isolatedCli();
  try{
    const source=path.join(f.base,'adoption-source');
    writeSkill(path.join(source,'example-tool'),'example-tool');
    const archive=path.join(source,'invalid.skill');
    fs.writeFileSync(archive,'Invalid archive.');
    f.apply(['init',f.root]);
    const args=['adopt','--path',source];
    const first=f.run(args);
    expect(first.warnings).toContainEqual(expect.objectContaining({type:'invalid-skill-archive'}));
    expect(f.run(args).data.plan_ref).toBe(first.data.plan_ref);
    fs.writeFileSync(archive,'Changed invalid archive.');
    const stale=spawnSync(process.execPath,[cli,...args,'--yes','--expect',first.data.plan_ref,'--json'],{
      cwd:f.base,env:f.env,encoding:'utf8',timeout:30000
    });
    expect(stale.status,stale.stdout+stale.stderr).toBe(1);
    expect(JSON.parse(stale.stdout).errors).toContainEqual(expect.objectContaining({
      message:expect.stringContaining('Plan changed')
    }));
    const second=f.run(args);
    expect(second.data.plan_ref).not.toBe(first.data.plan_ref);
    const applied=f.run([...args,'--yes','--expect',second.data.plan_ref]);
    expect(applied.ok).toBe(true);
    expect(applied.actions).toContainEqual(expect.objectContaining({target:'example-tool'}));
  }finally{f.cleanup();}
},120000);

it.each(['update','sync'])('refuses to install after %s confirmation retargets the destination',command=>{
  const f=isolatedCli();
  try{
    const name='example-tool',source=path.join(f.base,name);
    writeSkill(source,name);
    f.apply(['init',f.root]);
    f.apply(['ingest-from',source]);
    f.apply(['activate',name]);
    f.apply(['sync',name,'--target','agents']);
    const destination=path.join(f.home,'.agents','skills');
    const first=path.join(f.base,'target-a'),second=path.join(f.base,'target-b');
    fs.renameSync(destination,first);
    fs.cpSync(first,second,{recursive:true});
    fs.symlinkSync(first,destination,'junction');
    const files=[first,second].map(target=>path.join(target,name,'SKILL.md'));
    const before=files.map(file=>fs.readFileSync(file,'utf8'));
    fs.appendFileSync(path.join(source,'SKILL.md'),'\nRevised instructions.\n');
    const update=['update',name,'--from',source,'--force'];
    if(command==='sync')f.apply([...update,'--no-sync']);
    const args=command==='update'?update:['sync',name,'--target','agents'];
    const prompt=command==='update'?'Sync example-tool to ':'Sync example-tool?';
    const hook=path.join(f.base,'confirm.mjs');
    fs.writeFileSync(hook,`
import fs from 'node:fs';
import readline from 'node:readline/promises';
Object.defineProperty(process.stdin,'isTTY',{value:true});
readline.createInterface=()=>{
  let matched=false;
  return {
    async question(question){matched=question.startsWith(${JSON.stringify(prompt)});return 'yes';},
    close(){
      if(!matched)return;
      fs.unlinkSync(${JSON.stringify(destination)});
      fs.symlinkSync(${JSON.stringify(second)},${JSON.stringify(destination)},'junction');
    }
  };
};
`);
    const result=spawnSync(process.execPath,['--import',pathToFileURL(hook).href,cli,...args],{
      cwd:f.base,env:f.env,encoding:'utf8',timeout:30000
    });
    expect(fs.realpathSync(destination)).toBe(fs.realpathSync(second));
    expect(result.status,result.stdout+result.stderr).toBe(1);
    expect(result.stdout+result.stderr).toContain('Plan changed');
    if(command==='update')expect(result.stderr).toContain('Run pitbox sync example-tool');
    expect(files.map(file=>fs.readFileSync(file,'utf8'))).toEqual(before);
  }finally{f.cleanup();}
},120000);

it.each(['add junction','add same path','add after staging','library --yes','harness sync','sync-all'])('preserves both targets when %s changes the reviewed destination',scenario=>{
  const f=isolatedCli();
  try{
    const name='example-tool',source=path.join(f.base,name);
    writeSkill(source,name);
    f.apply(['init',f.root]);
    const library=scenario.startsWith('library');
    const bulk=['harness sync','sync-all'].includes(scenario);
    if(library||bulk){
      f.apply(['ingest-from',source]);
      f.apply(['activate',name]);
    }
    if(library){
      fs.writeFileSync(path.join(f.root,'registry','libraries.yaml'),'libraries:\n  example-library:\n    description: Test library\n');
      const manifest=path.join(f.root,'skills','active','knowledge',name,'skill.yaml');
      fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace(/^library: null$/m,'library: example-library'));
      f.apply(['registry','build']);
    }
    const destination=path.join(f.home,'.agents','skills');
    const first=path.join(f.base,'target-a'),second=path.join(f.base,'target-b'),original=path.join(f.base,'original');
    for(const dir of [first,second])fs.mkdirSync(dir);
    fs.mkdirSync(path.dirname(destination),{recursive:true});
    fs.symlinkSync(first,destination,'junction');
    const samePath=scenario==='add same path';
    const afterStaging=scenario==='add after staging';
    const change=samePath
      ? `fs.renameSync(${JSON.stringify(first)},${JSON.stringify(original)});fs.renameSync(${JSON.stringify(second)},${JSON.stringify(first)});`
      : `fs.unlinkSync(${JSON.stringify(destination)});fs.symlinkSync(${JSON.stringify(second)},${JSON.stringify(destination)},'junction');`;
    const hook=path.join(f.base,'confirm.mjs');
    const prompt=scenario==='harness sync'?'Execute harness sync plan?':scenario==='sync-all'?'Continue?':'Stage ';
    fs.writeFileSync(hook,`
import fs from 'node:fs';
import readline from 'node:readline/promises';
Object.defineProperty(process.stdin,'isTTY',{value:true});
readline.createInterface=()=>({
  async question(question){this.outer=question.startsWith(${JSON.stringify(prompt)});return 'yes';},
  close(){if(this.outer){${afterStaging?'':change}}}
});
if(${library||afterStaging}){
  const log=console.log;
  let changed=false;
  console.log=(...args)=>{
    if(!changed&&String(args[0]).startsWith(${JSON.stringify(library?'PLAN install:':'PLAN sync:')})){changed=true;${change}}
    log(...args);
  };
}
`);
    const args=library?['library','install','example-library','--yes']:bulk
      ?[...scenario.split(' '),'--target',scenario==='harness sync'?'codex':'agents']
      :['add',source,'--install','agents'];
    const result=spawnSync(process.execPath,['--import',pathToFileURL(hook).href,cli,...args],{
      cwd:f.base,env:f.env,encoding:'utf8',timeout:30000
    });
    expect(fs.realpathSync(destination)).toBe(fs.realpathSync(samePath?first:second));
    expect(fs.existsSync(samePath?original:first)).toBe(true);
    expect(result.status,result.stdout+result.stderr).toBe(1);
    expect(result.stdout+result.stderr).toContain('Plan changed');
    if(scenario==='harness sync')expect(result.stdout).toContain('0 skill(s) synchronized');
    if(scenario==='sync-all'){
      const runId=result.stdout.match(/Batch ([a-f0-9-]+): 0\/\d+ batches succeeded/)?.[1];
      expect(runId).toBeDefined();
      const receipt=f.run(['sync-all','--status',runId]);
      expect(receipt.data.skill_results.map(copy=>copy.result)).toEqual(['failed','failed']);
    }
    expect(result.stderr).not.toMatch(/(?:[a-z]:[\\/]|[a-z]%3a|file:\/\/)/i);
    for(const dir of samePath?[original,first]:[first,second])expect(fs.readdirSync(dir)).toEqual([]);
  }finally{f.cleanup();}
},120000);

it.each(['sync','sync-all'])('%s fails external verification and restores the reviewed copy when the installer retargets the junction',command=>{
  const f=isolatedCli();
  try{
    const name='example-tool',source=path.join(f.base,name);
    writeSkill(source,name);
    f.apply(['init',f.root]);
    f.apply(['ingest-from',source]);
    f.apply(['activate',name]);
    f.apply(['sync',name,'--target','agents']);
    const helper='example-helper';
    if(command==='sync-all'){
      const helperSource=path.join(f.base,helper);
      writeSkill(helperSource,helper);
      f.apply(['ingest-from',helperSource]);
      f.apply(['activate',helper]);
      f.apply(['sync',helper,'--target','agents']);
    }
    const destination=path.join(f.home,'.agents','skills');
    const first=path.join(f.base,'target-a'),second=path.join(f.base,'target-b');
    fs.renameSync(destination,first);
    fs.symlinkSync(first,destination,'junction');
    const oldFile=path.join(first,name,'SKILL.md');
    const before=fs.readFileSync(oldFile,'utf8');
    fs.appendFileSync(path.join(source,'SKILL.md'),'Revised instructions.\n');
    f.apply(['update',name,'--from',source,'--force','--no-sync']);
    const active=path.join(f.root,'skills','active','knowledge',name);
    fs.cpSync(active,path.join(second,name),{recursive:true});
    if(command==='sync-all')fs.cpSync(path.join(first,helper),path.join(second,helper),{recursive:true});
    const secondFile=path.join(second,name,'SKILL.md');
    const secondBefore=fs.readFileSync(secondFile,'utf8');
    const installer=path.join(f.env.PITBOX_NPM_CLI_DIR,'npx-cli.js');
    fs.appendFileSync(installer,`
fs.unlinkSync(${JSON.stringify(destination)});
fs.symlinkSync(${JSON.stringify(second)},${JSON.stringify(destination)},'junction');
`);
    const args=command==='sync'?['sync',name,'--target','agents']:['sync-all','--skills',`${name},${helper}`,'--target','agents'];
    const preview=f.run(args);
    const result=spawnSync(process.execPath,[cli,...args,'--json','--yes','--expect',preview.data.plan_ref],{
      cwd:f.base,env:f.env,encoding:'utf8',timeout:30000
    });
    expect(fs.realpathSync(destination)).toBe(fs.realpathSync(second));
    expect(result.status,result.stdout+result.stderr).toBe(1);
    const body=JSON.parse(result.stdout);
    if(command==='sync-all'){
      expect(body.actions[0]).toMatchObject({result:'failed',applied:[]});
      expect(body.data.skill_results).toEqual([helper,name].map(name=>expect.objectContaining({name,result:'failed'})));
      const receipt=f.run(['sync-all','--status',body.data.run_id]);
      expect(receipt.data.skill_results).toEqual(body.data.skill_results);
    }
    expect(body.errors[0]).toMatchObject({code:'plan-stale',hint:expect.stringContaining(command==='sync'?'pitbox sync example-tool':'pitbox sync-all')});
    expect(JSON.stringify(body.errors)+result.stderr).not.toMatch(/(?:[a-z]:[\\/]|[a-z]%3a|file:\/\/)/i);
    expect(fs.readFileSync(oldFile,'utf8')).toBe(before);
    expect(fs.readFileSync(secondFile,'utf8')).toBe(secondBefore);
  }finally{f.cleanup();}
},120000);
