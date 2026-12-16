// Plan 0.1.1, automatic history, round 3: Git commands Pitbox prints for the user are printed only when they are
// provably safe; ignored files inside Skill folders, a .env file, operating-system files, an interrupted commit,
// a detached HEAD and the brief.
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
const index=sb=>sb.git(['ls-files','-s']).stdout;
const count=(sb,from)=>Number(sb.git(['rev-list','--count',`${from}..HEAD`]).stdout.trim());
const rel=(sb,file)=>path.relative(sb.root,file).split(path.sep).join('/');
const baseline=sb=>{sb.git(['add','-A']);sb.git(['commit','-qm','baseline','--allow-empty']);};
const inHead=(sb,file)=>sb.git(['cat-file','-e',`HEAD:${file}`]).status===0;
const warningOf=(out,type)=>(out.json?.warnings||[]).find(w=>w.type===type);
const notCommitted=out=>warningOf(out,'history-not-committed');
const staged=sb=>sb.git(['diff','--cached','--name-only']).stdout.trim().split('\n').filter(Boolean);
const applyRaw=(sb,args,opts)=>{
  const ref=sb.exec(args,opts).json?.data?.plan_ref;
  return sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])],opts);
};
function validHead(sb){
  const checkout=path.join(sb.base,`validate-head-${Math.random().toString(16).slice(2)}`);
  const cloned=sb.git(['clone','--quiet','--no-local',sb.root,checkout],sb.base);
  expect(cloned.status,cloned.stderr).toBe(0);
  try{
    const result=sb.exec(['validate'],{cwd:checkout,env:{PITBOX_ROOT:checkout}});
    expect(result.json?.ok,JSON.stringify(result.json?.errors)).toBe(true);
  }finally{removeTree(checkout);}
}
function runCommands(sb,commands){
  for(const command of commands){
    const [bin,...args]=commandArgv(command);
    expect(bin).toBe('git');
    const r=spawnSync(bin,args,{env:sb.env,encoding:'utf8'});
    expect(r.status,`${command}: ${r.stderr}`).toBe(0);
  }
}
// Only git status: nothing that changes the Git index.
const readOnly=commands=>commands.every(command=>/^git -C "[^"]+" status( |$)/.test(command));
const changesIndex=commands=>commands.some(command=>/ (add|commit|reset|rm|restore) /.test(command));
// Follows a warning literally: runs its commands; then the commit since `from` holds exactly the files it named.
function follow(sb,warning){
  const before=head(sb);
  runCommands(sb,warning.commands);
  if(!changesIndex(warning.commands))return;
  const committed=sb.git(['diff','--name-only','--no-renames',before,'HEAD']).stdout.trim().split('\n').filter(Boolean).sort();
  expect(committed).toEqual([...warning.commits].sort());
  for(const file of warning.commits)expect(warning.message,`${file} not named`).toContain(file);
}
const preload=(sb,name,code)=>{
  const file=path.join(sb.base,name);
  fs.writeFileSync(file,code);
  return {NODE_OPTIONS:`${process.env.NODE_OPTIONS||''} --import=${pathToFileURL(file).href}`};
};

it('F1U-01 a Skill that ships its own .gitignore is committed whole; HEAD validates and the next write commits',()=>{
  const sb=box({name:'f1u01a'});
  const before=head(sb);
  const files={'.gitignore':'*.tmp\n','cache.tmp':'tmp bytes\n'};
  const out=applyRaw(sb,['add',sb.source('gn',{files}),'--install','claude-code']);
  expect(out.status,out.stdout).toBe(0);
  expect(count(sb,before)).toBe(1);
  expect(inHead(sb,`${rel(sb,sb.skillDir('gn'))}/cache.tmp`)).toBe(true);
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  validHead(sb);
  const next=head(sb);
  applyRaw(sb,['add',sb.source('other'),'--install','claude-code']);
  expect(count(sb,next)).toBe(1);
  validHead(sb);
},240000);

