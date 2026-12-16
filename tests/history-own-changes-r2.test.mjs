// Plan 0.1.1, automatic history, round 2 of the own-changes rule: generated files, scoped resume commands, the brief,
// ignored Skill files, case-only renames, a damaged marker or cache, the commit order, and a failed init.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {afterEach,expect,it} from 'vitest';
import {commitNotice} from '../scripts/lib/history.mjs';
import {commandArgv,createSandbox,findRestoreSteps,removeTree} from './helpers/sandbox.mjs';

const boxes=[];
afterEach(()=>{for(const b of boxes.splice(0))b.cleanup();});
const box=opts=>{const b=createSandbox(opts);boxes.push(b);return b;};

const head=sb=>sb.git(['rev-parse','HEAD']).stdout.trim();
const index=sb=>sb.git(['ls-files','-s']).stdout;
const count=(sb,from)=>Number(sb.git(['rev-list','--count',`${from}..HEAD`]).stdout.trim());
const rel=(sb,file)=>path.relative(sb.root,file).split(path.sep).join('/');
const baseline=sb=>{sb.git(['add','-A']);sb.git(['commit','-qm','baseline','--allow-empty']);};
const inHead=(sb,file)=>sb.git(['cat-file','-e',`HEAD:${file}`]).status===0;
const warningOf=(out,type)=>(out.json?.warnings||out.warnings||[]).find(w=>w.type===type);
const notCommitted=out=>warningOf(out,'history-not-committed');
const leftOut=out=>warningOf(out,'history-left-out');
const staged=sb=>sb.git(['diff','--cached','--name-only']).stdout.trim().split('\n').filter(Boolean);
const untracked=sb=>sb.git(['ls-files','--others','--exclude-standard']).stdout.trim().split('\n').filter(Boolean);
const applyRaw=(sb,args,opts)=>{
  const ref=sb.exec(args,opts).json?.data?.plan_ref;
  return sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])],opts);
};
// HEAD passes pitbox validate on a fresh clone.
function validHead(sb){
  const checkout=path.join(sb.base,`validate-head-${Math.random().toString(16).slice(2)}`);
  const cloned=sb.git(['clone','--quiet','--no-local',sb.root,checkout],sb.base);
  expect(cloned.status,cloned.stderr).toBe(0);
  try{
    const result=sb.exec(['validate'],{cwd:checkout,env:{PITBOX_ROOT:checkout}});
    expect(result.json?.ok,JSON.stringify(result.json?.errors)).toBe(true);
  }finally{removeTree(checkout);}
}
// Runs printed commands as argv, the way a terminal passes them.
function runCommands(sb,commands){
  expect(commands?.length,'printed commands').toBeGreaterThan(0);
  for(const command of commands){
    const [bin,...args]=commandArgv(command);
    expect(bin).toBe('git');
    const r=spawnSync(bin,args,{env:sb.env,encoding:'utf8'});
    expect(r.status,`${command}: ${r.stderr}`).toBe(0);
  }
}
const preload=(sb,name,code)=>{
  const file=path.join(sb.base,name);
  fs.writeFileSync(file,code);
  return {NODE_OPTIONS:`${process.env.NODE_OPTIONS||''} --import=${pathToFileURL(file).href}`};
};

