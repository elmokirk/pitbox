// Project installs: install reviewed workspace Skills into one project, check them, replace and remove them.
import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {addDirectory,callCli} from '../contracts/fixture.mjs';
import {writeSkill} from '../fixtures/isolated-cli.mjs';
import {workspace} from '../contracts/fixture.mjs';

function project(f,name='app'){
  const dir=path.join(f.base,name);
  fs.mkdirSync(path.join(dir,'.git'),{recursive:true});
  fs.mkdirSync(path.join(dir,'src'),{recursive:true});
  return dir;
}
function active(f,name){addDirectory(f,name);f.apply(['activate',name]);}
const apply=(f,args,status=0)=>{const preview=callCli(f,args);return callCli(f,[...args,'--yes','--expect',preview.data.plan_ref],status);};
const files=dir=>fs.readdirSync(dir,{recursive:true}).map(String).map(rel=>rel.replaceAll('\\','/')).sort();

it('AC1 copies an Active Skill into both project folders without skill.yaml, leaves global folders alone and then reports current',()=>{
  const f=workspace(),dir=project(f);
  active(f,'demo');
  const args=['project','install','demo','--target','claude-code,agents','--project-dir',dir];
  const preview=callCli(f,args);
  expect(preview.plan.map(step=>[step.type,step.target])).toEqual([['install','demo -> .agents/skills'],['install','demo -> .claude/skills']]);
  expect(preview.data).toMatchObject({project:'app',targets_detected:false});
  expect(JSON.stringify(preview)).not.toContain(f.base.replaceAll('\\','\\\\'));
  const applied=callCli(f,[...args,'--yes','--expect',preview.data.plan_ref]);
  expect(applied.data.items.map(item=>item.status)).toEqual(['succeeded','succeeded']);
  for(const folder of ['.claude/skills','.agents/skills'])expect(files(path.join(dir,folder,'demo'))).toEqual(['SKILL.md']);
  expect(fs.existsSync(path.join(f.home,'.claude/skills/demo'))).toBe(false);
  expect(fs.existsSync(path.join(f.home,'.agents/skills/demo'))).toBe(false);
  for(const folder of ['.claude/skills','.agents/skills'])expect(fs.readFileSync(path.join(dir,folder,'demo','SKILL.md'),'utf8')).not.toContain(f.root);
  expect(callCli(f,args).plan.map(step=>step.type)).toEqual(['current','current']);
  expect(fs.readdirSync(path.join(dir,'.claude/skills'))).toEqual(['demo']);
});

it('AC2 installs every Active Skill of one Source in one apply',()=>{
  const f=workspace(),dir=project(f);
  for(const name of ['lib-one','lib-two']){
    active(f,name);
    const file=fs.readdirSync(path.join(f.root,'skills/active'),{recursive:true}).map(String).find(rel=>rel.replaceAll('\\','/').endsWith(`${name}/skill.yaml`));
    const manifest=path.join(f.root,'skills/active',file);
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace(/source_id:.*$/m,'source_id: github:acme/tools'));
  }
  active(f,'other');
  const result=apply(f,['project','install','--source','acme/tools','--target','claude-code','--project-dir',dir]);
  expect(result.data.skills).toEqual(['lib-one','lib-two']);
  expect(fs.readdirSync(path.join(dir,'.claude/skills')).sort()).toEqual(['lib-one','lib-two']);
  const missing=callCli(f,['project','install','--source','nobody/none','--target','claude-code','--project-dir',dir],1);
  expect(missing.errors[0]).toMatchObject({code:'not-found',hint:expect.stringContaining('pitbox add nobody/none')});
});