it('F1U-01 the old root ignore file and a global excludes file do not keep installed Skill files out of history',()=>{
  const sb=box({name:'f1u01b'});
  fs.appendFileSync(path.join(sb.root,'.gitignore'),'\n.DS_Store\n*.log\n.env\n.env.*\n');
  const excludes=path.join(sb.base,'global-excludes');
  fs.writeFileSync(excludes,'*.bak\n');
  sb.git(['config','core.excludesFile',excludes]);
  baseline(sb);
  const before=head(sb);
  const files={'.env.example':'API_KEY=\n','notes/debug.log':'debug\n','.DS_Store':'finder\n','notes/old.bak':'bak\n'};
  const out=applyRaw(sb,['add',sb.source('legacy',{files}),'--install','claude-code']);
  expect(out.status,out.stdout).toBe(0);
  expect(count(sb,before)).toBe(1);
  const dir=rel(sb,sb.skillDir('legacy'));
  for(const file of Object.keys(files))expect(inHead(sb,`${dir}/${file}`),file).toBe(true);
  validHead(sb);
  const next=head(sb);
  applyRaw(sb,['edit','legacy','--description','Edited after an ignored-file commit.']);
  expect(count(sb,next)).toBe(1);
  validHead(sb);
},240000);

it('F1U-01 a user file that Git ignores inside the run\'s Skill: the printed commands add it with -f and HEAD validates',()=>{
  const sb=box({name:'f1u01c'});
  sb.apply(['ingest-from',sb.source('gu',{files:{'.gitignore':'*.tmp\n'}})]);
  baseline(sb);
  fs.writeFileSync(path.join(sb.skillDir('gu'),'local.tmp'),'USER TMP\n');
  const before=head(sb);
  const out=applyRaw(sb,['activate','gu']);
  expect(out.status,out.stdout).toBe(0);
  expect(head(sb)).toBe(before);
  const warning=notCommitted(out);
  const file=`${rel(sb,sb.skillDir('gu'))}/local.tmp`;
  expect(warning.message).toContain(file);
  expect(warning.commands.some(command=>/ add -f /.test(command)&&command.includes(file))).toBe(true);
  follow(sb,warning);
  expect(inHead(sb,file)).toBe(true);
  validHead(sb);
  const next=head(sb);
  applyRaw(sb,['edit','gu','--description','Edited after the resume step.']);
  expect(count(sb,next)).toBe(1);
  validHead(sb);
},240000);

it('F1U-02 every file the printed commands commit is named, also beyond ten, in the text and in JSON',()=>{
  const sb=box({name:'f1u02'});
  sb.apply(['ingest-from',sb.source('run')]);
  baseline(sb);
  for(let i=0;i<13;i++)fs.writeFileSync(path.join(sb.skillDir('run'),`private-${String(i).padStart(2,'0')}.md`),`P${i}\n`);
  fs.writeFileSync(path.join(sb.skillDir('run'),'draft.md'),'RUN DRAFT\n');
  const out=applyRaw(sb,['activate','run']);
  const warning=notCommitted(out);
  expect(warning.commits.length).toBeGreaterThan(13);
  for(let i=0;i<13;i++)expect(warning.commits.join('\n')).toContain(`private-${String(i).padStart(2,'0')}.md`);
  expect(warning.message).not.toMatch(/and \d+ more/);
  follow(sb,warning);
  validHead(sb);
  // Text mode names them too.
  sb.apply(['ingest-from',sb.source('run2')]);
  for(let i=0;i<12;i++)fs.writeFileSync(path.join(sb.skillDir('run2'),`second-${String(i).padStart(2,'0')}.md`),`S${i}\n`);
  fs.writeFileSync(path.join(sb.skillDir('run2'),'draft.md'),'RUN2 DRAFT\n');
  const ref=sb.exec(['activate','run2']).json.data.plan_ref;
  const text=sb.exec(['activate','run2','--yes','--expect',ref],{json:false});
  for(let i=0;i<12;i++)expect(text.text).toContain(`second-${String(i).padStart(2,'0')}.md`);
},300000);

it('F1U-02 more than 30 files: no command that changes the index, only git status, and the reason',()=>{
  const sb=box({name:'f1u02b'});
  sb.apply(['ingest-from',sb.source('big')]);
  baseline(sb);
  for(let i=0;i<31;i++)fs.writeFileSync(path.join(sb.skillDir('big'),`n-${i}.md`),`N${i}\n`);
  const before={head:head(sb),index:index(sb)};
  const out=applyRaw(sb,['activate','big']);
  const warning=notCommitted(out);
  expect(readOnly(warning.commands)).toBe(true);
  expect(warning.commands.length).toBe(1);
  runCommands(sb,warning.commands);
  expect(index(sb)).toBe(before.index);
  expect(warning.hint).toMatch(/more than 30 files/);
},240000);