it('F1T-01 proj-stale-forever: after the user commits their Skill, the next write repairs the generated files in HEAD',()=>{
  const sb=box({name:'f1t01a'});
  for(const name of ['sa','sb','sc'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  const own=path.join(sb.skillDir('sb'),'SKILL.md');
  fs.appendFileSync(own,'A hand edit by the user.\n');
  let before=head(sb);
  sb.apply(['activate','sa']);
  expect(count(sb,before)).toBe(1);
  sb.git(['add','--',rel(sb,own)]);
  sb.git(['commit','-qm','my edit of sb']);
  for(const args of [['activate','sc'],['deactivate','sa']]){
    before=head(sb);
    const out=applyRaw(sb,args);
    expect(out.status,out.stdout).toBe(0);
    expect(warningOf(out,'commit-failed'),JSON.stringify(out.json.warnings)).toBeUndefined();
    expect(count(sb,before),args.join(' ')).toBe(1);
  }
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  validHead(sb);
},240000);

it('F1T-01 proj-user-edit: an unstaged edit of a generated file does not keep it out of history for good',()=>{
  const sb=box({name:'f1t01b'});
  for(const name of ['pa','pb'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  fs.appendFileSync(path.join(sb.root,'registry','skills.yaml'),'# a comment of the user\n');
  for(const args of [['activate','pa'],['activate','pb'],['edit','pa','--description','Edited after the registry edit.']]){
    const before=head(sb);
    const out=applyRaw(sb,args);
    expect(out.status,out.stdout).toBe(0);
    expect(count(sb,before),args.join(' ')).toBe(1);
  }
  const registry=sb.git(['show','HEAD:registry/skills.yaml']).stdout;
  expect(registry).toMatch(/skills\/active\/[^/\n]+\/pa/);
  expect(registry).toMatch(/skills\/active\/[^/\n]+\/pb/);
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  validHead(sb);
},240000);

// The check67 setup of the verdict: a private note at the root and an unrelated staged file outside the run, and a
// draft inside the run's Skill.
function privateSetup(sb){
  for(const name of ['k1','k2','k3','k4'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  fs.writeFileSync(path.join(sb.root,'secret-notes.txt'),'PRIVATE ROOT NOTE\n');
  fs.writeFileSync(path.join(sb.root,'other.txt'),'UNRELATED STAGED\n');
  sb.git(['add','other.txt']);
  fs.writeFileSync(path.join(sb.skillDir('k2'),'private-draft.md'),'PRIVATE K2 DRAFT\n');
}
it('F1T-02 F1T-04 the printed commands commit only the files of this run, named at their current place',()=>{
  const sb=box({name:'f1t02'});
  privateSetup(sb);
  // A: no other Skill carries changes. The commands commit k2 at its new place and nothing else.
  let before=head(sb);
  const out=applyRaw(sb,['activate','k2']);
  expect(out.status,out.stdout).toBe(0);
  expect(head(sb)).toBe(before);
  const warning=notCommitted(out);
  expect(warning,JSON.stringify(out.json.warnings)).toBeTruthy();
  const now=rel(sb,sb.skillDir('k2'));
  expect(now).toMatch(/^skills\/active\//);
  expect(warning.message).toContain(`${now}/private-draft.md`);
  // The user's files are named at their current place; the full list of files the commands commit includes the old
  // place's deletions (plan 0.1.1, every committed file named).
  expect(warning.paths.join('\n')).not.toContain('skills/inbox/');
  expect(warning.message).toMatch(/had uncommitted changes before this run/);
  expect(warning.message).not.toMatch(/your own/);
  runCommands(sb,warning.commands);
  const committed=sb.git(['show','--name-only','--format=','HEAD']).stdout;
  expect(committed).toContain(`${now}/private-draft.md`);
  for(const file of ['secret-notes.txt','other.txt'])expect(committed).not.toContain(file);
  expect(untracked(sb)).toEqual(['secret-notes.txt']);
  expect(staged(sb)).toEqual(['other.txt']);
  validHead(sb);
  // B: another Skill gets a draft; the next write commits its own Skill, keeps the generated files out, and its note
  // names that Skill folder and offers status for it.
  const k1draft=rel(sb,path.join(sb.skillDir('k1'),'private-draft.md'));
  fs.writeFileSync(path.join(sb.root,...k1draft.split('/')),'PRIVATE K1 DRAFT\n');
  before=head(sb);
  const edit=applyRaw(sb,['edit','k2','--description','Edited after the resume step.']);
  expect(edit.status,edit.stdout).toBe(0);
  expect(count(sb,before)).toBe(1);
  const note=leftOut(edit);
  expect(note.message).toContain(rel(sb,sb.skillDir('k1')));
  expect(note.message).toContain(k1draft);
  expect(note.message).not.toMatch(/remain unchanged in Git history/);
  expect(note.commands.join('\n')).toContain(rel(sb,sb.skillDir('k1')));
  before=head(sb);
  runCommands(sb,note.commands);
  expect(head(sb)).toBe(before);
  expect(untracked(sb)).toEqual(['secret-notes.txt',k1draft].sort());
  expect(staged(sb)).toEqual(['other.txt']);
  // C: the registry is held back and the draft in k3 changes installed bytes at the same version.
  const k4draft=rel(sb,path.join(sb.skillDir('k4'),'private-draft.md'));
  fs.writeFileSync(path.join(sb.root,...k4draft.split('/')),'PRIVATE K4 DRAFT\n');
  fs.writeFileSync(path.join(sb.skillDir('k3'),'private-draft.md'),'PRIVATE K3 DRAFT\n');
  before=head(sb);
  const third=applyRaw(sb,['activate','k3']);
  expect(head(sb)).toBe(before);
  const held=notCommitted(third);
  expect(held.message).toContain(`${rel(sb,sb.skillDir('k3'))}/private-draft.md`);
  expect(held.message).toContain(k4draft);
  expect(held.hint).toContain('behavior changed without version bump');
  expect(held.commands.every(command=>command.includes(' status '))).toBe(true);
  runCommands(sb,held.commands);
  expect(head(sb)).toBe(before);
  expect(untracked(sb)).toEqual(expect.arrayContaining(['secret-notes.txt',k1draft,k4draft]));
  expect(staged(sb)).toEqual(['other.txt']);
  // Once everything of the runs is committed, a write commits again without a note.
  sb.git(['add','-A','--','skills']);sb.git(['commit','-qm','the rest of my Skill changes','--','skills']);
  sb.apply(['registry','build']);sb.git(['add','-A','--','registry/skills.yaml','REPO_MAP.md']);
  sb.git(['commit','-qm','registry','--','registry/skills.yaml','REPO_MAP.md']);
  const last=head(sb);
  const again=applyRaw(sb,['edit','k1','--description','Edited once everything of the runs is committed.']);
  expect(count(sb,last)).toBe(1);
  expect(leftOut(again)).toBeUndefined();
  expect(notCommitted(again)).toBeUndefined();
  expect(staged(sb)).toEqual(['other.txt']);
  validHead(sb);
},400000);

it('F1T-03 --brief says that nothing was committed and names a next step that works',()=>{
  const sb=box({name:'f1t03'});
  sb.apply(['ingest-from',sb.source('bq')]);
  baseline(sb);
  fs.writeFileSync(path.join(sb.skillDir('bq'),'private-draft.md'),'PRIVATE\n');
  const ref=sb.exec(['activate','bq']).json.data.plan_ref;
  const out=sb.exec(['activate','bq','--yes','--expect',ref,'--brief'],{json:false});
  expect(out.status,out.text).toBe(0);
  const brief=JSON.parse(out.stdout);
  expect(brief.warn).toMatch(/nothing (was )?committed/i);
  expect(brief.next).toMatch(/^pitbox ops show \S+$/);
  const shown=sb.exec(commandArgv(brief.next).slice(1));
  expect(shown.status,shown.text).toBe(0);
  const detail=JSON.stringify(shown.json);
  expect(detail).toContain('history-not-committed');
  expect(detail).toContain('private-draft.md');
  expect(detail).toContain('git -C ');
  expect(out.stdout.length).toBeLessThan(1200);
},240000);

it('F1T-05 the resume subject of a batch with one dirty Skill names the batch',()=>{
  const sb=box({name:'f1t05'});
  for(const name of ['ba','bb','bc'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  fs.appendFileSync(path.join(sb.skillDir('bb'),'SKILL.md'),'Unstaged edit.\n');
  const out=applyRaw(sb,['activate','ba','bb','bc']);
  expect(out.status,out.stdout).toBe(0);
  const commit=notCommitted(out).commands.find(command=>/ commit /.test(command));
  expect(commit).toMatch(/-m "pitbox activate 3 skills with own changes"/);
  runCommands(sb,notCommitted(out).commands);
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  validHead(sb);
},240000);

it('F1T-06 after a held move, the next write gives status for the old folder',()=>{
  const sb=box({name:'f1t06'});
  sb.apply(['ingest-from',sb.source('fa')]);
  baseline(sb);
  fs.writeFileSync(path.join(sb.skillDir('fa'),'private-draft.md'),'PRIVATE\n');
  const first=applyRaw(sb,['activate','fa']);
  const named=path.join(sb.root,...notCommitted(first).paths[0].split('/'));
  expect(fs.existsSync(named)).toBe(true);
  // The user keeps the draft out of history and commits nothing else.
  fs.renameSync(named,path.join(sb.base,'private-draft.md'));
  const before=head(sb);
  const second=applyRaw(sb,['edit','fa','--description','Edited after a selective step.']);
  expect(head(sb)).toBe(before);
  const warning=notCommitted(second);
  expect(warning.message).toMatch(/had uncommitted changes before this run/);
  expect(warning.message).toContain(rel(sb,sb.skillDir('fa')));
  const inbox=rel(sb,sb.skillDir('fa')).replace('/active/','/inbox/');
  expect(warning.commands.some(command=>command.includes(' status ')&&command.includes(inbox))).toBe(true);
  expect(warning.commands.every(command=>command.includes(' status '))).toBe(true);
  runCommands(sb,warning.commands);
  expect(head(sb)).toBe(before);
  // The user settles the previous move explicitly, then the next Pitbox write catches the registry up.
  sb.git(['add','-A','--','skills']);sb.git(['commit','-qm','settle move','--','skills']);
  const after=head(sb);
  applyRaw(sb,['edit','fa','--description','Edited once the run is committed.']);
  expect(count(sb,after)).toBe(1);
  validHead(sb);
},240000);

// Item 6: the other shapes. Each row: the user's state, then a real command. If the command applies over the user's
// state, nothing is committed and the index stays; if it refuses, the user's bytes stay. Never a user file in HEAD.
const SHAPES=[
  ['bundle with one dirty member',sb=>{
    const src=path.join(sb.sources,'bund');
    for(const name of ['m1','m2'])sb.source(name,{dir:path.join(src,'skills',name)});
    sb.apply(['ingest-from',src]);
    baseline(sb);
    fs.appendFileSync(path.join(sb.skillDir('m2'),'SKILL.md'),'USER-MARK bundle\n');
    const id=fs.readFileSync(path.join(sb.skillDir('m1'),'skill.yaml'),'utf8').match(/source_id:\s*(\S+)/)[1];
    return {args:['activate','--source',id],file:path.join(sb.skillDir('m2'),'SKILL.md'),skill:'m2'};
  }],
  ['requests approve',sb=>{
    sb.apply(['ingest-from',sb.source('rq')]);
    baseline(sb);
    fs.writeFileSync(path.join(sb.skillDir('rq'),'draft.md'),'USER-MARK request\n');
    const q=sb.tool('lifecycle_request',{skill:'rq',action:'activate',agent:'r2-approve'});
    return {args:['requests','approve',q.request_id],file:path.join(sb.skillDir('rq'),'draft.md'),skill:'rq'};
  }],
  ['adopt',sb=>{
    sb.source('ad',{dir:sb.installed('claude-code','ad')});
    baseline(sb);
    const dest=path.join(sb.root,'skills','active','misc','ad');
    fs.mkdirSync(dest,{recursive:true});
    fs.writeFileSync(path.join(dest,'draft.md'),'USER-MARK adopt\n');
    return {args:['adopt','ad','--activate'],file:path.join(dest,'draft.md'),skill:'ad'};
  }],
  ['ingest-from',sb=>{
    baseline(sb);
    const dest=path.join(sb.root,'skills','inbox','misc','ig');
    fs.mkdirSync(dest,{recursive:true});
    fs.writeFileSync(path.join(dest,'draft.md'),'USER-MARK ingest\n');
    return {args:['ingest-from',sb.source('ig')],file:path.join(dest,'draft.md'),skill:'ig'};
  }],
  ['update --all',sb=>{
    sb.githubMirror('acme/kit',{up:{}});
    sb.apply(['add','acme/kit/up','--install','claude-code']);
    const work=path.join(sb.base,'mirror-work','acme','kit');
    fs.appendFileSync(path.join(work,'skills','up','SKILL.md'),'Upstream change.\n');
    const g=args=>spawnSync('git',args,{cwd:work,env:sb.env,encoding:'utf8'});
    g(['add','-A']);g(['-c','user.name=m','-c','user.email=m@example.invalid','commit','-qm','upstream']);
    for(const suffix of ['','.git'])g(['push','-q',path.join(sb.mirror,'acme','kit'+suffix),'HEAD:refs/heads/main','--force']);
    baseline(sb);
    fs.writeFileSync(path.join(sb.skillDir('up'),'draft.md'),'USER-MARK update\n');
    return {args:['update','--all'],preview:['update','--all','--check'],file:path.join(sb.skillDir('up'),'draft.md'),skill:'up'};
  }]
];
it.each(SHAPES)('F1T-01 F1T-02 item 6 %s: the user state is never committed and the index stays',(_name,setup)=>{
  const sb=box({name:'f1r2-shape'});
  const {args,preview=args,file,skill}=setup(sb);
  const userRel=rel(sb,file),bytes=fs.readFileSync(file),tracked=inHead(sb,userRel);
  const before={head:head(sb),index:index(sb)};
  const ref=sb.exec(preview).json?.data?.plan_ref;
  const out=sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])]);
  const name=path.posix.basename(userRel);
  const headFiles=sb.git(['ls-tree','-r','--name-only','HEAD']).stdout.split('\n');
  if(!tracked)expect(headFiles.filter(f=>f.endsWith('/'+name)&&f.includes(`/${skill}/`)),'user file in HEAD').toEqual([]);
  expect(sb.git(['log','-p',`${before.head}..HEAD`]).stdout).not.toContain('USER-MARK');
  if(head(sb)===before.head)expect(index(sb),'index changed').toBe(before.index);
  else expect(count(sb,before.head)).toBe(1);
  // The bytes are on disk (moved with the Skill or left in place) or in a backup the output names.
  const where=[sb.root,...findRestoreSteps(out.json).map(s=>s.backup).filter(Boolean).map(b=>path.resolve(sb.root,b))];
  const found=where.some(dir=>fs.existsSync(dir)&&fs.readdirSync(dir,{recursive:true}).some(f=>{
    const p=path.join(dir,f);
    return fs.statSync(p).isFile()&&fs.readFileSync(p).equals(bytes);
  }));
  expect(found,'user bytes gone').toBe(true);
},300000);

const SKILL_FILES={'.env.example':'API_KEY=\n','notes/debug.log':'debug line\n','.DS_Store':'finder\n'};
it('K3T-01 a fresh workspace commits a Skill that holds .env.example, a .log file and .DS_Store',()=>{
  const sb=box({name:'k3t01a'});
  const before=head(sb);
  const out=applyRaw(sb,['add',sb.source('envskill',{files:SKILL_FILES}),'--install','claude-code']);
  expect(out.status,out.stdout).toBe(0);
  expect(warningOf(out,'commit-failed')).toBeUndefined();
  expect(count(sb,before)).toBe(1);
  const dir=rel(sb,sb.skillDir('envskill'));
  for(const file of Object.keys(SKILL_FILES))expect(inHead(sb,`${dir}/${file}`),file).toBe(true);
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  validHead(sb);
},240000);

// Plan 0.1.1, printed commands: a file inside a Skill folder is recorded even when a .gitignore names it, because it is
// installed with the Skill; Pitbox never edits .gitignore.
it('K3T-01 a workspace with the old ignore file records the ignored Skill files; the next write commits',()=>{
  const sb=box({name:'k3t01b'});
  const ignore=path.join(sb.root,'.gitignore');
  const old=fs.readFileSync(ignore,'utf8').replace(/^\/(\.DS_Store|\*\.log|\.env|\.env\.\*)$/gm,'$1');
  fs.writeFileSync(ignore,old.includes('\n.env.*')?old:old+'\nnode_modules/\n.DS_Store\n*.log\n.env\n.env.*\n');
  baseline(sb);
  const before=head(sb),ignoreText=fs.readFileSync(ignore,'utf8');
  const out=applyRaw(sb,['add',sb.source('envold',{files:SKILL_FILES}),'--install','claude-code']);
  expect(out.status,out.stdout).toBe(0);
  expect(warningOf(out,'commit-failed')).toBeUndefined();
  expect(count(sb,before)).toBe(1);
  const dir=rel(sb,sb.skillDir('envold'));
  for(const file of Object.keys(SKILL_FILES))expect(inHead(sb,`${dir}/${file}`),file).toBe(true);
  expect(fs.readFileSync(ignore,'utf8'),'Pitbox changed .gitignore').toBe(ignoreText);
  validHead(sb);
  const after=head(sb);
  applyRaw(sb,['edit','envold','--description','Edited after the ignored files were recorded.']);
  expect(count(sb,after)).toBe(1);
  validHead(sb);
},240000);

it('K3T-01 a refused commit never advises committing a tree that fails validate',()=>{
  const notice=commitNotice({status:'failed',warning:'Pitbox could not commit its change: the commit would fail pitbox validate: x'});
  expect(`${notice.message} ${notice.hint}`).not.toMatch(/commit it yourself|index\.lock|git add/);
  expect(notice.hint).toMatch(/pitbox validate/);
  const lock=commitNotice({status:'failed',
    warning:'Pitbox could not commit its change: Unable to create \'.git/index.lock\': File exists.'});
  expect(lock.hint).toMatch(/index\.lock/);
});

it.runIf(process.platform==='win32')('K3T-02 a case-only rename never commits a Skill version that never existed',()=>{
  const sb=box({name:'k3t02'});
  sb.addInstalled('k');
  baseline(sb);
  const dir=rel(sb,sb.skillDir('k'));
  const oldTree=sb.git(['ls-tree','-r','HEAD','--',dir]).stdout;
  const other=sb.source('k',{dir:path.join(sb.base,'other','k'),body:'Newer body.\n'});
  fs.rmSync(path.join(other,'notes','lf.md'));
  fs.writeFileSync(path.join(other,'notes','LF.md'),'Renamed and changed.\n');
  const out=applyRaw(sb,['update','k','--from',other,'--force']);
  expect(out.status,out.stdout).toBe(0);
  const tree=sb.git(['ls-tree','-r','HEAD','--',dir]).stdout;
  // Either the whole old version or the whole new one, never new manifest files with an old note.
  const newSkill=fs.readFileSync(path.join(sb.skillDir('k'),'SKILL.md'));
  const headSkill=sb.git(['show',`HEAD:${dir}/SKILL.md`],sb.root);
  if(tree!==oldTree){
    expect(Buffer.from(headSkill.stdout)).toEqual(newSkill);
    expect(sb.git(['show',`HEAD:${dir}/notes/LF.md`]).stdout).toBe('Renamed and changed.\n');
    expect(tree).not.toMatch(/notes\/lf\.md/);
  }else{
    const note=leftOut(out)||notCommitted(out);
    expect(note.message).toContain(dir);
  }
  validHead(sb);
},240000);

it('K3T-04 a damaged marker or cache never turns a made commit into commit-failed and never refuses a commit',()=>{
  const sb=box({name:'k3t04'});
  sb.addInstalled('first');
  const pitboxDir=path.join(sb.root,sb.git(['rev-parse','--git-path','pitbox']).stdout.trim());
  const marker=path.join(pitboxDir,'validated-tree'),cache=path.join(pitboxDir,'manifest-rows.json');
  const damage=[
    ['marker is a folder',()=>{removeTree(marker);fs.mkdirSync(marker,{recursive:true});}],
    ['cache is a folder',()=>{removeTree(marker);fs.mkdirSync(marker);removeTree(cache);fs.mkdirSync(cache,{recursive:true});}],
    ['.git/pitbox is a file',()=>{removeTree(pitboxDir);fs.writeFileSync(pitboxDir,'not a folder\n');}]
  ];
  for(const [i,[label,hurt]] of damage.entries()){
    hurt();
    const before=head(sb);
    const out=applyRaw(sb,['add',sb.source(`d${i}`),'--install','claude-code']);
    expect(out.status,`${label}: ${out.stdout}`).toBe(0);
    expect(count(sb,before),label).toBe(1);
    expect(warningOf(out,'commit-failed'),label).toBeUndefined();
  }
  removeTree(pitboxDir);
  validHead(sb);
},240000);

it('K3T-07 the manifest cache is keyed by the Pitbox version; rows of another version are not read',()=>{
  const sb=box({name:'k3t07'});
  sb.addInstalled('base');
  const pitboxDir=path.join(sb.root,sb.git(['rev-parse','--git-path','pitbox']).stdout.trim());
  const cache=path.join(pitboxDir,'manifest-rows.json');
  const blob=sb.git(['rev-parse',`HEAD:${rel(sb,sb.skillDir('base'))}/skill.yaml`]).stdout.trim();
  fs.mkdirSync(pitboxDir,{recursive:true});
  fs.writeFileSync(cache,JSON.stringify({version:'0.0.0-other',rows:{[blob]:{name:'forged'}}}));
  applyRaw(sb,['add',sb.source('second'),'--install','claude-code']);
  const saved=JSON.parse(fs.readFileSync(cache,'utf8'));
  const version=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
  expect(saved.version).toBe(version);
  expect(saved.rows[blob]?.name).not.toBe('forged');
},240000);

it('RISK-F1-CAS a run that loses the race on HEAD leaves the real index as it was',()=>{
  const sb=box({name:'f1cas'});
  sb.apply(['ingest-from',sb.source('race')]);
  baseline(sb);
  const before={index:index(sb)};
  // Another commit lands right before this run moves HEAD (held deterministically, not by timing).
  const env=preload(sb,'race.mjs',[
    "import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';",
    'const spawn=cp.spawnSync;let done=false;',
    "cp.spawnSync=(cmd,args,opts)=>{if(!done&&cmd==='git'&&Array.isArray(args)&&args.includes('update-ref')){done=true;",
    "spawn('git',['-c','user.name=w','-c','user.email=w@example.invalid','commit','-q','--allow-empty','-m','winner'],",
    '{cwd:opts.cwd,env:opts.env});}return spawn(cmd,args,opts);};',
    'syncBuiltinESMExports();'
  ].join('\n'));
  const ref=sb.exec(['activate','race']).json.data.plan_ref;
  const out=sb.exec(['activate','race','--yes','--expect',ref],{env});
  expect(out.status,out.stdout).toBe(0);
  expect(sb.git(['log','-1','--format=%s']).stdout.trim()).toBe('winner');
  expect(warningOf(out,'commit-failed')).toBeTruthy();
  expect(index(sb)).toBe(before.index);
},240000);

it('K3T-03 a failed init keeps files that appeared inside its folders during the run and names them',()=>{
  const sb=box({name:'k3t03',init:false});
  const target=path.join(sb.base,'initfail');
  const env=preload(sb,'init-fail.mjs',[
    "import fs from 'node:fs';import path from 'node:path';const rename=fs.renameSync;",
    'fs.renameSync=function(a,b){',
    "  if(/[\\\\/]skills[\\\\/](active|inbox)[\\\\/]meta[\\\\/]pitbox$/.test(String(b))){",
    "    const t=String(b).replace(/[\\\\/]skills[\\\\/].*$/,'');",
    "    fs.writeFileSync(path.join(t,'user-top.txt'),'USER TOP\\n');",
    "    fs.mkdirSync(path.join(t,'skills','active','engineering','my-own-skill'),{recursive:true});",
    "    fs.writeFileSync(path.join(t,'skills','active','engineering','my-own-skill','SKILL.md'),'USER SKILL\\n');",
    "    fs.writeFileSync(path.join(t,'registry','my-notes.md'),'USER NOTE\\n');",
    "    throw Object.assign(new Error('simulated failure'),{code:'EIO'});",
    '  }',
    '  return rename.apply(this,arguments);',
    '};'
  ].join('\n'));
  const out=sb.exec(['init',target,'--yes'],{env});
  expect(out.status).not.toBe(0);
  const kept=['user-top.txt','skills/active/engineering/my-own-skill/SKILL.md','registry/my-notes.md'];
  for(const file of kept)expect(fs.existsSync(path.join(target,...file.split('/'))),file).toBe(true);
  for(const file of ['.git','.gitignore','registry/pitbox.settings.json','skills/inbox/meta/.gitkeep'])
    expect(fs.existsSync(path.join(target,...file.split('/'))),file).toBe(false);
  const message=JSON.stringify(out.json?.errors||out.text);
  expect(message).toContain('my-own-skill');
  expect(message).toContain('my-notes.md');
},240000);
