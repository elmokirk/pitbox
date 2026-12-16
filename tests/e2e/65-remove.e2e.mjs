import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import YAML from 'yaml';
import {addDirectory,callCli,read,workspace} from '../contracts/fixture.mjs';
import {writeSkill} from '../fixtures/isolated-cli.mjs';

const manifest=(f,rel)=>path.join(f.root,rel,'skill.yaml');
// Simulates a GitHub intake: the Source key wins over origin_url, so both are set.
const fromSource=(f,rel,url)=>{const file=manifest(f,rel),id='github:'+new URL(url).pathname.slice(1).toLowerCase();fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/origin_url:.*$/m,'origin_url: '+url).replace(/source_id:.*$/m,'source_id: '+id));};
const packs=f=>Object.fromEntries(YAML.parse(read(f,'registry/packs.yaml')).packs.map(pack=>[pack.name,pack.members]));
const installed=(f,name)=>path.join(f.home,'.claude/skills',name);
function activeInstalled(f,name){
  addDirectory(f,name);
  f.apply(['activate',name]);
  f.apply(['sync',name,'--target','claude-code']);
  expect(fs.existsSync(path.join(installed(f,name),'SKILL.md'))).toBe(true);
}

it('AC9 removes a named Skill: managed copies, folder and Pack membership in one reviewed plan; stale plans are refused',()=>{
  const f=workspace();
  activeInstalled(f,'skill-a');
  addDirectory(f,'skill-b');
  f.apply(['pack','create','team','--members','skill-a,skill-b','--description','Team']);
  f.apply(['pack','create','solo','--members','skill-a','--description','Solo']);
  const preview=callCli(f,['remove','skill-a']);
  expect(preview.plan.map(step=>[step.type,step.target])).toEqual([
    ['uninstall','skill-a -> claude-code'],['delete-folder','skills/active/meta/skill-a'],['pack-update','solo'],['pack-update','team'],
    ['projection','registry/skills.yaml'],['projection','REPO_MAP.md']]);
  expect(preview.warnings).toEqual([expect.objectContaining({type:'pack-empty'})]);
  expect(preview.data).toMatchObject({selection:['skill-a'],folders:['skills/active/meta/skill-a']});
  expect(preview.data).not.toHaveProperty('history');
  expect(JSON.stringify(preview)).not.toContain(f.root.replaceAll('\\','\\\\'));
  f.apply(['pack','update','solo','--members','skill-a,skill-b','--description','Solo']);
  const stale=callCli(f,['remove','skill-a','--yes','--expect',preview.data.plan_ref],1);
  expect(stale.errors[0].code).toBe('plan-stale');
  expect(fs.existsSync(path.join(f.root,'skills/active/meta/skill-a'))).toBe(true);
  expect(fs.existsSync(installed(f,'skill-a'))).toBe(true);
  const fresh=callCli(f,['remove','skill-a']);
  const applied=callCli(f,['remove','skill-a','--yes','--expect',fresh.data.plan_ref]);
  expect(applied.actions).toEqual(expect.arrayContaining([{type:'uninstall',target:'skill-a -> claude-code',result:'removed'},{type:'delete-folder',target:'skills/active/meta/skill-a',result:'deleted'},{type:'pack-update',target:'team',result:'updated'}]));
  expect(fs.existsSync(installed(f,'skill-a'))).toBe(false);
  expect(fs.existsSync(path.join(f.root,'skills/active/meta/skill-a'))).toBe(false);
  expect(packs(f)).toEqual({solo:['skill-b'],team:['skill-b']});
  expect(read(f,'registry/skills.yaml')).not.toContain('skill-a');
});