it('F1U-03 a staged version that differs from disk: no command changes the index, the file is named, the blob stays',()=>{
  const sb=box({name:'f1u03'});
  sb.apply(['ingest-from',sb.source('st')]);
  baseline(sb);
  const file=path.join(sb.skillDir('st'),'SKILL.md');
  fs.appendFileSync(file,'INDEX ONLY\n');
  sb.git(['add','--',rel(sb,file)]);
  const blob=sb.git(['rev-parse',`:${rel(sb,file)}`]).stdout.trim();
  fs.appendFileSync(file,'WORKTREE ONLY\n');
  const before={head:head(sb),index:index(sb)};
  const out=applyRaw(sb,['activate','st']);
  expect(head(sb)).toBe(before.head);
  const warning=notCommitted(out);
  expect(readOnly(warning.commands),JSON.stringify(warning.commands)).toBe(true);
  expect(warning.message).toMatch(/staged/);
  expect(warning.message).toContain(rel(sb,file));
  runCommands(sb,warning.commands);
  expect(index(sb)).toBe(before.index);
  expect(sb.git(['ls-files','-s']).stdout).toContain(blob);
  // The user decides (keeps the disk version), commits the folders; then automatic commits return.
  sb.git(['add','-A','--','skills']);
  sb.git(['commit','-qm','my decision','--','skills']);
  sb.apply(['registry','build']);
  sb.git(['add','--','registry/skills.yaml','REPO_MAP.md']);
  sb.git(['commit','-qm','registry','--','registry/skills.yaml','REPO_MAP.md']);
  validHead(sb);
  const next=head(sb);
  applyRaw(sb,['edit','st','--description','Edited after the decision.']);
  expect(count(sb,next)).toBe(1);
  validHead(sb);
},240000);

it('F1U-04 during a merge no command changes the index; the conflict stages stay',()=>{
  const sb=box({name:'f1u04'});
  sb.apply(['ingest-from',sb.source('ma')]);
  baseline(sb);
  const lf=path.join(sb.skillDir('ma'),'notes','lf.md');
  sb.git(['switch','-q','-c','side']);
  fs.writeFileSync(lf,'side line\n');
  sb.git(['commit','-qam','side']);
  sb.git(['switch','-q','main']);
  fs.writeFileSync(lf,'main line\n');
  sb.git(['commit','-qam','main']);
  expect(sb.git(['merge','side']).status).not.toBe(0);
  const unmerged=sb.git(['ls-files','-u']).stdout;
  expect(unmerged).not.toBe('');
  const out=applyRaw(sb,['activate','ma']);
  const warning=notCommitted(out);
  expect(readOnly(warning.commands)).toBe(true);
  expect(warning.hint).toMatch(/merge/i);
  runCommands(sb,warning.commands);
  expect(sb.git(['ls-files','-u']).stdout).toBe(unmerged);
},240000);

