// Project installs: project root, refusals, target detection and plan safety for pitbox project install.
import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {addDirectory,callCli,workspace} from './contracts/fixture.mjs';
import {spawnSync} from 'node:child_process';
import {cli,writeSkill} from './fixtures/isolated-cli.mjs';

function active(f,name){addDirectory(f,name);f.apply(['activate',name]);}
function git(dir){fs.mkdirSync(path.join(dir,'.git'),{recursive:true});return dir;}

it('AC3 installs at the Git top level when run from a subfolder; a worktree with a .git file is its own project',()=>{
  const f=workspace();active(f,'demo');
  const repo=git(path.join(f.base,'repo')),sub=path.join(repo,'packages','web');
  fs.mkdirSync(sub,{recursive:true});
  const preview=callCli(f,['project','install','demo','--target','claude-code','--project-dir',sub]);
  expect(preview.data.project).toBe('repo');
  callCli(f,['project','install','demo','--target','claude-code','--project-dir',sub,'--yes','--expect',preview.data.plan_ref]);
  expect(fs.existsSync(path.join(repo,'.claude/skills/demo/SKILL.md'))).toBe(true);
  expect(fs.existsSync(path.join(sub,'.claude'))).toBe(false);
  const worktree=path.join(repo,'wt');fs.mkdirSync(worktree);fs.writeFileSync(path.join(worktree,'.git'),'gitdir: ../.git/worktrees/wt\n');
  expect(callCli(f,['project','install','demo','--target','claude-code','--project-dir',worktree]).data.project).toBe('wt');
});

it('AC4 refuses the home folder, the workspace, a missing folder and a linked .claude without writing anything',()=>{
  const f=workspace();active(f,'demo');
  const cases=[[f.home,'project-dir-invalid'],[f.root,'project-dir-invalid'],[path.join(f.root,'skills'),'project-dir-invalid'],[path.join(f.base,'missing'),'project-dir-invalid']];
  for(const [dir,code] of cases)expect(callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir],1).errors[0].code).toBe(code);
  const linked=git(path.join(f.base,'linked')),elsewhere=path.join(f.base,'elsewhere');
  fs.mkdirSync(elsewhere);fs.symlinkSync(elsewhere,path.join(linked,'.claude'),'junction');
  expect(callCli(f,['project','install','demo','--target','claude-code','--project-dir',linked],1).errors[0].code).toBe('unsafe-path');
  expect(fs.readdirSync(elsewhere)).toEqual([]);
  expect(fs.existsSync(path.join(f.home,'.claude/skills/demo'))).toBe(false);
});

it('AC5 detects targets from the project and maps agent names to the shared folder',()=>{
  const f=workspace();active(f,'demo');
  const plain=git(path.join(f.base,'plain'));
  expect(callCli(f,['project','install','demo','--project-dir',plain],1).errors[0].code).toBe('targets-required');
  fs.writeFileSync(path.join(plain,'CLAUDE.md'),'# notes\n');
  expect(callCli(f,['project','install','demo','--project-dir',plain]).data).toMatchObject({targets_detected:true,targets:[{target:'claude-code',folder:'.claude/skills'}]});
  const agents=git(path.join(f.base,'agents'));fs.writeFileSync(path.join(agents,'AGENTS.md'),'# notes\n');
  expect(callCli(f,['project','install','demo','--project-dir',agents]).data.targets).toEqual([{target:'agents',folder:'.agents/skills'}]);
  const mapped=callCli(f,['project','install','demo','--target','codex,grok-build','--project-dir',agents]);
  expect(mapped.data.targets).toEqual([{target:'agents',folder:'.agents/skills'}]);
  expect(mapped.warnings).toEqual(expect.arrayContaining([expect.objectContaining({type:'project-targets'})]));
  expect(callCli(f,['project','install','demo','--target','hermes','--project-dir',agents],1).errors[0].code).toBe('unsupported-target');
});

