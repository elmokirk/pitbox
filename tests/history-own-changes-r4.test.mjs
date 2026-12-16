// Plan 0.1.1, automatic history, round 4: the gate judges only what a commit changes (G1 to G4), so no sequence of
// Pitbox writes and literally followed Pitbox outputs ends with every later commit refused; plus printed command
// length, the interrupted-commit repair, the brief for environment files, a rebase, and the cost in Git processes.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {afterEach,expect,it} from 'vitest';
import {commandArgv,createSandbox,removeTree} from './helpers/sandbox.mjs';

const boxes=[];
afterEach(()=>{for(const b of boxes.splice(0))b.cleanup();});
const box=opts=>{const b=createSandbox(opts);boxes.push(b);return b;};

const head=sb=>sb.git(['rev-parse','HEAD']).stdout.trim();
const count=(sb,from)=>Number(sb.git(['rev-list','--count',`${from}..HEAD`]).stdout.trim());
const rel=(sb,file)=>path.relative(sb.root,file).split(path.sep).join('/');
const baseline=sb=>{sb.git(['add','-A']);sb.git(['commit','-qm','baseline','--allow-empty']);};
const inHead=(sb,file)=>sb.git(['cat-file','-e',`HEAD:${file}`]).status===0;
const warningOf=(out,type)=>(out.json?.warnings||[]).find(w=>w.type===type);
const applyRaw=(sb,args,opts)=>{
  const ref=sb.exec(args,opts).json?.data?.plan_ref;
  return sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])],opts);
};
const allCommands=out=>(out.json?.warnings||[]).flatMap(w=>w.commands||[]);
// Validates a clone of HEAD; returns the errors (an empty list when HEAD passes).
function headErrors(sb){
  const checkout=path.join(sb.base,`validate-head-${Math.random().toString(16).slice(2)}`);
  const cloned=sb.git(['clone','--quiet','--no-local',sb.root,checkout],sb.base);
  expect(cloned.status,cloned.stderr).toBe(0);
  try{
    const result=sb.exec(['validate'],{cwd:checkout,env:{PITBOX_ROOT:checkout}});
    return result.json?.ok?[]:(result.json?.errors||[{message:result.text}]);
  }finally{removeTree(checkout);}
}
const validHead=sb=>expect(headErrors(sb)).toEqual([]);
function runCommands(sb,commands){
  for(const command of commands){
    expect(command.length,command.slice(0,120)).toBeLessThanOrEqual(2000);
    const [bin,...args]=commandArgv(command);
    const r=spawnSync(bin,args,{env:sb.env,encoding:'utf8'});
    expect(r.status,`${command}: ${r.stderr}`).toBe(0);
  }
}
const preload=(sb,name,code)=>{
  const file=path.join(sb.base,name);
  fs.writeFileSync(file,code);
  return {NODE_OPTIONS:`${process.env.NODE_OPTIONS||''} --import=${pathToFileURL(file).href}`};
};
// One write on an unrelated Skill commits exactly once.
function nextWriteCommits(sb,name){
  sb.apply(['ingest-from',sb.source(name)]);
  const before=head(sb);
  const out=applyRaw(sb,['activate',name]);
  expect(out.status,out.stdout).toBe(0);
  expect(warningOf(out,'commit-failed'),JSON.stringify(out.json.warnings)).toBeUndefined();
  expect(count(sb,before),`activate ${name}`).toBe(1);
  return out;
}

it('G1 G2 G3 RISK-K1-01 a registry row of another Skill with uncommitted bytes never enters a commit, also on an invalid parent',
  ()=>{
    const sb=box({name:'r4-k101'});
    for(const name of ['bad','other','run'])sb.apply(['ingest-from',sb.source(name)]);
    baseline(sb);
    // HEAD becomes invalid in `bad` (the user's own commit of a behaviour change without a version bump).
    fs.appendFileSync(path.join(sb.skillDir('bad'),'SKILL.md'),'Committed by the user without a version bump.\n');
    sb.git(['commit','-qam','my change of bad']);
    expect(headErrors(sb).length).toBeGreaterThan(0);
    removeTree(path.join(sb.root,'.git','pitbox'));
    // Another Skill carries the user's uncommitted edit; the run must not record its registry row.
    fs.appendFileSync(path.join(sb.skillDir('other'),'SKILL.md'),'An uncommitted user edit.\n');
    const before=head(sb),otherRow=sb.git(['show','HEAD:registry/skills.yaml']).stdout;
    const out=applyRaw(sb,['activate','run']);
    expect(out.status,out.stdout).toBe(0);
    expect(count(sb,before)).toBe(1);
    const committed=sb.git(['show','--name-only','--format=','HEAD']).stdout;
    expect(committed).toContain('/run/');
    expect(committed).not.toContain('/other/');
    expect(sb.git(['show','HEAD:registry/skills.yaml']).stdout).toBe(otherRow);
  },300000);

