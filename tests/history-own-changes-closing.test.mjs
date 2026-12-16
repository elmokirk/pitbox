// Plan 0.1.1, automatic history, closing findings: an inherited harness file error, the repair of a long interrupted
// commit, a registry row without its files, inherited relation errors, and what validate reads.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterEach,expect,it} from 'vitest';
import {createSandbox,removeTree} from './helpers/sandbox.mjs';

const boxes=[];
afterEach(()=>{for(const b of boxes.splice(0))b.cleanup();});
const box=opts=>{const b=createSandbox(opts);boxes.push(b);return b;};

const head=sb=>sb.git(['rev-parse','HEAD']).stdout.trim();
const count=(sb,from)=>Number(sb.git(['rev-list','--count',`${from}..HEAD`]).stdout.trim());
const rel=(sb,file)=>path.relative(sb.root,file).split(path.sep).join('/');
const baseline=sb=>{sb.git(['add','-A']);sb.git(['commit','-qm','baseline','--allow-empty']);};
const warningOf=(out,type)=>(out.json?.warnings||[]).find(w=>w.type===type);
const applyRaw=(sb,args,opts)=>{
  const ref=sb.exec(args,opts).json?.data?.plan_ref;
  return sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])],opts);
};
const preload=(sb,name,code)=>{
  const file=path.join(sb.base,name);
  fs.writeFileSync(file,code);
  return {NODE_OPTIONS:`${process.env.NODE_OPTIONS||''} --import=${pathToFileURL(file).href}`};
};
// A copy of a workspace Skill under a new name and folder, the way a user would make one by hand.
function handMade(sb,from,folder,name){
  const dir=path.join(sb.root,...folder.split('/'));
  fs.cpSync(from,dir,{recursive:true});
  for(const file of ['SKILL.md','skill.yaml']){
    const target=path.join(dir,file);
    fs.writeFileSync(target,fs.readFileSync(target,'utf8').replace(/^(\s*name:\s*)\S+$/m,`$1${name}`));
  }
  return dir;
}