it('AC9 removes a whole Source with its bundles in one receipt and refuses a bundle member alone',()=>{
  const f=workspace();
  const raw=path.join(f.root,'ingest/raw/bundle-root');
  writeSkill(raw,'bundle-root');writeSkill(path.join(raw,'skills/member-one'),'member-one');
  f.apply(['add',raw,'--category','meta','--require-plan']);
  addDirectory(f,'skill-c');addDirectory(f,'skill-d');
  for(const rel of ['skills/inbox/meta/bundle-root','skills/inbox/meta/bundle-root/skills/member-one','skills/inbox/meta/skill-c'])fromSource(f,rel,'https://github.com/Acme/tools');
  f.apply(['pack','create','mixed','--members','member-one,skill-d','--description','Mixed']);
  const member=callCli(f,['remove','member-one'],1);
  expect(member.errors[0]).toMatchObject({code:'bundle-member',hint:expect.stringContaining('pitbox remove bundle-root')});
  // The Source selector of activate and sync-all: a GitHub URL picks the same Skills as owner/repo.
  expect(callCli(f,['remove','--source','https://github.com/Acme/tools']).data.selection).toEqual(['bundle-root','skill-c']);
  const preview=callCli(f,['remove','--source','acme/tools']);
  expect(preview.data).toMatchObject({selection:['bundle-root','skill-c'],skills:['bundle-root','member-one','skill-c'],packs:[{name:'mixed',dropped:['member-one'],empty:false}]});
  const applied=callCli(f,['remove','--source','acme/tools','--yes','--expect',preview.data.plan_ref]);
  expect(applied.data.items).toMatchObject([{skill:'bundle-root',status:'succeeded'},{skill:'skill-c',status:'succeeded'}]);
  // Every deleted folder of a batch carries its restore step (plan 0.1.1).
  for(const item of applied.data.items)expect(item.restore[0].command).toMatch(/^pitbox restore "/);
  expect(JSON.parse(read(f,`private/local/sync-runs/${applied.data.run_id}.json`))).toMatchObject({kind:'remove',selection:['bundle-root','skill-c']});
  for(const name of ['bundle-root','skill-c'])expect(fs.existsSync(path.join(f.root,'skills/inbox/meta',name))).toBe(false);
  expect(fs.existsSync(path.join(f.root,'skills/inbox/meta/skill-d'))).toBe(true);
  expect(packs(f)).toEqual({mixed:['skill-d']});
});

it('S7 never removes an unmanaged agent copy or follows a link out of skills/',()=>{
  const f=workspace();
  activeInstalled(f,'skill-e');
  fs.appendFileSync(path.join(installed(f,'skill-e'),'SKILL.md'),'\nLocal edit in the agent folder.\n');
  expect(callCli(f,['remove','skill-e'],1).errors[0].code).toBe('unmanaged-copy');
  expect(fs.readFileSync(path.join(installed(f,'skill-e'),'SKILL.md'),'utf8')).toContain('Local edit');
  addDirectory(f,'skill-f');
  const outside=path.join(f.base,'outside');
  fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'keep.txt'),'keep');
  fs.symlinkSync(outside,path.join(f.root,'skills/inbox/meta/skill-f/linked'),'junction');
  expect(callCli(f,['remove','skill-f'],1).errors[0].code).toBe('unsafe-path');
  expect(fs.readFileSync(path.join(outside,'keep.txt'),'utf8')).toBe('keep');
  expect(fs.existsSync(path.join(f.root,'skills/inbox/meta/skill-f/SKILL.md'))).toBe(true);
});

// A removal that fails on one Skill keeps that Skill's folder; the next preview of the remaining name finishes the job.
it('recovers from a removal that fails midway with a fresh preview of the remaining name',()=>{
  const f=workspace();
  activeInstalled(f,'skill-g');activeInstalled(f,'skill-h');
  f.apply(['pack','create','pair','--members','skill-g,skill-h','--description','Pair']);
  const preview=callCli(f,['remove','skill-g','skill-h']);
  f.env.PITBOX_REMOVE_FAIL='skill-h';
  const failed=callCli(f,['remove','skill-g','skill-h','--yes','--expect',preview.data.plan_ref],1);
  delete f.env.PITBOX_REMOVE_FAIL;
  expect(failed.data.items).toEqual([expect.objectContaining({skill:'skill-g',status:'succeeded'}),expect.objectContaining({skill:'skill-h',status:'failed'})]);
  expect([fs.existsSync(path.join(f.root,'skills/active/meta/skill-h')),fs.existsSync(installed(f,'skill-h'))]).toEqual([true,false]);
  expect(packs(f)).toEqual({pair:['skill-h']});
  const retry=callCli(f,['remove','skill-h']);
  expect(retry.plan.map(step=>step.type)).toContain('delete-folder');
  callCli(f,['remove','skill-h','--yes','--expect',retry.data.plan_ref]);
  expect(fs.existsSync(path.join(f.root,'skills/active/meta/skill-h'))).toBe(false);
  expect(packs(f)).toEqual({pair:[]});
});
