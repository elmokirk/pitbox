import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach,expect,it} from 'vitest';
import {cli,isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';

const fixtures=[];
afterEach(()=>{for(const f of fixtures.splice(0))f.cleanup();});
function fixture(){const f=isolatedCli();fixtures.push(f);f.apply(['init',f.root]);return f;}
function current(f){expect(f.run(['registry','check']).ok).toBe(true);}
function apply(f,args){
  const preview=f.run(args);
  expect(preview.plan.flatMap(item=>item.steps||[item])).toContainEqual(expect.objectContaining({type:'projection'}));
  const result=f.run([...args,'--yes',...(preview.data?.plan_ref?['--expect',preview.data.plan_ref]:[])]);
  expect(result.ok).toBe(true);current(f);return result;
}

it('keeps registry current after local ingest/add, activation, edit, tags, update/restore and deactivation',()=>{
  const f=fixture(),source=path.join(f.base,'source');writeSkill(source,'local-tool');
  apply(f,['add',source]);
  apply(f,['activate','local-tool']);
  apply(f,['metadata-sync','local-tool']);
  apply(f,['edit','local-tool','--description','Reviewed fixture description']);
  apply(f,['provenance','set','local-tool','--labels','review']);
  apply(f,['provenance','set','--labels-map',JSON.stringify({'local-tool':['review','tested']})]);
  fs.appendFileSync(path.join(source,'SKILL.md'),'\nNew upstream instructions.\n');
  apply(f,['update','local-tool','--from',source,'--no-sync','--force']);
  apply(f,['update','local-tool','--restore-snapshot','--force']);
  apply(f,['deactivate','local-tool']);
  apply(f,['activate','local-tool']);
  apply(f,['deactivate-selected','--skills','local-tool']);
},60000);

it.each(['path','named','all'])('keeps registry current after %s adoption',kind=>{
  const f=fixture(),source=path.join(f.home,'.claude/skills/foreign-tool');writeSkill(source,'foreign-tool');
  apply(f,['adopt',...(kind==='path'?['--path',source]:kind==='all'?['--all']:['foreign-tool'])]);
},30000);

it('measures the added projection write on a 50-Skill fixture while the command lock is held',()=>{
  const f=fixture(),sample=path.join(f.root,'skills/active/meta/pitbox');
  const manifest=fs.readFileSync(path.join(sample,'skill.yaml'),'utf8'),text=fs.readFileSync(path.join(sample,'SKILL.md'),'utf8');
  fs.rmSync(sample,{recursive:true});
  for(let i=0;i<50;i++){
    const name='fixture-'+i,dir=path.join(f.root,'skills/active/meta',name);writeSkill(dir,name);fs.writeFileSync(path.join(dir,'SKILL.md'),text.replaceAll(/\bpitbox\b/g,name));
    fs.writeFileSync(path.join(dir,'skill.yaml'),manifest.replaceAll('pitbox',name));
  }
  const registry=new URL('../scripts/commands/registry.mjs',import.meta.url).href;
  const core=new URL('../scripts/lib/cli/core.mjs',import.meta.url).href;
  const script=`import {performance} from 'node:perf_hooks';import {writeProjections} from ${JSON.stringify(registry)};import {actionLock} from ${JSON.stringify(core)};const lock=actionLock();try{writeProjections();const ms=[];for(let i=0;i<10;i++){const start=performance.now();writeProjections();ms.push(performance.now()-start);}console.log(JSON.stringify(ms));}finally{lock.release();}`;
  const result=spawnSync(process.execPath,['--input-type=module','-e',script],{env:f.env,encoding:'utf8',timeout:30000});
  expect(result.status,result.stderr).toBe(0);
  const ms=JSON.parse(result.stdout).sort((a,b)=>a-b);
  console.log(`50-Skill projection overhead (10 writes): median ${ms[5].toFixed(1)} ms; range ${ms[0].toFixed(1)} to ${ms.at(-1).toFixed(1)} ms`);
  current(f);
},30000);

it('writes projections without acquiring a helper lock and registry build honours the command lock',()=>{
  const f=fixture();
  const registry=new URL('../scripts/commands/registry.mjs',import.meta.url).href;
  const core=new URL('../scripts/lib/cli/core.mjs',import.meta.url).href;
  const cli=new URL('../scripts/skillctl.mjs',import.meta.url).href;
  const script=`import fs from 'node:fs';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {writeProjections} from ${JSON.stringify(registry)};import {actionLock} from ${JSON.stringify(core)};const lock=actionLock();const open=fs.openSync;try{fs.openSync=(file,...rest)=>{if(String(file).endsWith('.lock'))throw new Error('helper acquired a lock');return open(file,...rest);};writeProjections({withLibraries:true});fs.openSync=open;const child=spawnSync(process.execPath,[fileURLToPath(${JSON.stringify(cli)}),'registry','build','--yes','--json'],{env:process.env,encoding:'utf8'});console.log(JSON.stringify({status:child.status,body:JSON.parse(child.stdout)}));}finally{fs.openSync=open;lock.release();}`;
  const result=spawnSync(process.execPath,['--input-type=module','-e',script],{env:f.env,encoding:'utf8',timeout:30000});
  expect(result.status,result.stderr).toBe(0);
  const child=JSON.parse(result.stdout);
  expect(child.status).not.toBe(0);expect(child.body.ok).toBe(false);
  expect(child.body.errors[0].message).toContain('Another Pitbox action is running');
  current(f);expect(fs.existsSync(path.join(f.root,'LIBRARIES.md'))).toBe(true);
},30000);

it.each([
  ['edit',['edit','pitbox','--description','Reviewed changed description']],
  ['provenance',['provenance','set','pitbox','--labels','reviewed']],
  ['metadata',['metadata-sync','pitbox']],
  ['deactivate',['deactivate','pitbox']],
  ['selected removal',['deactivate-selected','--skills','pitbox']],
  ['activate',['activate','foreign-tool']],
  ['add',['add','SOURCE']],
  ['adopt path',['adopt','--path','SOURCE']],
  ['adopt name',['adopt','foreign-tool']],
  ['adopt all',['adopt','--all']],
  ['update',['update','pitbox','--from','SOURCE','--force','--no-sync']],
  ['restore',['update','pitbox','--restore-snapshot','--force']],
  ['proposal',['requests','approve','prop-projection']]
])('preserves the canonical %s write and reports partial projection failure in its envelope',(kind,args)=>{
  const f=fixture(),source=path.join(f.home,'.claude/skills/foreign-tool');
  writeSkill(source,'foreign-tool');
  if(kind==='activate')f.apply(['adopt','foreign-tool']);
  if(['update','restore'].includes(kind)){
    writeSkill(source,'pitbox');
    if(kind==='restore')f.apply(['update','pitbox','--from',source,'--force','--no-sync']);
  }
  if(kind==='proposal'){
    const dir=path.join(f.root,'registry/_requests');fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'prop-projection.json'),JSON.stringify({id:'prop-projection',skill:'foreign-tool',action:'propose',status:'pending',requested_at:new Date().toISOString(),files:[{path:'SKILL.md',content:fs.readFileSync(path.join(source,'SKILL.md'),'utf8')}]}));
  }
  fs.rmSync(path.join(f.root,'REPO_MAP.md'));fs.mkdirSync(path.join(f.root,'REPO_MAP.md'));
  const command=args.map(arg=>arg==='SOURCE'?source:arg),preview=f.run(command);
  const result=f.run([...command,'--yes',...(preview.data?.plan_ref?['--expect',preview.data.plan_ref]:[])]);
  expect(result.ok).toBe(true);
  expect(result.warnings).toContainEqual(expect.objectContaining({type:'projection-refresh',message:expect.stringContaining('pitbox registry build --yes')}));
  expect(result.actions).not.toContainEqual(expect.objectContaining({type:'projection',target:'REPO_MAP.md',result:'written'}));
  expect(fs.statSync(path.join(f.root,'REPO_MAP.md')).isDirectory()).toBe(true);
  if(kind==='provenance'){
    expect(result.actions).toContainEqual({type:'projection',target:'registry/skills.yaml',result:'written'});
    expect(fs.readFileSync(path.join(f.root,'skills/active/meta/pitbox/skill.yaml'),'utf8')).toContain('reviewed');
  }
  if(kind==='edit')expect(fs.readFileSync(path.join(f.root,'skills/active/meta/pitbox/SKILL.md'),'utf8')).toContain('Reviewed changed description');
},60000);

it('renders the projection recovery instruction in text after saving an edit',()=>{
  const f=fixture(),args=['edit','pitbox','--description','Reviewed text description'];
  const preview=f.run(args);
  fs.rmSync(path.join(f.root,'REPO_MAP.md'));fs.mkdirSync(path.join(f.root,'REPO_MAP.md'));
  const result=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref],{env:f.env,cwd:f.base,encoding:'utf8'});
  expect(result.status,result.stdout+result.stderr).toBe(0);
  expect(result.stdout+result.stderr).toContain('pitbox registry build --yes');
  expect(fs.readFileSync(path.join(f.root,'skills/active/meta/pitbox/SKILL.md'),'utf8')).toContain('Reviewed text description');
});
