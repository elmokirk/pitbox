import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';
import {expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';

function fixture({bundle=false,pack=false}={}){
  const f=isolatedCli();
  try{
  f.apply(['init',f.root]);
  const repo=path.join(f.base,'upstream'),folder='plugin/skills/original-tool';
  writeSkill(path.join(repo,folder),'original-tool');
  if(bundle)writeSkill(path.join(repo,folder,'members/member-tool'),'member-tool');
  if(pack)fs.writeFileSync(path.join(repo,'skillpack.yaml'),YAML.stringify({schema_version:1,generator:'pitbox',name:'source-pack',members:[{name:'original-tool',copied:true}]}));
  const git=(...args)=>{
    const result=spawnSync('git',args,{cwd:repo,env:f.env,encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);
  };
  git('init','-b','main');
  const commit=()=>{git('add','-A');git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-m','fixture');};
  commit();
  Object.assign(f.env,{GIT_CONFIG_COUNT:'2',GIT_CONFIG_KEY_0:`url.${pathToFileURL(repo).href}.insteadOf`,GIT_CONFIG_VALUE_0:'https://github.com/example/renamed-skills.git',GIT_CONFIG_KEY_1:`url.${pathToFileURL(repo).href}.insteadOf`,GIT_CONFIG_VALUE_1:'https://github.com/example/renamed-skills'});
  const source='https://github.com/example/renamed-skills'+(pack?'':'/tree/main/'+folder);
  f.apply(['ingest-from',source,'--rename','local-tool']);
  f.apply(['activate','local-tool']);
  const local=path.join(f.root,'skills/active/knowledge/local-tool');
  const invoke=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8',timeout:60000});
  return {...f,repo,folder,source,local,commit,invoke};
  }catch(error){f.cleanup();throw error;}
}

it('records upstream identity and checks renamed imports in text and JSON before applying changes',()=>{
  const f=fixture();
  try{
    const manifest=YAML.parse(fs.readFileSync(path.join(f.local,'skill.yaml'),'utf8'));
    expect(manifest.provenance_meta).toMatchObject({upstream_name:'original-tool',upstream_path:f.folder});
    for(const check of [false,true]){
      const result=f.invoke(['update','--all',...(check?['--check']:[]),'--no-sync','--force']);
      expect(result.status,result.stdout+result.stderr).toBe(0);
      expect(result.stdout).toContain('0 updates ready, 1 unchanged');
      expect(result.stdout).toContain('Checked 1 of 1 Skills');
      expect(result.stdout).not.toContain('Next:');
    }
    const unchanged=f.run(['update','--all','--check','--no-sync','--force']);
    expect(unchanged.data.checked).toBe(1);
    expect(unchanged.plan).toContainEqual(expect.objectContaining({target:'local-tool',changed:false}));
    fs.appendFileSync(path.join(f.repo,f.folder,'SKILL.md'),'\nControlled upstream change.\n');f.commit();
    const checked=f.run(['update','--all','--check','--no-sync','--force']);
    expect(checked.plan).toContainEqual(expect.objectContaining({target:'local-tool',changed:true}));
    const applied=f.run(['update','--all','--yes','--expect',checked.data.plan_ref,'--no-sync','--force']);
    expect(applied.data.updated).toBe(1);
    const text=fs.readFileSync(path.join(f.local,'SKILL.md'),'utf8');
    expect(text).toContain('name: local-tool');expect(text).toContain('Controlled upstream change.');
    expect(f.run(['update','--all','--check','--no-sync','--force']).plan[0].changed).toBe(false);
    expect(f.run(['update','local-tool','--check','--no-sync','--force']).data.changed).toBe(false);
  }finally{f.cleanup();}
},60000);

it.each(['directory','github'])('discloses a deliberate replacement from a different external source: %s',origin=>{
  const f=fixture();
  try{
    const replacement=path.join(f.repo,'replacement');
    writeSkill(replacement,'local-tool');
    fs.appendFileSync(path.join(replacement,'SKILL.md'),'\nReviewed replacement instructions.\n');f.commit();
    const url='https://github.com/example/replacement-skills';
    Object.assign(f.env,{GIT_CONFIG_COUNT:'4',GIT_CONFIG_KEY_2:`url.${pathToFileURL(f.repo).href}.insteadOf`,GIT_CONFIG_VALUE_2:url+'.git',GIT_CONFIG_KEY_3:`url.${pathToFileURL(f.repo).href}.insteadOf`,GIT_CONFIG_VALUE_3:url});
    const source=origin==='github'?url+'/tree/main/replacement':replacement;
    const before=YAML.parse(fs.readFileSync(path.join(f.local,'skill.yaml'),'utf8')).provenance_meta;
    const args=['update','local-tool','--from',source,'--no-sync','--force'];
    const preview=f.run(args);
    const message=`Source tracking changes from ${before.origin_url} to ${origin==='github'?source:origin}.`;
    expect(preview.warnings).toContainEqual({type:'source-tracking-change',message});
    const text=f.invoke(args);expect(text.status,text.stdout+text.stderr).toBe(0);
    expect(text.stdout).toContain('WARN '+message);
    f.run([...args,'--yes','--expect',preview.data.plan_ref]);
    const after=YAML.parse(fs.readFileSync(path.join(f.local,'skill.yaml'),'utf8')).provenance_meta;
    expect(after.origin).toBe(origin);
    expect(after.origin_url).toBe(origin==='github'?source:null);
    expect(after.updated_by).toBe('upstream:'+origin);
    if(origin==='directory')expect(after.previous_origin).toBe('github');
  }finally{f.cleanup();}
},60000);

it('resolves a legacy recorded single-folder source and warns with an exact repair for an unmapped rename',()=>{
  const f=fixture();
  try{
    const file=path.join(f.local,'skill.yaml'),manifest=YAML.parse(fs.readFileSync(file,'utf8'));
    delete manifest.provenance_meta.upstream_name;delete manifest.provenance_meta.upstream_path;
    manifest.provenance_meta.origin_url=f.source;
    fs.writeFileSync(file,YAML.stringify(manifest));
    expect(f.run(['update','--all','--check','--no-sync','--force']).data.checked).toBe(1);
    manifest.provenance_meta.origin_url='https://github.com/example/renamed-skills';
    fs.writeFileSync(file,YAML.stringify(manifest));
    const unresolved=f.run(['update','--all','--check','--no-sync','--force']);
    expect(unresolved.data.checked).toBe(0);
    expect(unresolved.warnings).toContainEqual(expect.objectContaining({type:'source-mapping-required',message:expect.stringContaining('pitbox provenance set local-tool --url')}));
    expect(unresolved.warnings[0].message).toContain('tree/<branch>/<skill-folder>');
    f.apply(['provenance','set','local-tool','--url',f.source]);
    expect(f.run(['update','--all','--check','--no-sync','--force']).data.checked).toBe(1);
    fs.appendFileSync(path.join(f.repo,f.folder,'SKILL.md'),'\nReviewed legacy update.\n');f.commit();
    f.apply(['update','local-tool','--no-sync','--force']);
    expect(f.run(['update','--all','--check','--no-sync','--force']).data.checked).toBe(1);
  }finally{f.cleanup();}
},60000);

it('records each bundle member source independently of a renamed bundle root',()=>{
  const f=fixture({bundle:true});
  try{
    const member=YAML.parse(fs.readFileSync(path.join(f.local,'members/member-tool/skill.yaml'),'utf8'));
    expect(member.provenance_meta).toMatchObject({upstream_name:'member-tool',upstream_path:f.folder+'/members/member-tool'});
    const checked=f.run(['update','--all','--check','--no-sync','--force']);
    expect(checked.data.checked).toBe(2);
    expect(checked.plan.find(item=>item.target==='member-tool').changed).toBe(false);
    f.run(['update','--all','--yes','--expect',checked.data.plan_ref,'--no-sync','--force']);
    expect(YAML.parse(fs.readFileSync(path.join(f.local,'members/member-tool/skill.yaml'),'utf8')).provenance_meta).toMatchObject({upstream_name:'member-tool',upstream_path:f.folder+'/members/member-tool'});
  }finally{f.cleanup();}
},60000);

it('records the repository folder rather than the temporary extraction path for renamed copied Pack Skills',()=>{
  const f=fixture({pack:true});
  try{
    const manifest=YAML.parse(fs.readFileSync(path.join(f.local,'skill.yaml'),'utf8'));
    expect(manifest.provenance_meta).toMatchObject({upstream_name:'original-tool',upstream_path:f.folder});
    const checked=f.run(['update','--all','--check','--no-sync','--force']);
    expect(checked.data.checked).toBe(1);expect(checked.plan[0].changed).toBe(false);
  }finally{f.cleanup();}
},60000);

it.each(['../outside','/absolute','plugin/skills/missing'])('does not fall back from an invalid or missing upstream path: %s',upstreamPath=>{
  const f=fixture();
  try{
    const file=path.join(f.local,'skill.yaml'),manifest=YAML.parse(fs.readFileSync(file,'utf8'));
    manifest.provenance_meta.upstream_name='original-tool';manifest.provenance_meta.upstream_path=upstreamPath;
    fs.writeFileSync(file,YAML.stringify(manifest));
    const checked=f.run(['update','--all','--check','--no-sync','--force']);
    expect(checked.data.checked).toBe(0);expect(checked.warnings.length).toBeGreaterThan(0);
    expect(checked.plan.some(item=>item.target==='local-tool')).toBe(false);
  }finally{f.cleanup();}
},60000);

it('blocks a batch update check for a Skill with uncommitted workspace edits instead of offering a plan that fails',()=>{
  const f=fixture();
  try{
    const git=(...args)=>spawnSync('git',args,{cwd:f.root,env:f.env,encoding:'utf8'});
    git('init','-b','main');git('add','-A');git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-m','workspace');
    fs.appendFileSync(path.join(f.local,'SKILL.md'),'\nLocal edit.\n');
    fs.appendFileSync(path.join(f.repo,f.folder,'SKILL.md'),'\nControlled upstream change.\n');f.commit();
    const checked=f.invoke(['update','--all','--check','--no-sync','--json']);
    const result=JSON.parse(checked.stdout);
    expect(result.data.items).toContainEqual(expect.objectContaining({skill:'local-tool',status:'failed',error:expect.objectContaining({code:'uncommitted-changes'})}));
    const text=f.invoke(['update','--all','--check','--no-sync']);
    expect(text.stdout).toContain('0 updates ready');
    expect(text.stdout).toContain('local-tool: This Skill has uncommitted changes');
    expect(text.stdout).not.toContain('Next:');
    const forced=f.run(['update','--all','--check','--no-sync','--force']);
    // --force skips only the Git guard: a batch never replaces local changes when the upstream changed too (plan 0.1.1).
    expect(forced.plan).toContainEqual(expect.objectContaining({target:'local-tool',changed:false,direction:'replaces-local-changes'}));
  }finally{f.cleanup();}
},60000);