it('F1U-10 a clean run on a detached HEAD commits and says so; with own changes only git status is printed',()=>{
  const sb=box({name:'f1u10'});
  for(const name of ['da','db'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  sb.git(['switch','-q','--detach']);
  const before=head(sb);
  const out=applyRaw(sb,['activate','da']);
  expect(count(sb,before)).toBe(1);
  expect(JSON.stringify(out.json.warnings)).toMatch(/detached/i);
  fs.writeFileSync(path.join(sb.skillDir('db'),'draft.md'),'D\n');
  const own=applyRaw(sb,['activate','db']);
  const warning=notCommitted(own);
  expect(readOnly(warning.commands)).toBe(true);
  expect(warning.hint).toMatch(/detached/i);
},240000);

it('F1U-05 a .env file in a Skill is announced as installed and recorded; .env.example is not',()=>{
  const sb=box({name:'f1u05'});
  const out=applyRaw(sb,['add',sb.source('envs',{files:{'.env':'DB_PASSWORD=x\n','.env.example':'DB_PASSWORD=\n'}}),
    '--install','claude-code']);
  expect(out.status,out.stdout).toBe(0);
  const warning=warningOf(out,'skill-env-file');
  expect(warning,JSON.stringify(out.json.warnings)).toBeTruthy();
  expect(warning.message).toContain(`${rel(sb,sb.skillDir('envs'))}/.env`);
  expect(warning.message).not.toContain('.env.example');
  expect(warning.message).toMatch(/agent folders/);
  expect(warning.message).toMatch(/history/);
  const plain=applyRaw(sb,['add',sb.source('plain',{files:{'.env.example':'A=\n','.env.sample':'A=\n','.env.template':'A=\n'}}),
    '--install','claude-code']);
  expect(warningOf(plain,'skill-env-file')).toBeUndefined();
},240000);

it('F1U-06 operating-system files next to Skill folders never keep the generated files out',()=>{
  for(const old of [false,true]){
    const sb=box({name:'f1u06'});
    sb.apply(['ingest-from',sb.source('os')]);
    if(old){
      const ignore=path.join(sb.root,'.gitignore');
      const lines=fs.readFileSync(ignore,'utf8').split('\n');
      fs.writeFileSync(ignore,lines.filter(line=>!/DS_Store|Thumbs|desktop\.ini/.test(line)).join('\n'));
    }
    baseline(sb);
    for(const dir of ['skills','skills/inbox','skills/inbox/knowledge','registry'])fs.writeFileSync(path.join(sb.root,dir,'.DS_Store'),'x');
    const before=head(sb);
    const out=applyRaw(sb,['activate','os']);
    expect(count(sb,before),`old=${old}`).toBe(1);
    const committed=sb.git(['show','--name-only','--format=','HEAD']).stdout;
    expect(committed,`old=${old}`).toContain('registry/skills.yaml');
    expect(committed).not.toContain('.DS_Store');
    expect(warningOf(out,'history-left-out'),`old=${old}`).toBeUndefined();
  }
},300000);

it('F1U-07 an interrupted index update is named with a working command and repaired by the next write',()=>{
  for(const mode of ['lock','crash']){
    const sb=box({name:`f1u07-${mode}`});
    for(const name of ['oa','ob'])sb.apply(['ingest-from',sb.source(name)]);
    baseline(sb);
    const env={...preload(sb,'lockreset.mjs',[
      "import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';import fs from 'node:fs';",
      "import path from 'node:path';const spawn=cp.spawnSync;",
      "cp.spawnSync=(cmd,args,opts)=>{if(cmd==='git'&&Array.isArray(args)&&args.includes('update-ref')){const r=spawn(cmd,args,opts);",
      "if(process.env.PROBE_MODE==='crash')process.exit(9);fs.writeFileSync(path.join(opts.cwd,'.git','index.lock'),'');return r;}",
      'return spawn(cmd,args,opts);};syncBuiltinESMExports();'
    ].join('\n')),PROBE_MODE:mode};
    const before=head(sb);
    const out=applyRaw(sb,['activate','oa'],{env});
    expect(count(sb,before)).toBe(1);
    removeTree(path.join(sb.root,'.git','index.lock'));
    if(mode==='lock'){
      const stale=warningOf(out,'commit-index-stale');
      expect(stale.paths.length).toBeGreaterThan(0);
      expect(stale.commands.length).toBe(1);
      expect(stale.commands[0]).toMatch(/ status /);
    }
    // The next write repairs Pitbox's own leftover and commits, generated files included.
    const next=head(sb);
    const second=applyRaw(sb,['activate','ob']);
    expect(count(sb,next),mode).toBe(1);
    expect(JSON.stringify(second.json.warnings)).not.toMatch(/Your staged change/);
    expect(sb.git(['status','--porcelain']).stdout.trim(),mode).toBe('');
    validHead(sb);
  }
},300000);

it('F1U-08 --brief names a next step that works for history-left-out and commit-failed',()=>{
  const sb=box({name:'f1u08'});
  for(const name of ['ba','bo'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  fs.appendFileSync(path.join(sb.skillDir('bo'),'SKILL.md'),'User edit.\n');
  const ref=sb.exec(['activate','ba']).json.data.plan_ref;
  const out=sb.exec(['activate','ba','--yes','--expect',ref,'--brief'],{json:false});
  const brief=JSON.parse(out.stdout);
  expect(brief.warn).toMatch(/history-left-out/);
  expect(brief.next).toMatch(/^pitbox ops show \S+$/);
  expect(sb.exec(commandArgv(brief.next).slice(1)).status).toBe(0);
  expect(staged(sb)).toEqual([]);
},240000);