it('AC7 skips a differing copy without --replace, replaces it with a diff and a backup, and reports current afterwards',()=>{
  const f=workspace(),dir=project(f);
  active(f,'demo');
  apply(f,['project','install','demo','--target','claude-code','--project-dir',dir]);
  const copy=path.join(dir,'.claude/skills/demo');
  fs.writeFileSync(path.join(copy,'notes.md'),'local edit\n');
  const skipped=callCli(f,['project','install','demo','--target','claude-code','--project-dir',dir],1);
  expect(skipped.plan[0].type).toBe('skip-differs');
  expect(skipped).toMatchObject({ok:false,errors:[expect.objectContaining({code:'skip-differs',skill:'demo'})]});
  expect(skipped.warnings).toEqual(expect.arrayContaining([expect.objectContaining({type:'skip-differs',hint:expect.stringContaining('--replace')})]));
  const args=['project','install','demo','--target','claude-code','--replace','--project-dir',dir];
  const preview=callCli(f,args);
  expect(preview.plan[0]).toMatchObject({type:'replace',diff:{removed:['notes.md'],added:[],changed:[]}});
  const applied=callCli(f,[...args,'--yes','--expect',preview.data.plan_ref]);
  expect(applied.actions[0].backup_dir).toMatch(/^registry\/_backups\/demo\/project-claude-code-/);
  expect(fs.readFileSync(path.join(f.root,applied.actions[0].backup_dir,'notes.md'),'utf8')).toBe('local edit\n');
  expect(fs.existsSync(path.join(copy,'notes.md'))).toBe(false);
  expect(fs.readdirSync(path.join(dir,'.claude/skills'))).toEqual(['demo']);
});

it('AC8 status reports current, differs, not-in-pitbox and invalid with the next command and no absolute paths',()=>{
  const f=workspace(),dir=project(f);
  active(f,'demo');active(f,'other');
  apply(f,['project','install','demo,other'.split(',')[0],'--target','agents','--project-dir',dir]);
  apply(f,['project','install','other','--target','agents','--project-dir',dir]);
  fs.appendFileSync(path.join(dir,'.agents/skills/other/SKILL.md'),'edited\n');
  writeSkill(path.join(dir,'.agents/skills/local-try'),'local-try');
  fs.mkdirSync(path.join(dir,'.agents/skills/broken'));
  const status=callCli(f,['project','status','--project-dir',dir]);
  expect(status.data.items.map(item=>[item.skill,item.state])).toEqual([['broken','invalid'],['demo','current'],['local-try','not-in-pitbox'],['other','differs']]);
  const next=status.data.items.find(item=>item.skill==='other').next;
  expect(next).toBe('pitbox project install other --target agents --replace --project-dir ./app');
  expect(callCli(f,next.split(' ').slice(1)).plan[0]).toMatchObject({type:'replace',skill:'other'});
  expect(status.data.items.find(item=>item.skill==='local-try').next).toMatch(/^pitbox add \S*app\/\.agents\/skills\/local-try$/);
  expect(status.data.counts).toEqual({invalid:1,current:1,'not-in-pitbox':1,differs:1});
  expect(JSON.stringify(status)).not.toContain(f.base.replaceAll('\\','\\\\'));
});

it('AC9 removes only provable copies: current goes, differs needs --force with a backup, unknown folders stay',()=>{
  const f=workspace(),dir=project(f);
  active(f,'demo');active(f,'edited');
  for(const name of ['demo','edited'])apply(f,['project','install',name,'--target','claude-code','--project-dir',dir]);
  fs.appendFileSync(path.join(dir,'.claude/skills/edited/SKILL.md'),'edited\n');
  writeSkill(path.join(dir,'.claude/skills/stranger'),'stranger');
  const removed=apply(f,['project','remove','demo','--project-dir',dir]);
  expect(removed.actions).toEqual([expect.objectContaining({type:'remove',target:'demo -> .claude/skills',result:'removed'})]);
  expect(fs.existsSync(path.join(dir,'.claude/skills/demo'))).toBe(false);
  expect(fs.existsSync(path.join(f.root,'skills/active/meta/demo'))).toBe(true);
  const refused=callCli(f,['project','remove','edited','stranger','--project-dir',dir],1);
  expect(refused.plan.map(step=>step.type)).toEqual(['skip-differs','skip-not-in-pitbox']);
  const forced=apply(f,['project','remove','edited','--force','--project-dir',dir]);
  expect(fs.readFileSync(path.join(f.root,forced.actions[0].backup_dir,'SKILL.md'),'utf8')).toContain('edited');
  expect(fs.existsSync(path.join(dir,'.claude/skills/stranger'))).toBe(true);
});
