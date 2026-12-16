import {createScaleFixture} from '../fixtures/scale.mjs';
import {cancelPausedUpdate} from '../fixtures/paused-update.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {expect,it} from 'vitest';
import {workspace,callCli} from '../contracts/fixture.mjs';
import {cli,writeSkill} from '../fixtures/isolated-cli.mjs';

it('reports Inbox exclusion and separates source updates from installation refresh',()=>{
  const f=workspace(),repo=path.join(f.base,'upstream'),name='fixture-update';
  const upstream=path.join(repo,'skills',name);
  writeSkill(upstream,name);
  const git=(...args)=>{
    const result=spawnSync('git',args,{cwd:repo,env:f.env,encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);
  };
  const commit=()=>{git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-qm','Fixture update');};
  git('init');commit();
  const url='https://github.com/example/skills';
  Object.assign(f.env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(repo).href}.insteadOf`,GIT_CONFIG_VALUE_0:url,GIT_ALLOW_PROTOCOL:'file'});
  f.apply(['add',url,'--skill',name,'--category','meta']);
  const batch=['update','--all','--force'];
  const text=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000}).stdout;
  for(const flags of [[],['--check']]){
    expect(callCli(f,[...batch,...flags])).toMatchObject({plan:[],data:{inbox_excluded:1,total:0}});
  }
  expect(text([...batch,'--check'])).toContain('1 Inbox Skill not included. Activate clean ones: pitbox activate --clean-inbox');
  f.apply(['activate',name]);
  fs.mkdirSync(path.join(f.home,'.claude'),{recursive:true});
  const sync=['sync',name,'--target','claude-code'];
  f.apply(sync);
  const installed=path.join(f.home,'.claude/skills',name,'SKILL.md');
  const before=fs.readFileSync(installed,'utf8');
  fs.appendFileSync(path.join(upstream,'SKILL.md'),'\nFirst upstream update.\n');commit();
  expect(text([...batch,'--check'])).toContain('Refresh: 1 installed copy across claude-code');
  const noSync=[...batch,'--no-sync'];
  expect(text([...noSync,'--check'])).toContain('Installed copies: not refreshed (--no-sync)');
  const preview=callCli(f,[...noSync,'--check']);
  expect(callCli(f,[...noSync,'--yes','--expect',preview.data.plan_ref]).data).toMatchObject({updated:1,inbox_excluded:0});
  expect(fs.readFileSync(installed,'utf8')).toBe(before);
  f.apply(sync);
  expect(fs.readFileSync(installed,'utf8')).toContain('First upstream update.');
  fs.appendFileSync(path.join(upstream,'SKILL.md'),'\nSecond upstream update.\n');commit();
  const reviewed=callCli(f,[...batch,'--check']);
  fs.writeFileSync(path.join(f.env.PITBOX_NPM_CLI_DIR,'npx-cli.js'),'process.exit(1);');
  const result=callCli(f,[...batch,'--yes','--expect',reviewed.data.plan_ref],1);
  expect(result.data).toMatchObject({updated:1,items:expect.arrayContaining([
    expect.objectContaining({skill:name,target:'claude-code',status:'failed',error:{code:'sync-failed',message:expect.any(String),hint:expect.any(String),skill:name}})
  ])});
  expect(fs.readFileSync(path.join(f.root,'skills/active/meta',name,'SKILL.md'),'utf8')).toContain('Second upstream update.');
  expect(fs.readFileSync(installed,'utf8')).toContain('First upstream update.');
},120000);

it('cancels the reviewed update before its second item',async()=>{
  const fixture=createScaleFixture();
  try{await cancelPausedUpdate(fixture);}
  finally{fixture.cleanup();}
},180000);

// W7: update --check only reads, so a dirty Git tree does not block it; the apply keeps its refusal.
it('checks a Skill with uncommitted changes and still refuses to apply over them',()=>{
  const f=workspace(),name='dirty-check',source=path.join(f.base,'source',name);
  writeSkill(source,name);
  f.apply(['add',source,'--category','meta']);
  const git=(...args)=>expect(spawnSync('git',args,{cwd:f.root,env:f.env,encoding:'utf8'}).status).toBe(0);
  git('init','-q');git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-qm','Fixture','--allow-empty');
  fs.appendFileSync(path.join(source,'SKILL.md'),'\nUpstream change.\n');
  fs.appendFileSync(path.join(f.root,'skills/inbox/meta',name,'SKILL.md'),'\nLocal edit.\n');
  const check=spawnSync(process.execPath,[cli,'update',name,'--check'],{cwd:f.base,env:f.env,encoding:'utf8'});
  expect(check.status,check.stdout+check.stderr).toBe(0);
  expect(check.stdout).toContain('has uncommitted changes');
  expect(callCli(f,['update',name,'--yes'],1).errors[0].message).toContain('has uncommitted changes');
});
