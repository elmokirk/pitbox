import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {afterAll,expect,it} from 'vitest';
import {stressFixture} from './fixture.mjs';
import YAML from 'yaml';
import {spawnSync} from 'node:child_process';
import {cli,writeSkill} from '../fixtures/isolated-cli.mjs';
import {addInstallRecovery} from '../fixtures/add-install-recovery.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';
import {normalizeLabels} from '../../scripts/lib/labels.mjs';

const budgets=JSON.parse(fs.readFileSync(new URL('./budgets.json',import.meta.url),'utf8'));
const results=fileURLToPath(new URL('./results/',import.meta.url));
const suiteStart=performance.now();
afterAll(()=>expect(performance.now()-suiteStart,'Complete stress run must stay within ten minutes').toBeLessThanOrEqual(600000));
function scenario(name,options,action){
  it(name,()=>{
    let fixture,error=null,duration=0,metrics={};
    const wallStart=performance.now();
    const budget=budgets[name]?(budgets[name]*(process.env.CI?4:1)):null;
    try{
      fixture=stressFixture(options);
      const start=performance.now();
      try{metrics=action(fixture)||{};}finally{duration=Math.ceil(performance.now()-start);}
      if(budget&&duration>budget){
        const message=`${name}: ${duration}ms exceeds ${budget}ms`;
        if(process.env.PITBOX_STRESS_ENFORCE==='1')throw new Error(message);
        console.warn(message);
      }
    }catch(cause){error=cause;throw cause;}
    finally{
      fixture?.cleanup();
      fs.mkdirSync(results,{recursive:true});
      fs.appendFileSync(path.join(results,new Date().toISOString().slice(0,10)+'.jsonl'),JSON.stringify({scenario:name,duration_ms:duration,wall_duration_ms:Math.ceil(performance.now()-wallStart),budget_ms:budget,over_budget:budget!==null&&duration>budget,status:error?'fail':'pass',error:error?.message?.slice(0,2000)||null,...metrics})+'\n');
    }
  // The wall limit includes fixture creation/cleanup; the command budget above does not.
  },name==='scale-1500x6'||name==='audit-1500x6'?300000:120000);
}

