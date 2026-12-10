import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';

const singleHint='Open the existing workspace entry or choose another Skill. For a single Skill, preview again with --rename <new-name>.';
const bundleHint='Open the existing workspace entries or choose another Skill. --rename changes only a single Skill or Bundle root, not its members.';
const conflict=(unit_name,name,role='root')=>({unit_name,name,role,existing_name:name});

// Hash every canonical Skill, registry file and ledger byte, including companion files.
function state(root){
  const rows=[];
  const walk=dir=>{
    if(!fs.existsSync(dir))return;
    for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      const file=path.join(dir,entry.name);
      if(entry.isDirectory())walk(file);
      else rows.push([path.relative(root,file),createHash('sha256').update(fs.readFileSync(file)).digest('hex')]);
    }
  };
  for(const folder of ['skills','registry','ingest'])walk(path.join(root,folder));
  return rows;
}

function refused(f,args){
  const result=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000});
  expect(result.status,result.stdout+result.stderr).toBe(1);
  expect(result.stderr).toBe('');
  const body=JSON.parse(result.stdout);
  expect(body.ok).toBe(false);expect(body.actions).toEqual([]);
  expect(result.stdout).not.toContain(f.base);
  expect(result.stdout).not.toContain('Safe fixture instructions');
  expect(result.stdout).not.toContain('installed');
  return body;
}

it.each(['add','ingest-from'])('names a repeated repository import in the first %s JSON error and preserves all governed bytes',command=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'repository');writeSkill(source,'existing-tool');
    fs.writeFileSync(path.join(source,'notes.txt'),'original companion');
    const git=args=>{
      const result=spawnSync('git',args,{cwd:source,env:{...f.env,GIT_ALLOW_PROTOCOL:'file'},encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);return result.stdout.trim();
    };
    git(['init','-b','main']);git(['add','.']);
    git(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','synthetic source']);
    git(['config','--global',`url.${pathToFileURL(source).href}.insteadOf`,'https://github.com/fixture/conflicts']);
    f.env.GIT_ALLOW_PROTOCOL='file';
    const args=[command,'https://github.com/fixture/conflicts'];
    f.apply(args);
    const before=state(f.root);
    for(const apply of [[],['--yes']]){
      const body=refused(f,[...args,...apply]);
      expect(body.command).toBe(command);
      expect(body.errors).toEqual([{
        code:'all-collided',
        message:`Cannot stage 1 Skill: workspace name conflicts: "existing-tool". ${singleHint}`,
        hint:singleHint
      }]);
      expect(body.data.conflicts).toEqual({unit_count:1,name_count:1,items:[conflict('existing-tool','existing-tool')],omitted:0});
      expect(state(f.root)).toEqual(before);
    }
    const renamed=f.apply([...args,'--rename','local-tool']);
    expect(renamed.actions[0].target).toBe('local-tool');
    const manifest=fs.readFileSync(path.join(f.root,'skills/inbox/knowledge/local-tool/skill.yaml'),'utf8');
    expect(manifest).toContain('upstream_name: existing-tool');
    expect(manifest).toContain('origin_url: https://github.com/fixture/conflicts');
  }finally{f.cleanup();}
});

it('counts one refused bundle separately from its two member name conflicts',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const existing=path.join(f.base,'existing');
    for(const name of ['first-member','second-member'])writeSkill(path.join(existing,name),name);
    f.apply(['ingest-from',existing]);
    const bundle=path.join(f.base,'bundle');writeSkill(bundle,'new-library');
    for(const name of ['first-member','second-member'])writeSkill(path.join(bundle,name),name);
    const before=state(f.root),body=refused(f,['add',bundle]);
    expect(body.errors).toEqual([{
      code:'all-collided',
      message:`Cannot stage 1 Skill: workspace name conflicts: "first-member", "second-member". ${bundleHint}`,
      hint:bundleHint
    }]);
    expect(body.data.conflicts).toEqual({unit_count:1,name_count:2,items:[
      conflict('new-library','first-member','member'),conflict('new-library','second-member','member')
    ],omitted:0});
    expect(state(f.root)).toEqual(before);
  }finally{f.cleanup();}
});

it.each(['root','member'])('reports an invalid %s name separately without echoing untrusted names or content',role=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'source');writeSkill(source,'valid-root');
    const bad=role==='root'?source:path.join(source,'member');
    writeSkill(bad,'placeholder');
    fs.writeFileSync(path.join(bad,'SKILL.md'),`---\nname: ${JSON.stringify(f.base+'/<untrusted>'+ 'x'.repeat(2000))}\ndescription: Safe fixture instructions.\n---\nprivate fixture body\n`);
    const before=state(f.root),body=refused(f,['ingest-from',source]);
    expect(body.errors).toEqual([{
      code:'invalid-name',source:'Intake source',message:'A Skill name in this Source has an invalid format.',
      hint:'Use at most 128 lowercase letters and digits separated by single hyphens. Fix source names, or use --rename <new-name> for a single root.'
    }]);
    expect(body.data.items).toEqual([{source:'Intake source',status:'failed',error:body.errors[0]}]);
    expect(body.data).not.toHaveProperty('plan_ref');
    expect(body.data.conflicts).toEqual({unit_count:0,name_count:0,items:[],omitted:0});
    expect(JSON.stringify(body)).not.toMatch(/already exists|untrusted|private fixture body/);
    expect(state(f.root)).toEqual(before);
  }finally{f.cleanup();}
});

it('keeps partial staging, strict refusal and bounded conflict details',()=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    const source=path.join(f.base,'source');
    for(let i=0;i<24;i++)writeSkill(path.join(source,'tool-'+String(i).padStart(2,'0')),'tool-'+String(i).padStart(2,'0'));
    f.apply(['ingest-from',source]);
    writeSkill(path.join(source,'new-tool'),'new-tool');
    const before=state(f.root),strict=refused(f,['ingest-from',source,'--strict']);
    expect(strict.errors[0].code).toBe('strict-collision');
    expect(strict.errors[0].message).toContain('"tool-00"');
    expect(strict.errors[0].message.length).toBeLessThan(1000);
    expect(strict.data.conflicts).toMatchObject({unit_count:24,name_count:24,omitted:4});
    expect(strict.data.conflicts.items).toHaveLength(20);
    expect(strict.warnings).toHaveLength(20);
    expect(JSON.stringify(strict).length).toBeLessThan(10000);
    expect(state(f.root)).toEqual(before);
    const preview=f.run(['ingest-from',source]);
    expect(preview.plan.filter(p=>p.type==='stage').map(p=>p.target)).toEqual(['new-tool']);
    expect(preview.data.conflicts).toEqual(strict.data.conflicts);
    expect(state(f.root)).toEqual(before);
    const applied=f.run(['ingest-from',source,'--yes','--expect',preview.data.plan_ref]);
    expect(applied.data).toMatchObject({staged:1,collisions:24,conflicts:strict.data.conflicts});
    expect(applied.actions.map(action=>action.target)).toEqual(['new-tool']);
    expect(applied.data.items).toHaveLength(25);
    expect(applied.data.items).toContainEqual({skill:'new-tool',status:'succeeded'});
    expect(applied.data.items).toContainEqual(expect.objectContaining({skill:'tool-00',status:'skipped',
      error:expect.objectContaining({code:'candidate-collision',hint:expect.stringMatching(/\S/)})}));
    for(const [file,hash] of before.filter(([file])=>file.startsWith('skills'+path.sep)))
      expect(createHash('sha256').update(fs.readFileSync(path.join(f.root,file))).digest('hex')).toBe(hash);
  }finally{f.cleanup();}
});