it('AC6 refuses Inbox Skills, unknown names, a missing plan reference and a plan that changed after the preview',()=>{
  const f=workspace();addDirectory(f,'inbox-only');active(f,'demo');
  const dir=git(path.join(f.base,'app'));
  expect(callCli(f,['project','install','inbox-only','--target','claude-code','--project-dir',dir],1).errors[0].message).toMatch(/only active Skills/);
  expect(callCli(f,['project','install','nope','--target','claude-code','--project-dir',dir],1).errors[0].code).toBe('not-found');
  const args=['project','install','demo','--target','claude-code','--project-dir',dir];
  expect(callCli(f,[...args,'--yes'],1).errors[0].code).toBe('plan-stale');
  const preview=callCli(f,args);
  fs.mkdirSync(path.join(dir,'.claude/skills/demo'),{recursive:true});
  fs.writeFileSync(path.join(dir,'.claude/skills/demo/SKILL.md'),'---\nname: demo\ndescription: planted\n---\n');
  expect(callCli(f,[...args,'--yes','--expect',preview.data.plan_ref],1).errors[0].code).toBe('plan-stale');
  expect(fs.readFileSync(path.join(dir,'.claude/skills/demo/SKILL.md'),'utf8')).toContain('planted');
});

it('AC2 a Bundle arrives with its nested Skills; a member alone is refused',()=>{
  const f=workspace(),dir=git(path.join(f.base,'app'));
  const raw=path.join(f.root,'ingest/raw/kit');
  writeSkill(raw,'kit');writeSkill(path.join(raw,'skills/kit-part'),'kit-part');
  f.apply(['add',raw,'--category','meta','--require-plan']);f.apply(['activate','kit']);
  expect(callCli(f,['project','install','kit-part','--target','claude-code','--project-dir',dir],1).errors[0].code).toBe('bundle-member');
  const preview=callCli(f,['project','install','kit','--target','claude-code','--project-dir',dir]);
  callCli(f,['project','install','kit','--target','claude-code','--project-dir',dir,'--yes','--expect',preview.data.plan_ref]);
  expect(fs.existsSync(path.join(dir,'.claude/skills/kit/skills/kit-part/SKILL.md'))).toBe(true);
  expect(fs.existsSync(path.join(dir,'.claude/skills/kit/skills/kit-part/skill.yaml'))).toBe(false);
});

it('refuses a project folder that is also a global install folder (CLAUDE_CONFIG_DIR inside the project)',()=>{
  const f=workspace();active(f,'demo');
  const dir=git(path.join(f.base,'app'));fs.mkdirSync(path.join(dir,'.claude/skills'),{recursive:true});
  const saved=f.env.CLAUDE_CONFIG_DIR;f.env.CLAUDE_CONFIG_DIR=path.join(dir,'.claude');
  try{expect(callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir],1).errors[0].code).toBe('project-dir-invalid');}
  finally{f.env.CLAUDE_CONFIG_DIR=saved;}
});

it('remove binds files Pitbox never writes: a copy with extra hidden files needs --force and keeps them in the backup',()=>{
  const f=workspace();active(f,'demo');
  const dir=git(path.join(f.base,'app'));
  const preview=callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir]);
  callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir,'--yes','--expect',preview.data.plan_ref]);
  fs.mkdirSync(path.join(dir,'.claude/skills/demo/node_modules'));fs.writeFileSync(path.join(dir,'.claude/skills/demo/node_modules/keep.js'),'x');
  const refused=callCli(f,['project','remove','demo','--project-dir',dir],1);
  expect(refused.plan[0]).toMatchObject({type:'skip-differs',reason:expect.stringContaining('node_modules/keep.js')});
  const forced=callCli(f,['project','remove','demo','--force','--project-dir',dir]);
  const applied=callCli(f,['project','remove','demo','--force','--project-dir',dir,'--yes','--expect',forced.data.plan_ref]);
  expect(fs.existsSync(path.join(f.root,applied.actions[0].backup_dir,'node_modules/keep.js'))).toBe(true);
});

