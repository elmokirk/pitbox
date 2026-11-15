import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {isolatedCli,writeSkill} from '../fixtures/isolated-cli.mjs';
import YAML from 'yaml';

function commands(page,marker){
  const text=fs.readFileSync(new URL('../../docs/site/'+page,import.meta.url),'utf8').replaceAll('\r','');
  const block=text.match(new RegExp('<!-- e2e:'+marker+' -->\\s*```bash\\n([\\s\\S]*?)```'));
  expect(block,`Missing executable recipe: ${marker}`).not.toBeNull();
  return block[1].trim().split('\n');
}
function git(f,args){
  const result=spawnSync('git',args,{cwd:f.root,env:f.env,encoding:'utf8',timeout:15000});
  expect(result.status,result.stdout+result.stderr).toBe(0);
  return result.stdout.trim();
}

it('the retirement procedure validates, rebuilds and commits without moving source',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root,'--adopt','none']);
    git(f,['config','user.name','Fixture']);git(f,['config','user.email','fixture@example.org']);
    const dir=path.join(f.root,'skills/active/meta/pitbox'),manifest=path.join(dir,'skill.yaml');
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('lifecycle: active','lifecycle: deprecated'));
    for(const command of commands('guide/skill-lifecycle.md','retire')){
      if(command.startsWith('pitbox '))expect(f.run(command.slice(7).split(' ')).ok).toBe(true);
    }
    expect(f.run(['status']).data.skills.find(s=>s.name==='pitbox').lifecycle).toBe('deprecated');
    expect(f.run(['registry','check']).ok).toBe(true);
    expect(fs.existsSync(path.join(dir,'SKILL.md'))).toBe(true);
    git(f,['add','skills/active/meta/pitbox/skill.yaml','registry/skills.yaml','REPO_MAP.md']);
    git(f,['commit','-m','Retire pitbox']);
    expect(git(f,['log','-1','--format=%s'])).toBe('Retire pitbox');
  }finally{f.cleanup();}
});

it('the staged uninstall and single-Skill removal recipes clean copies, Pack membership and registry',()=>{
  const f=isolatedCli(),name='adopted-tool';
  try{
    writeSkill(path.join(f.home,'.agents/skills',name),name);
    f.apply(['init',f.root,'--adopt','none']);
    git(f,['config','user.name','Fixture']);git(f,['config','user.email','fixture@example.org']);
    const adopted=f.apply(['adopt',name]);
    const sourcePath=adopted.actions.find(a=>a.type==='adopt').result;
    f.apply(['pack','create','review-tools','--members',name+',pitbox']);
    // Remove membership before deleting canonical source, retaining the other member.
    f.apply(['pack','update','review-tools','--members','pitbox']);
    let planRef;
    for(const command of commands('how-to/uninstall.md','staged-uninstall')){
      const args=command.split(' # ')[0].slice(7).replaceAll('<name>',name).split(' ').map(arg=>arg==='PLAN_REF'?planRef:arg);
      const result=f.run(args);
      if(!args.includes('--yes'))planRef=result.data.plan_ref;
    }
    expect(fs.existsSync(path.join(f.home,'.agents/skills',name))).toBe(false);
    expect(f.run(['harness','audit']).data.skills.find(s=>s.name===name).present).toEqual([]);
    fs.rmSync(path.join(f.root,sourcePath),{recursive:true});
    for(const command of commands('how-to/remove-a-skill.md','remove-refresh'))expect(f.run(command.slice(7).split(' ')).ok).toBe(true);
    expect(f.run(['registry','check']).ok).toBe(true);
    expect(f.run(['status']).data.skills.some(s=>s.name===name)).toBe(false);
    expect(f.run(['pack','show','review-tools']).data.pack.members).toEqual(['pitbox']);
    git(f,['add','-A']);git(f,['commit','-m','Remove adopted-tool']);
    expect(git(f,['log','-1','--format=%s'])).toBe('Remove adopted-tool');
  }finally{f.cleanup();}
});

it('the adopted-source recipe records the reviewed URL and commit without changing installed bytes',()=>{
  const f=isolatedCli(),name='your-skill',ref='a'.repeat(40);
  try{
    const installed=path.join(f.home,'.agents/skills',name);
    writeSkill(installed,name);
    const before=fs.readFileSync(path.join(installed,'SKILL.md'),'utf8');
    f.apply(['init',f.root,'--adopt','none']);
    const adopted=f.apply(['adopt',name]);
    const manifest=path.join(f.root,adopted.actions.find(a=>a.type==='adopt').result,'skill.yaml');
    expect(YAML.parse(fs.readFileSync(manifest,'utf8')).provenance_meta.origin_url).toBeNull();
    const help=spawnSync(process.execPath,[path.join(import.meta.dirname,'../../scripts/skillctl.mjs'),'provenance','set','--help'],{env:f.env,cwd:f.root,encoding:'utf8'});
    expect(help.status,help.stderr).toBe(0);
    expect(help.stdout).toContain('--url');expect(help.stdout).toContain('--ref');
    let planRef;
    for(const command of commands('reference/adoption-selection.md','adopted-provenance')){
      const args=command.split(' # ')[0].slice(7).split(' ').map(arg=>arg==='FULL_COMMIT_SHA'?ref:arg==='PLAN_REF'?planRef:arg);
      const result=f.run(args);
      if(!args.includes('--yes'))planRef=result.data.plan_ref;
    }
    expect(YAML.parse(fs.readFileSync(manifest,'utf8')).provenance_meta).toMatchObject({origin_url:'https://github.com/example/skills',origin_ref:ref});
    expect(fs.readFileSync(path.join(installed,'SKILL.md'),'utf8')).toBe(before);
    expect(f.run(['validate']).ok).toBe(true);
  }finally{f.cleanup();}
});

it('private Pack definitions can be copied to a new workspace without transferring machine-local settings or receipts',()=>{
  const old=isolatedCli(),fresh=isolatedCli();
  try{
    for(const f of [old,fresh])f.apply(['init',f.root,'--adopt','none']);
    old.apply(['pack','create','review-tools','--members','pitbox']);
    const ignored=git(old,['check-ignore','registry/packs.yaml','registry/scan-state.json','registry/pitbox.settings.json','registry/_requests/pending.json']);
    for(const name of ['packs.yaml','scan-state.json','pitbox.settings.json','pending.json'])expect(ignored).toContain(name);
    const settings=path.join(fresh.root,'registry/pitbox.settings.json'),before=fs.readFileSync(settings,'utf8');
    const backup=path.join(old.base,'private-pack-backup.yaml');
    fs.copyFileSync(path.join(old.root,'registry/packs.yaml'),backup);
    expect(fresh.run(['pack','list']).data.packs).toEqual([]);
    fs.copyFileSync(backup,path.join(fresh.root,'registry/packs.yaml'));
    expect(fresh.run(['pack','list']).data.packs).toHaveLength(1);
    expect(fresh.run(['pack','show','review-tools']).data.pack.members).toEqual(['pitbox']);
    expect(fs.readFileSync(settings,'utf8')).toBe(before);
    expect(fs.existsSync(path.join(fresh.root,'registry/_requests/pending.json'))).toBe(false);
    expect(fresh.run(['validate']).ok).toBe(true);
  }finally{old.cleanup();fresh.cleanup();}
});
