// Plan 0.1.1, automatic history: the check of every commit covers only what the commit changes, and still refuses a
// registry row that carries another Skill's uncommitted edit and a new cross-Skill error (TM K1-01, K1-02).
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {afterEach,beforeEach,expect,it} from 'vitest';
import {commitWrite} from '../scripts/lib/history.mjs';
import {loadWorkspace,registryText} from '../scripts/lib/workspace.mjs';
import {createSandbox} from './helpers/sandbox.mjs';

let sb,saved;
beforeEach(()=>{
  sb=createSandbox({name:'history-check'});
  saved={GIT_CONFIG_GLOBAL:process.env.GIT_CONFIG_GLOBAL,GIT_CONFIG_NOSYSTEM:process.env.GIT_CONFIG_NOSYSTEM};
  Object.assign(process.env,{GIT_CONFIG_GLOBAL:sb.env.GIT_CONFIG_GLOBAL,GIT_CONFIG_NOSYSTEM:'1'});
});
afterEach(()=>{
  for(const [key,value] of Object.entries(saved))if(value===undefined)delete process.env[key];else process.env[key]=value;
  sb.cleanup();
});
const head=()=>sb.git(['rev-parse','HEAD']).stdout.trim();
const rel=dir=>path.relative(sb.root,dir).split(path.sep).join('/');
// A copy of an installed Skill under a new name, the way an intake would write it.
function copySkill(from,name){
  const dir=path.join(path.dirname(from),name);
  fs.cpSync(from,dir,{recursive:true});
  for(const file of ['SKILL.md','skill.yaml']){
    const target=path.join(dir,file);
    fs.writeFileSync(target,fs.readFileSync(target,'utf8').replace(/^(\s*name:\s*)\S+$/m,`$1${name}`));
  }
  return dir;
}

it('RISK-K1-01 the incremental check refuses a registry row that carries another Skill\'s uncommitted edit',()=>{
  sb.addInstalled('other');
  sb.addInstalled('target');
  const before=head();
  // The user's edit to another Skill stays uncommitted; a projection rebuilt from the worktree blesses it.
  fs.appendFileSync(path.join(sb.skillDir('other'),'SKILL.md'),'An uncommitted user edit.\n');
  const registry=path.join(sb.root,'registry','skills.yaml');
  fs.writeFileSync(registry,registryText(sb.root,loadWorkspace(sb.root)));
  // A run that applied nothing but the projection (K1-01), and one with its own new Skill (K1-02).
  expect(commitWrite(sb.root,['registry/skills.yaml'],'test')).toMatchObject({status:'failed',
    warning:expect.stringMatching(/would fail pitbox validate: .*other: behavior changed without version bump/)});
  const own=copySkill(sb.skillDir('target'),'own-new');
  fs.writeFileSync(registry,registryText(sb.root,loadWorkspace(sb.root)));
  expect(commitWrite(sb.root,[rel(own),'registry/skills.yaml'],'test').status).toBe('failed');
  expect(head()).toBe(before);
  // Without the blessed row the same new Skill commits, through the same incremental path.
  sb.git(['checkout','--','registry/skills.yaml']);
  expect(commitWrite(sb.root,[rel(own)],'test').status).toBe('committed');
  expect(sb.git(['diff','--name-only','HEAD~1','HEAD']).stdout).not.toContain('other');
},180000);

it('RISK-K1-02 the incremental check refuses a new Skill whose name or dependency breaks an unchanged Skill',()=>{
  sb.addInstalled('base');
  const before=head();
  const twin=copySkill(sb.skillDir('base'),'twin');
  fs.writeFileSync(path.join(twin,'skill.yaml'),fs.readFileSync(path.join(twin,'skill.yaml'),'utf8')
    .replace(/^name:\s*twin$/m,'name: base'));
  fs.writeFileSync(path.join(twin,'SKILL.md'),fs.readFileSync(path.join(twin,'SKILL.md'),'utf8').replace(/^name: twin$/m,'name: base'));
  expect(commitWrite(sb.root,[rel(twin)],'test').warning).toMatch(/duplicate base/);
  expect(head()).toBe(before);
},180000);

// Plan 0.1.1 round 4: every commit is checked only for what it changes, so the first commit after the user's own
// commit of many Skills checks out the changed Skill and the registry files, not the workspace.
it('RISK-K3-COST an automatic commit after the user\'s own commit does not check out the whole workspace',()=>{
  sb.addInstalled('seed');
  const seed=sb.skillDir('seed');
  for(let i=0;i<400;i++)copySkill(seed,`bulk-${i}`);
  sb.git(['add','-A']);
  sb.git(['-c','user.name=t','-c','user.email=t@example.invalid','commit','-qm','baseline']);
  const checkedOut=[],spawn=cp.spawnSync;
  cp.spawnSync=(cmd,args,opts)=>{
    if(cmd==='git'&&Array.isArray(args)&&args.includes('checkout-index')){
      checkedOut.push(String(opts?.input||'').split('\0').filter(Boolean).length);
    }
    return spawn(cmd,args,opts);
  };
  syncBuiltinESMExports();
  try{
    expect(commitWrite(sb.root,[rel(copySkill(seed,'probe'))],'add probe').status).toBe('committed');
  }finally{cp.spawnSync=spawn;syncBuiltinESMExports();}
  // 401 Skills with several files each are in the tree; the commit changes one Skill.
  expect(Math.max(...checkedOut)).toBeLessThan(20);
},300000);