it('G2 RISK-K1-02 a new duplicate name is refused on a never-validated parent that is already invalid elsewhere',async()=>{
  const sb=box({name:'r4-k102'});
  for(const name of ['base','bad'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  fs.appendFileSync(path.join(sb.skillDir('bad'),'SKILL.md'),'Committed by the user without a version bump.\n');
  sb.git(['commit','-qam','my change of bad']);
  removeTree(path.join(sb.root,'.git','pitbox'));
  const saved={GIT_CONFIG_GLOBAL:process.env.GIT_CONFIG_GLOBAL,GIT_CONFIG_NOSYSTEM:process.env.GIT_CONFIG_NOSYSTEM};
  Object.assign(process.env,{GIT_CONFIG_GLOBAL:sb.env.GIT_CONFIG_GLOBAL,GIT_CONFIG_NOSYSTEM:'1'});
  try{
    const {commitWrite}=await import('../scripts/lib/history.mjs');
    const twin=path.join(path.dirname(sb.skillDir('base')),'twin');
    fs.cpSync(sb.skillDir('base'),twin,{recursive:true});
    const before=head(sb);
    expect(commitWrite(sb.root,[rel(sb,twin)],'test',{force:true}).warning).toMatch(/duplicate base/);
    expect(head(sb)).toBe(before);
    // Without the duplicate, the same parent takes a new Skill: its old error in `bad` does not block.
    removeTree(twin);
    const fresh=path.join(path.dirname(sb.skillDir('base')),'fresh');
    fs.cpSync(sb.skillDir('base'),fresh,{recursive:true});
    for(const file of ['SKILL.md','skill.yaml']){
      const target=path.join(fresh,file);
      fs.writeFileSync(target,fs.readFileSync(target,'utf8').replace(/^(\s*name:\s*)base$/m,'$1fresh'));
    }
    expect(commitWrite(sb.root,[rel(sb,fresh)],'test',{force:true}).status).toBe('committed');
  }finally{
    for(const [key,value] of Object.entries(saved))if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
},300000);

it('G3 G4 from an invalid HEAD the next write on another Skill commits its own paths; a later run heals HEAD',()=>{
  const sb=box({name:'r4-invalid'});
  for(const name of ['pa','pb'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  // (i) The user's partial commit: a behaviour change of pa without the registry.
  fs.appendFileSync(path.join(sb.skillDir('pa'),'SKILL.md'),'Hand edit.\n');
  sb.git(['add','--',rel(sb,path.join(sb.skillDir('pa'),'SKILL.md'))]);
  sb.git(['commit','-qm','only my SKILL.md']);
  expect(headErrors(sb).length).toBeGreaterThan(0);
  nextWriteCommits(sb,'n1');
  validHead(sb);
  // (ii) A stale registry committed by the user.
  fs.writeFileSync(path.join(sb.root,'registry','skills.yaml'),sb.git(['show','HEAD~1:registry/skills.yaml']).stdout);
  sb.git(['commit','-qam','an old registry']);
  nextWriteCommits(sb,'n2');
  validHead(sb);
  // (iii) A file of the user that is on disk but not in history (untracked) in another Skill: named, then healed.
  fs.writeFileSync(path.join(sb.skillDir('pb'),'mine.md'),'MINE\n');
  const out=nextWriteCommits(sb,'n3');
  const note=warningOf(out,'history-left-out');
  expect(note.message).toContain(`${rel(sb,sb.skillDir('pb'))}/mine.md`);
  sb.git(['add','--',rel(sb,sb.skillDir('pb'))]);
  sb.git(['commit','-qm','my file','--',rel(sb,sb.skillDir('pb'))]);
  const healed=nextWriteCommits(sb,'n4');
  expect(warningOf(healed,'history-left-out')).toBeUndefined();
  validHead(sb);
},400000);

it('G4 F1V-01 an ignored file of another Skill is named for inspection and later writes commit',()=>{
  const sb=box({name:'r4-door2'});
  for(const name of ['o1','o2'])sb.apply(['ingest-from',sb.source(name)]);
  sb.apply(['ingest-from',sb.source('priv',{files:{'.gitignore':'*.tmp\n'}})]);
  baseline(sb);
  fs.writeFileSync(path.join(sb.skillDir('priv'),'notes','mine.md'),'MINE\n');
  fs.writeFileSync(path.join(sb.skillDir('priv'),'notes','c.tmp'),'IGNORED BY THE SKILL\n');
  const before=head(sb);
  const out=applyRaw(sb,['activate','o1']);
  expect(count(sb,before)).toBe(1);
  const note=warningOf(out,'history-left-out');
  const ctmp=`${rel(sb,sb.skillDir('priv'))}/notes/c.tmp`;
  expect(note.message).toContain(ctmp);
  expect(note.commands).toEqual([expect.stringMatching(/ status --ignored=matching /)]);
  runCommands(sb,note.commands);
  expect(inHead(sb,ctmp)).toBe(false);
  const priv=rel(sb,sb.skillDir('priv'));
  sb.git(['add','-f','--',ctmp]);
  sb.git(['add','--',priv]);
  sb.git(['commit','-qm','settle priv','--',priv]);
  expect(inHead(sb,ctmp)).toBe(true);
  const healed=nextWriteCommits(sb,'o3');
  expect(warningOf(healed,'history-left-out')).toBeUndefined();
  validHead(sb);
},300000);

it('F1V-01 a Skill shipping an ignored file, edited by the user, then moved: the printed step adds it with -f; HEAD validates',()=>{
  const sb=box({name:'r4-door1'});
  sb.apply(['ingest-from',sb.source('t',{files:{'.gitignore':'*.tmp\n','cache.tmp':'tmp bytes\n'}})]);
  baseline(sb);
  fs.appendFileSync(path.join(sb.skillDir('t'),'SKILL.md'),'A hand edit.\n');
  const before=head(sb);
  const out=applyRaw(sb,['activate','t']);
  expect(head(sb)).toBe(before);
  const warning=warningOf(out,'history-not-committed');
  const cache=`${rel(sb,sb.skillDir('t'))}/cache.tmp`;
  expect(warning.commands.some(command=>/ add -f /.test(command)&&command.includes(cache)),JSON.stringify(warning)).toBe(true);
  runCommands(sb,warning.commands);
  expect(inHead(sb,cache)).toBe(true);
  validHead(sb);
  nextWriteCommits(sb,'after');
  validHead(sb);
},300000);

it('F1V-04 committing only the staged files after the status step never stops history; the next output closes the gap',()=>{
  const sb=box({name:'r4-staged'});
  sb.apply(['ingest-from',sb.source('t')]);
  baseline(sb);
  const file=path.join(sb.skillDir('t'),'SKILL.md');
  fs.appendFileSync(file,'Staged edit.\n');
  sb.git(['add','--',rel(sb,file)]);
  const out=applyRaw(sb,['activate','t']);
  const warning=warningOf(out,'history-not-committed');
  expect(warning.hint).toMatch(/Review and keep the staged versions/);
  expect(warning.hint).not.toMatch(/return once they are committed/);
  // The user commits just what is staged (the file at the old Inbox place).
  sb.git(['commit','-qm','mine']);
  nextWriteCommits(sb,'other');
  // The next write names the older folder, and the user explicitly settles that previous move.
  const edit=applyRaw(sb,['edit','t','--description','Edited after the partial commit.']);
  const rest=warningOf(edit,'history-not-committed');
  expect(rest.commands.every(command=>/ status /.test(command)),JSON.stringify(rest)).toBe(true);
  runCommands(sb,rest.commands);
  sb.git(['add','-A','--','skills']);sb.git(['commit','-qm','settle t move','--','skills']);
  nextWriteCommits(sb,'third');
  validHead(sb);
},300000);

it('G3 the first commit after the user\'s own commit checks out only the Skills it changes',async()=>{
  const sb=box({name:'r4-cost'});
  sb.apply(['ingest-from',sb.source('seed')]);
  const seed=sb.skillDir('seed');
  for(let i=0;i<60;i++){
    const dir=path.join(path.dirname(seed),`bulk-${i}`);
    fs.cpSync(seed,dir,{recursive:true});
    for(const file of ['SKILL.md','skill.yaml']){
      const target=path.join(dir,file);
      fs.writeFileSync(target,fs.readFileSync(target,'utf8').replace(/^(\s*name:\s*)seed$/m,`$1bulk-${i}`));
    }
  }
  sb.apply(['ingest-from',sb.source('probe')]);
  sb.git(['add','-A']);
  sb.git(['commit','-qm','my own commit of 60 Skills']);
  const env=preload(sb,'checkouts.mjs',[
    "import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';import fs from 'node:fs';",
    'const spawn=cp.spawnSync;',
    "cp.spawnSync=(cmd,args,opts)=>{if(cmd==='git'&&Array.isArray(args)&&args.includes('checkout-index'))",
    "fs.appendFileSync(process.env.CHECKOUT_LOG,String(opts?.input||'').split('\\0').filter(Boolean).length+'\\n');",
    'return spawn(cmd,args,opts);};syncBuiltinESMExports();'
  ].join('\n'));
  const log=path.join(sb.base,'checkouts.log');
  const before=head(sb);
  applyRaw(sb,['activate','probe'],{env:{...env,CHECKOUT_LOG:log}});
  expect(count(sb,before)).toBe(1);
  const files=fs.readFileSync(log,'utf8').trim().split('\n').map(Number);
  // The whole tree holds 62 Skills with 3 files each; the commit changes one Skill (and the registry).
  expect(Math.max(...files)).toBeLessThan(20);
},300000);

it('F1V-02 no printed command is longer than 2,000 characters, also for a commit of 300 files',()=>{
  const sb=box({name:'r4-len'});
  const files=Object.fromEntries(Array.from({length:150},(_,i)=>[`notes/note-${String(i).padStart(3,'0')}.md`,`N${i}\n`]));
  sb.apply(['ingest-from',sb.source('big',{files})]);
  baseline(sb);
  const env=preload(sb,'lockreset.mjs',[
    "import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';import fs from 'node:fs';",
    "import path from 'node:path';const spawn=cp.spawnSync;",
    "cp.spawnSync=(cmd,args,opts)=>{if(cmd==='git'&&Array.isArray(args)&&args.includes('update-ref')){const r=spawn(cmd,args,opts);",
    "fs.writeFileSync(path.join(opts.cwd,'.git','index.lock'),'');return r;}return spawn(cmd,args,opts);};",
    'syncBuiltinESMExports();'
  ].join('\n'));
  const out=applyRaw(sb,['activate','big'],{env});
  removeTree(path.join(sb.root,'.git','index.lock'));
  const stale=warningOf(out,'commit-index-stale');
  expect(stale.paths.length).toBeGreaterThan(300);
  for(const command of allCommands(out))expect(command.length).toBeLessThanOrEqual(2000);
  expect(stale.commands).toEqual([expect.stringMatching(/ status /)]);
  runCommands(sb,stale.commands);
  expect(sb.git(['status','--porcelain']).stdout.trim()).not.toBe('');
  nextWriteCommits(sb,'repair');
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  // A run without a commit over many folders: every printed command stays within the limit too.
  for(let i=0;i<40;i++)sb.apply(['ingest-from',sb.source(`many-a-long-skill-name-for-the-length-test-${i}`)]);
  baseline(sb);
  for(let i=0;i<40;i++){
    fs.writeFileSync(path.join(sb.skillDir(`many-a-long-skill-name-for-the-length-test-${i}`),'mine.md'),'MINE\n');
  }
  const batch=applyRaw(sb,['activate',...Array.from({length:40},(_,i)=>`many-a-long-skill-name-for-the-length-test-${i}`)]);
  const held=warningOf(batch,'history-not-committed');
  expect(held).toBeTruthy();
  for(const command of allCommands(batch))expect(command.length).toBeLessThanOrEqual(2000);
},600000);

it('F1V-03 a staged revert of the last Pitbox commit is never taken for an interrupted commit',()=>{
  const sb=box({name:'r4-revert'});
  for(const name of ['ra','rb'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  applyRaw(sb,['activate','ra']);
  expect(sb.git(['revert','--no-commit','HEAD']).status).toBe(0);
  const staged=sb.git(['diff','--cached','--name-only','--no-renames']).stdout;
  expect(staged).not.toBe('');
  sb.git(['revert','--quit']);
  const out=applyRaw(sb,['activate','rb']);
  expect(warningOf(out,'history-index-repaired')).toBeUndefined();
  expect(sb.git(['diff','--cached','--name-only','--no-renames','HEAD~1']).stdout).toContain('/ra/');
},300000);

it('F1V-06 --brief for a .env warning names a next step that works',()=>{
  const sb=box({name:'r4-envbrief'});
  const src=sb.source('envb',{files:{'.env':'A=1\n'}});
  const ref=sb.exec(['add',src,'--install','claude-code']).json.data.plan_ref;
  const out=sb.exec(['add',src,'--install','claude-code','--yes','--expect',ref,'--brief'],{json:false});
  const brief=JSON.parse(out.stdout);
  expect(brief.warn).toMatch(/secrets/);
  expect(brief.next).toMatch(/^pitbox ops show \S+$/);
  expect(sb.exec(commandArgv(brief.next).slice(1)).status).toBe(0);
},240000);

it('F1V-07 a commit during a rebase says that it joins the rebased branch',()=>{
  const sb=box({name:'r4-rebase'});
  for(const name of ['ka','kb'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  sb.git(['commit','-q','--allow-empty','-m','second']);
  const editor=path.join(sb.base,'edit-todo.js');
  fs.writeFileSync(editor,["const fs=require('fs');const f=process.argv[2];",
    "fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace(/^pick/m,'edit'));"].join(''));
  const seq=`"${process.execPath.split(path.sep).join('/')}" "${editor.split(path.sep).join('/')}"`;
  const r=spawnSync('git',['-c',`sequence.editor=${seq}`,'rebase','-i','HEAD~1'],{cwd:sb.root,env:sb.env,encoding:'utf8'});
  expect(r.status,r.stderr).toBe(0);
  const out=applyRaw(sb,['activate','ka']);
  const note=warningOf(out,'history-detached-head');
  expect(note.hint).toMatch(/when you continue the rebase/);
  expect(note.hint).not.toMatch(/git switch -c/);
},240000);

it('F1V-09 an armed activate and add start at most 17 and 18 Git processes',()=>{
  const sb=box({name:'r4-gitcount'});
  const log=path.join(sb.base,'git.log');
  const env={...preload(sb,'gitcount.mjs',[
    "import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';import fs from 'node:fs';",
    'const spawn=cp.spawnSync;',
    "cp.spawnSync=(cmd,args,opts)=>{if(/(^|[\\\\/])git(\\.exe)?$/i.test(String(cmd)))",
    "fs.appendFileSync(process.env.GIT_LOG,(args||[]).join(' ')+'\\n');",
    'return spawn(cmd,args,opts);};syncBuiltinESMExports();'
  ].join('\n')),GIT_LOG:log};
  const counted=args=>{
    const ref=sb.exec(args).json?.data?.plan_ref;
    if(fs.existsSync(log))fs.writeFileSync(log,'');
    const out=sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])],{env});
    expect(out.status,out.stdout).toBe(0);
    return fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).length;
  };
  sb.apply(['ingest-from',sb.source('first')]);
  const activate=counted(['activate','first']);
  const add=counted(['add',sb.source('second')]);
  fs.writeFileSync(path.join(sb.base,'git-counts.json'),JSON.stringify({activate,add}));
  console.log(`GIT processes: activate ${activate}, add ${add}`);
  expect(activate).toBeLessThanOrEqual(17);
  expect(add).toBeLessThanOrEqual(18);
},240000);