scenario('add-install-recovery-5',{count:25,installed:true},f=>{
  const before=hashTree(path.join(f.root,'skills/active/meta'));
  const neighbors=f.targets.flatMap(target=>Array.from({length:25},(_,i)=>{
    const dir=path.join(target.destination,`generated-${String(i).padStart(4,'0')}`);
    return [dir,hashTree(dir)];
  }));
  // Five recovery cycles in total: retain both failure modes without doubling the workload.
  for(let i=0;i<5;i++)addInstallRecovery(f,'recovery-'+i,[i<2?'early':'late']);
  expect(hashTree(path.join(f.root,'skills/active/meta'))).toBe(before);
  for(const [dir,hash] of neighbors)expect(hashTree(dir)).toBe(hash);
  return {recovery_cycles:5,early_failures:2,partial_failures:3};
});
scenario('pack-unchanged-25',{count:1},f=>{
  f.apply(['pack','create','same-pack','--members','generated-0000']);
  const file=path.join(f.root,'registry/packs.yaml'),ops=path.join(f.root,'registry/operations.jsonl');
  const before=fs.readFileSync(file),mtime=fs.statSync(file).mtimeMs,receipts=fs.readFileSync(ops);
  for(let i=0;i<25;i++){
    const result=f.run(['pack','update','same-pack','--members',' generated-0000 ','--yes']);
    expect(result.data.changed).toBe(false);expect(result.actions).toEqual([]);
  }
  expect(fs.readFileSync(file)).toEqual(before);expect(fs.statSync(file).mtimeMs).toBe(mtime);
  expect(fs.readFileSync(ops)).toEqual(receipts);
});
scenario('diff-targets-12',{count:1,installed:true},f=>{
  for(const target of f.targets)fs.writeFileSync(path.join(target.destination,'generated-0000','target.txt'),`Distinct copy for ${target.id}\n`);
  const before=[hashTree(f.root),hashTree(f.home)];
  for(let round=0;round<2;round++)for(const target of f.targets){
    const comparison=f.run(['diff','generated-0000','--target',target.id]).data;
    expect(comparison.compared).toEqual({target:target.id,path:path.join(target.destination,'generated-0000')});
    expect(comparison.files.find(file=>file.path==='target.txt').hunks.join('\n')).toContain(`Distinct copy for ${target.id}`);
  }
  expect([hashTree(f.root),hashTree(f.home)]).toEqual(before);
  return {comparisons:12};
});
scenario('renamed-source-update',{count:1},f=>{
  const repo=path.join(f.base,'upstream');writeSkill(path.join(repo,'skills/original-tool'),'original-tool');
  const git=(...args)=>{const result=spawnSync('git',args,{cwd:repo,env:f.env,encoding:'utf8'});expect(result.status,result.stderr).toBe(0);};
  const commit=()=>{git('add','-A');git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','-m','fixture');};
  git('init');commit();
  Object.assign(f.env,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(repo).href}.insteadOf`,GIT_CONFIG_VALUE_0:'https://github.com/example/skills'});
  f.apply(['add','example/skills','--skill','original-tool','--rename','local-tool']);
  const args=['update','--all','--no-sync','--force'];
  expect(f.run([...args,'--check']).plan[0].changed).toBe(false);
  fs.appendFileSync(path.join(repo,'skills/original-tool/SKILL.md'),'\nReviewed upstream edit.\n');commit();
  const checked=f.run([...args,'--check']);expect(checked.data.checked).toBe(1);
  expect(f.run([...args,'--yes','--expect',checked.data.plan_ref]).data.updated).toBe(1);
  expect(f.run([...args,'--check']).plan[0].changed).toBe(false);
});
scenario('source-copies-25',{count:1},f=>{
  const source=path.join(f.base,'source-copies');
  for(let i=0;i<25;i++){
    const dir=path.join(source,'copy-'+i);writeSkill(dir,'copied-tool');
    for(let j=0;j<41;j++)fs.writeFileSync(path.join(dir,'file-'+j+'.txt'),'safe');
  }
  const args=['add',source,'--skill','copied-tool','--rename','selected-tool'];
  const preview=f.run(args);
  expect(preview.plan.filter(item=>item.type==='stage').map(item=>item.target)).toEqual(['selected-tool']);
  const result=f.run([...args,'--yes','--expect',preview.data.plan_ref]);
  expect(result.data.staged).toBe(1);
  expect(fs.readFileSync(path.join(f.root,'skills/in-progress/knowledge/selected-tool/SKILL.md'),'utf8')).toContain('name: selected-tool');
});
scenario('audit-500x6',{count:500,installed:true},f=>{
  const result=f.run(['harness','audit']);expect(result.ok).toBe(true);
  const generated=result.data.skills.filter(skill=>skill.name.startsWith('generated-'));
  expect(generated).toHaveLength(500);
  for(const skill of generated){expect(Object.keys(skill.targets)).toHaveLength(6);expect(Object.values(skill.targets).every(target=>target.kind==='copy'&&target.drift===null&&target.state==='in_sync')).toBe(true);}
});
scenario('audit-1500x6',{count:1500,installed:true},f=>{
  const result=f.run(['harness','audit']);
  const generated=result.data.skills.filter(skill=>skill.name.startsWith('generated-'));
  expect(generated).toHaveLength(1500);
  for(const skill of generated)expect(Object.values(skill.targets).every(target=>target.state==='in_sync'&&target.drift===null)).toBe(true);
});
scenario('sync-100x3',{count:100},f=>{
  f.apply(['sync-all','--target','agents,claude-code,pi']);
  for(const id of ['agents','claude-code','pi']){
    const target=f.targets.find(target=>target.id===id);
    expect(fs.readdirSync(target.destination).filter(name=>name.startsWith('generated-'))).toHaveLength(100);
  }
});
scenario('text-selected-50',{count:50},f=>{
  const names=Array.from({length:50},(_,i)=>'generated-'+String(i).padStart(4,'0')).join(',');
  const invoke=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.base,env:f.env,encoding:'utf8',timeout:120000});
  for(const args of [['sync-all','--skills',names,'--target','pi'],['deactivate-selected','--skills',names,'--harness','pi']]){
    const preview=invoke(args);
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    expect(preview.stdout).toMatch(/^PLAN /m);
    if(args[0]==='sync-all'){
      expect(preview.stdout).toContain('generated-0000 (install)');
      expect(preview.stdout).toContain('generated-0019 (install), and 30 more');
      expect(preview.stdout).not.toContain('generated-0020 (install)');
    }
    const next=preview.stdout.match(/^Next: pitbox (.+)$/m)?.[1];
    expect(next).toMatch(/--yes --expect [a-f0-9]{64}$/);
    expect(preview.stdout.match(/^Next: /gm)).toHaveLength(1);
    expect(preview.stdout.trim().split('\n').at(-1)).toBe('Next: pitbox '+next);
    const result=invoke(next.split(' '));
    expect(result.status,result.stdout+result.stderr).toBe(0);
    expect(result.stdout).not.toMatch(/^Next: /m);
  }
  const destination=f.targets.find(target=>target.id==='pi').destination;
  expect(fs.readdirSync(destination).filter(name=>name.startsWith('generated-'))).toEqual([]);
  const absent=invoke(['deactivate-selected','--skills',names,'--harness','pi']);
  expect(absent.status,absent.stdout+absent.stderr).toBe(0);
  expect(absent.stdout).toContain('already-absent generated-0000 -> pi');
  expect(absent.stdout).toContain('already-absent generated-0049 -> pi');
  expect(absent.stdout).not.toMatch(/^Next: /m);
});
scenario('adopt-50',{foreign:50},f=>{
  f.apply(['adopt','--all']);
  expect(f.run(['status']).data.skills.filter(skill=>skill.name.startsWith('foreign-'))).toHaveLength(50);
});
scenario('mcp-registry',{count:100},f=>{
  const replies=f.mcp([{method:'initialize'},{method:'tools/list'},{method:'tools/call',params:{name:'registry_status'}}]);
  expect(replies[1].result.tools.some(tool=>tool.name==='registry_status')).toBe(true);
  expect(replies[1].result.tools.some(tool=>tool.name==='request_status')).toBe(true);
  expect(JSON.parse(replies[2].result.content[0].text)).toMatchObject({total:100,source:'live',stale:false});
  expect(fs.existsSync(path.join(f.root,'registry/install-status.json'))).toBe(false);
});
scenario('refresh-100-backups',{count:100},f=>{
  const target=f.targets.find(target=>target.id==='pi');
  for(let i=0;i<100;i++){
    const name=`generated-${String(i).padStart(4,'0')}`,source=path.join(f.root,'skills/active/meta',name),dest=path.join(target.destination,name);
    fs.cpSync(source,dest,{recursive:true});
    const md=path.join(dest,'SKILL.md');fs.writeFileSync(md,fs.readFileSync(md,'utf8').replace('version: 1.0.0','version: 0.0.0'));
    const backups=path.join(f.root,'registry/_backups',name);fs.mkdirSync(backups,{recursive:true});
    for(let j=1;j<=4;j++)fs.mkdirSync(path.join(backups,`pi-2020010100000${j}-abcdef`));
  }
  const receipt=f.apply(['sync-all','--target','pi']);
  const backups=receipt.actions.flatMap(action=>action.backups);
  expect(backups).toHaveLength(100);
  for(const backup of backups){
    expect(backup.pruned_backups).toHaveLength(2);
    expect(fs.readdirSync(path.join(f.root,'registry/_backups',backup.skill))).toHaveLength(3);
    expect(fs.readFileSync(path.join(f.root,backup.backup_dir,'SKILL.md'),'utf8')).toContain('version: 0.0.0');
  }
  const size=dir=>fs.readdirSync(dir,{withFileTypes:true}).reduce((sum,entry)=>sum+(entry.isDirectory()?size(path.join(dir,entry.name)):fs.statSync(path.join(dir,entry.name)).size),0);
  return {backup_bytes:size(path.join(f.root,'registry/_backups'))};
});
scenario('scale-1500x6',{count:1500,installed:true},f=>{
  // Report-only scale run: the outer scenario allows 300 s, so each command may use most of it.
  const start=performance.now();
  expect(f.run(['harness','audit'],{timeout:240000}).ok).toBe(true);
  const audit_duration_ms=Math.ceil(performance.now()-start);
  f.run(['registry','report'],{timeout:240000});
  const report=JSON.parse(fs.readFileSync(path.join(f.root,'registry','install-status.json'),'utf8'));
  expect(report.skills).toHaveLength(1500);
  return {audit_duration_ms};
});
scenario('tags-2000',{count:100},f=>{
  // Twenty tags per Skill exercises the per-Skill limit and a 2,000-tag workspace.
  for(let i=0;i<100;i++){
    const file=path.join(f.root,'skills/active/meta',`generated-${String(i).padStart(4,'0')}`,'skill.yaml');
    const manifest=YAML.parse(fs.readFileSync(file,'utf8'));
    manifest.provenance_meta={...manifest.provenance_meta,labels:Array.from({length:20},(_,j)=>`tag-${String(i*20+j).padStart(4,'0')}`)};
    fs.writeFileSync(file,YAML.stringify(manifest));
  }
  const vocabulary=f.run(['registry','report']).data.tag_vocabulary;
  expect(vocabulary).toHaveLength(2000);
  expect(vocabulary.every(tag=>tag.count===1)).toBe(true);
  // UI receives the complete vocabulary; its virtualized menu filters these labels.
  const suggestions=vocabulary.map(tag=>tag.label).filter(label=>label.includes('199'));
  expect(suggestions).toHaveLength(12);
  expect(normalizeLabels(['TAG-1999'],vocabulary)).toEqual(['tag-1999']);
});

scenario('compare-200',{count:200,installed:true},f=>{
  const file=path.join(f.root,'registry/harness-audit.json');
  fs.writeFileSync(file,'{"preserve":true}');
  const start=performance.now();
  expect(f.run(['harness','audit','--skill','generated-0199']).data.skills.map(row=>row.name)).toEqual(['generated-0199']);
  const audit_duration_ms=Math.ceil(performance.now()-start);
  expect(fs.readFileSync(file,'utf8')).toBe('{"preserve":true}');
  fs.writeFileSync(path.join(f.root,'skills/active/meta/generated-0000/skill.yaml'),'name: [broken\n');
  expect(f.run(['harness','audit','--skill','generated-0199']).data.skills[0].registry.path).toContain('generated-0199');
  fs.writeFileSync(path.join(f.root,'skills/active/meta/generated-0199/skill.yaml'),'name: [broken\n');
  const invalid=spawnSync(process.execPath,[cli,'harness','audit','--skill','generated-0199','--json'],{cwd:f.base,env:f.env,encoding:'utf8'});
  expect(invalid.status).toBe(1);
  expect(JSON.parse(invalid.stdout).errors[0].message).toMatch(/Invalid workspace Skill "generated-0199".*Repair/);
  expect(fs.readFileSync(file,'utf8')).toBe('{"preserve":true}');
  return {audit_duration_ms};
});