it('F1W-01 an unreadable registry/harnesses.yaml that only the last commit holds never blocks a commit',async()=>{
  const sb=box({name:'f1w01'});
  for(const name of ['o1','o2'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  const harnesses=path.join(sb.root,'registry','harnesses.yaml');
  const had=fs.existsSync(harnesses)?fs.readFileSync(harnesses):null;
  fs.writeFileSync(harnesses,'harnesses: [\n');
  sb.git(['add','-f','--','registry/harnesses.yaml']);
  sb.git(['commit','-qm','my broken harnesses file']);
  // The user repairs it on disk only.
  if(had)fs.writeFileSync(harnesses,had);else fs.rmSync(harnesses);
  for(const name of ['o1','o2']){
    const before=head(sb);
    const out=applyRaw(sb,['activate',name]);
    expect(out.status,out.stdout).toBe(0);
    expect(warningOf(out,'commit-failed'),JSON.stringify(out.json.warnings)).toBeUndefined();
    expect(count(sb,before)).toBe(1);
  }
  // A commit that writes a broken harnesses file is still refused.
  const saved={GIT_CONFIG_GLOBAL:process.env.GIT_CONFIG_GLOBAL,GIT_CONFIG_NOSYSTEM:process.env.GIT_CONFIG_NOSYSTEM};
  Object.assign(process.env,{GIT_CONFIG_GLOBAL:sb.env.GIT_CONFIG_GLOBAL,GIT_CONFIG_NOSYSTEM:'1'});
  try{
    const {commitWrite}=await import('../scripts/lib/history.mjs');
    fs.writeFileSync(harnesses,'harnesses: {\n');
    const before=head(sb);
    expect(commitWrite(sb.root,['registry/harnesses.yaml'],'test',{force:true}).warning).toMatch(/harnesses unreadable/);
    expect(head(sb)).toBe(before);
  }finally{
    for(const [key,value] of Object.entries(saved))if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
},300000);

it('F1W-04 the repair of an interrupted commit keeps a version the user staged, for 300, 2,000 and 5,000 files',()=>{
  const sb=box({name:'f1w04'});
  baseline(sb);
  const env=preload(sb,'lockreset.mjs',[
    "import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';import fs from 'node:fs';",
    "import path from 'node:path';const spawn=cp.spawnSync;",
    "cp.spawnSync=(cmd,args,opts)=>{if(cmd==='git'&&Array.isArray(args)&&args.includes('update-ref')){const r=spawn(cmd,args,opts);",
    "fs.writeFileSync(path.join(opts.cwd,'.git','index.lock'),'');return r;}return spawn(cmd,args,opts);};",
    'syncBuiltinESMExports();'
  ].join('\n'));
  for(const size of [300,2000,5000]){
    // A folder Source of several Skills (a Skill holds at most 1,001 files), so one commit holds `size` note files.
    const per=size===300?150:200,src=path.join(sb.sources,`bulk${size}`),names=[];
    for(let k=0;k<size/per;k++){
      const name=`bk${size}-${k}`;
      names.push(name);
      const files=Object.fromEntries(Array.from({length:per},
        (_,i)=>[`notes/a-long-folder-name/note-${String(i).padStart(5,'0')}.md`,`N${i}\n`]));
      sb.source(name,{dir:path.join(src,'skills',name),files});
    }
    const out=applyRaw(sb,['ingest-from',src],{env});
    expect(out.status,out.stdout.slice(0,400)).toBe(0);
    removeTree(path.join(sb.root,'.git','index.lock'));
    expect(warningOf(out,'commit-index-stale')?.paths.length,`${size}`).toBeGreaterThan(size);
    const name=names[0];
    // The user stages version A of one file of that commit and keeps version B on disk.
    const file=path.join(sb.skillDir(name),'notes','a-long-folder-name','note-00005.md');
    fs.writeFileSync(file,`VERSION A ${size}\n`);
    sb.git(['add','--',rel(sb,file)]);
    const blob=sb.git(['rev-parse',`:${rel(sb,file)}`]).stdout.trim();
    fs.writeFileSync(file,`VERSION B ${size}\n`);
    const next=applyRaw(sb,['ingest-from',sb.source(`next${size}`)]);
    expect(next.status,next.stdout.slice(0,400)).toBe(0);
    expect(sb.git(['ls-files','-s','--',rel(sb,file)]).stdout,`${size}: staged version`).toContain(blob);
    const repaired=warningOf(next,'history-index-repaired');
    if(repaired)expect(repaired.paths,`${size}`).not.toContain(rel(sb,file));
    sb.git(['add','-A']);sb.git(['commit','-qm',`settle ${size}`]);
  }
},900000);

it('F1W-02 a registry row of a Skill whose files are not in the commit never enters it; the note names the Skill',()=>{
  const sb=box({name:'f1w02'});
  for(const name of ['o1','tmpl'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  const secret=handMade(sb,sb.skillDir('tmpl'),'skills/inbox/knowledge/secret','secret');
  fs.appendFileSync(path.join(sb.root,'.git','info','exclude'),'\nskills/inbox/knowledge/secret/\n');
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  const before=head(sb);
  const out=applyRaw(sb,['activate','o1']);
  expect(out.status,out.stdout).toBe(0);
  expect(count(sb,before)).toBe(1);
  expect(sb.git(['show','HEAD:registry/skills.yaml']).stdout).not.toMatch(/name: secret/);
  const note=warningOf(out,'history-left-out');
  expect(note?.message,JSON.stringify(out.json.warnings)).toContain(rel(sb,secret));
  // A Skill folder ignored as a whole is named and offered as an ignored status path.
  const handmade=handMade(sb,sb.skillDir('tmpl'),'skills/inbox/knowledge/handmade','handmade');
  fs.appendFileSync(path.join(sb.root,'.git','info','exclude'),'skills/inbox/knowledge/handmade/\n');
  removeTree(secret);
  const again=applyRaw(sb,['activate','tmpl']);
  const step=warningOf(again,'history-left-out');
  expect(step?.commands.some(command=>/ status --ignored=matching /.test(command)&&command.includes(rel(sb,handmade))),
    JSON.stringify(step)).toBe(true);
},300000);

it('F1W-03 moving a Skill that is part of a duplicate HEAD already has is not refused',()=>{
  const sb=box({name:'f1w03'});
  for(const name of ['x','o2'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  // The user commits a duplicate x (folder x2), then fixes it on disk only.
  const twin=handMade(sb,sb.skillDir('x'),'skills/inbox/misc/x2','x');
  sb.git(['add','-A']);sb.git(['commit','-qm','my duplicate']);
  for(const file of ['SKILL.md','skill.yaml']){
    const target=path.join(twin,file);
    fs.writeFileSync(target,fs.readFileSync(target,'utf8').replace(/^(\s*name:\s*)x$/m,'$1x2'));
  }
  const before=head(sb);
  const out=applyRaw(sb,['activate','x']);
  expect(out.status,out.stdout).toBe(0);
  expect(warningOf(out,'commit-failed'),JSON.stringify(out.json.warnings)).toBeUndefined();
  expect(count(sb,before)).toBe(1);
},300000);