it('an interrupted run: old staging is swept, an old swap folder stays and is named for review',()=>{
  const f=workspace();active(f,'demo');
  const dir=git(path.join(f.base,'app')),skills=path.join(dir,'.claude/skills');
  const hoursAgo=new Date(Date.now()-2*3600000);
  for(const name of ['.pitbox-install-old1','.pitbox-swaps-old1']){
    fs.mkdirSync(path.join(skills,name,'demo'),{recursive:true});
    fs.writeFileSync(path.join(skills,name,'demo','SKILL.md'),'replaced copy\n');
    fs.utimesSync(path.join(skills,name),hoursAgo,hoursAgo);
  }
  const preview=callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir]);
  const applied=callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir,'--yes','--expect',preview.data.plan_ref]);
  expect(fs.existsSync(path.join(skills,'.pitbox-install-old1'))).toBe(false);
  expect(fs.readFileSync(path.join(skills,'.pitbox-swaps-old1','demo','SKILL.md'),'utf8')).toBe('replaced copy\n');
  expect(applied.warnings).toContainEqual(expect.objectContaining({type:'project-leftover',hint:expect.stringContaining('Delete that folder after review')}));
});

it('warns when the Skill is also installed globally for the same agent',()=>{
  const f=workspace();active(f,'demo');f.apply(['sync','demo','--target','claude-code']);
  const dir=git(path.join(f.base,'app'));
  expect(callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir]).warnings).toEqual(expect.arrayContaining([expect.objectContaining({type:'project-shadows-global'})]));
});

it('a mixed result (one copied, one skipped) reports ok:false with the skipped row as an error',()=>{
  const f=workspace();active(f,'demo');active(f,'edited');
  const dir=git(path.join(f.base,'app'));
  for(const name of ['edited']){const p=callCli(f,['project','install',name,'--target','claude-code','--project-dir',dir]);callCli(f,['project','install',name,'--target','claude-code','--project-dir',dir,'--yes','--expect',p.data.plan_ref]);}
  fs.appendFileSync(path.join(dir,'.claude/skills/edited/SKILL.md'),'local\n');
  const args=['project','install','demo','edited','--target','claude-code','--project-dir',dir];
  const preview=callCli(f,args);
  const applied=callCli(f,[...args,'--yes','--expect',preview.data.plan_ref],1);
  expect(applied).toMatchObject({ok:false,errors:[expect.objectContaining({code:'skipped',skill:'edited'})]});
  expect(applied.data.items.map(item=>[item.skill,item.status])).toEqual([['demo','succeeded'],['edited','skipped']]);
});

it('status calls a copy with extra files differs, quotes nothing unsafe and gives a brief summary',()=>{
  const f=workspace();active(f,'demo');
  const dir=git(path.join(f.base,'app'));
  const p=callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir]);
  callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir,'--yes','--expect',p.data.plan_ref]);
  fs.writeFileSync(path.join(dir,'.claude/skills/demo/skill.yaml'),'name: demo\n');
  writeSkill(path.join(dir,'.claude/skills/odd name $x'),'odd-name');
  const status=callCli(f,['project','status','--project-dir',dir]);
  expect(status.data.items.find(item=>item.skill==='demo')).toMatchObject({state:'differs',extra_files:['skill.yaml']});
  const odd=status.data.items.find(item=>item.skill==='odd name $x');
  expect(odd).toMatchObject({state:'not-in-pitbox',next:expect.stringContaining('quote the path')});
  expect(odd.add_path).toMatch(/odd name \$x$/);
  const brief=JSON.parse(spawnSync(process.execPath,[cli,'project','status','--project-dir',dir,'--brief'],{cwd:f.base,env:f.env,encoding:'utf8'}).stdout);
  expect(brief.did).toMatch(/2 project Skills: .*1 differs.*1 not-in-pitbox/);
  expect(brief.next).toContain('pitbox project install demo');
});
