// Plan 0.1.1, automatic history and the user's own uncommitted state (second red team AST2-01, AST2-02, AST2-04).
// Rule: an automatic commit holds only bytes Pitbox wrote on paths that were clean before the run. When a path the run
// writes, moves, replaces or deletes carried the user's own uncommitted state, the command applies, no commit is made,
// the real index stays byte-identical, and one history-left-out warning names the paths and the resume step.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach,expect,it} from 'vitest';
import {commandArgv,createSandbox,findRestoreSteps} from './helpers/sandbox.mjs';

const boxes=[];
afterEach(()=>{for(const b of boxes.splice(0))b.cleanup();});
const box=opts=>{const b=createSandbox(opts);boxes.push(b);return b;};

const head=sb=>sb.git(['rev-parse','HEAD']).stdout.trim();
const index=sb=>sb.git(['ls-files','-s']).stdout;
const rel=(sb,file)=>path.relative(sb.root,file).split(path.sep).join('/');
const baseline=sb=>{sb.git(['add','-A']);sb.git(['commit','-qm','baseline','--allow-empty']);};
const inHead=(sb,file)=>sb.git(['cat-file','-e',`HEAD:${file}`]).status===0;
const ownWarning=out=>(out.json?.warnings||[]).find(w=>w.type==='history-not-committed');
const leftOutNote=out=>(out.json?.warnings||[]).find(w=>w.type==='history-left-out');

// The user's own state inside a Skill folder. file: the folder file the state lands on (SKILL.md by default).
// Returns the user's paths (workspace-relative), the staged blob if any, and a marker found in the user's bytes.
function userState(sb,dir,state,file='SKILL.md'){
  const at=name=>path.join(dir,name),marker=`USER-${state}-${path.basename(dir)}`;
  const git=args=>{const r=sb.git(args);if(r.status!==0)throw new Error(r.stderr);return r.stdout.trim();};
  if(state==='staged-changed'){
    fs.appendFileSync(at(file),`# INDEX ONLY ${marker}\n`);
    git(['add','--',rel(sb,at(file))]);
    fs.appendFileSync(at(file),`# WORKTREE ONLY ${marker}\n`);
    return {paths:[rel(sb,at(file))],blob:git(['rev-parse',`:${rel(sb,at(file))}`]),marker};
  }
  if(state==='unstaged'){fs.appendFileSync(at(file),`# ${marker}\n`);return {paths:[rel(sb,at(file))],marker};}
  if(state==='untracked'){fs.writeFileSync(at('private-draft.md'),`${marker}\n`);return {paths:[rel(sb,at('private-draft.md'))],marker};}
  if(state==='new-staged'){
    fs.writeFileSync(at('staged.md'),`MY INDEX ${marker}\n`);
    git(['add','--',rel(sb,at('staged.md'))]);
    fs.appendFileSync(at('staged.md'),`MY LATER EDIT ${marker}\n`);
    return {paths:[rel(sb,at('staged.md'))],blob:git(['rev-parse',`:${rel(sb,at('staged.md'))}`]),marker};
  }
  return {paths:[],marker:null};
}

// Runs each printed resume command as argv (no shell), as the user would in a terminal.
function runResume(sb,warning){
  expect(warning.commands?.length,JSON.stringify(warning)).toBeGreaterThan(0);
  for(const command of warning.commands){
    const [bin,...args]=commandArgv(command);
    expect(bin).toBe('git');
    const r=spawnSync(bin,args,{env:sb.env,encoding:'utf8'});
    expect(r.status,`${command}: ${r.stderr}`).toBe(0);
  }
}

// Every file under dir whose bytes contain marker.
function holding(dir,marker){
  if(!dir||!fs.existsSync(dir))return [];
  return fs.readdirSync(dir,{recursive:true}).map(name=>path.join(dir,name))
    .filter(file=>fs.statSync(file).isFile()&&fs.readFileSync(file,'utf8').includes(marker));
}

/**
 * One dirty case: prepare the state, preview and apply, then check the rule. blocks: the user's path is one the run
 * writes, moves, replaces or deletes, so nothing may be committed; otherwise the run commits and the user's file
 * stays out of it. Returns the apply output.
 */
function dirtyCase(sb,{skill,state,args,file,blocks=true,follow}){
  const dir=sb.skillDir(skill);
  const user=userState(sb,dir,state,file);
  const before={head:head(sb),index:index(sb)};
  const ref=sb.exec(args).json?.data?.plan_ref;
  const out=sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])]);
  const label=`${args.join(' ')} [${state}]`;
  expect(out.status,`${label}: ${out.stdout.slice(0,600)}`).toBe(0);
  expect(out.json.ok,label).toBe(true);
  expect((out.json.warnings||[]).filter(w=>w.type==='commit-failed'),label).toEqual([]);
  const warning=blocks?ownWarning(out):leftOutNote(out);
  if(blocks){
    expect(head(sb),`${label}: HEAD moved`).toBe(before.head);
    expect(index(sb),`${label}: the real index changed`).toBe(before.index);
    if(user.blob){
      expect(sb.git(['ls-files','-s']).stdout,`${label}: staged blob no longer referenced`).toContain(user.blob);
      expect(sb.git(['cat-file','-p',user.blob]).stdout).toContain(`${user.marker}`);
    }
    expect(warning,`${label}: no history-left-out warning`).toBeTruthy();
    // Each file is named where it is now (after a move: at the new place; after a delete: where it was).
    const now=sb.skillDir(skill),from=rel(sb,dir);
    for(const p of user.paths){
      const named=now?`${rel(sb,now)}${p.slice(from.length)}`:p;
      expect(warning.message,`${label}: warning omits ${named}`).toContain(named);
    }
    expect(warning.message).toMatch(/applied/i);
    expect(warning.message).toMatch(/nothing was committed/i);
  }else{
    expect(Number(sb.git(['rev-list','--count',`${before.head}..HEAD`]).stdout.trim()),`${label}: commits`).toBe(1);
    // The user's index entries stay as they were.
    const entries=text=>text.split('\n').filter(line=>user.paths.some(p=>line.endsWith('\t'+p)));
    expect(entries(index(sb)),`${label}: user index entry changed`).toEqual(entries(before.index));
    // Another Skill change in the workspace withholds the generated projections (the existing rule); nothing else.
    const projection='(registry/skills\\.yaml|REPO_MAP\\.md)';
    if(warning)expect(warning.message,label).toMatch(new RegExp(`^Left out of the history commit: ${projection}(, ${projection})?\\.`));
  }
  // No user path enters any Pitbox commit, at the old or the new place.
  const committed=sb.git(['log','--name-only','--format=',`${before.head}..HEAD`]).stdout;
  for(const p of user.paths)expect(committed,`${label}: committed ${p}`).not.toContain(p);
  if(state==='untracked'||state==='new-staged'){
    const name=path.posix.basename(user.paths[0]);
    expect(committed.split('\n').some(line=>line.endsWith('/'+name)),`${label}: ${name} entered a commit`).toBe(false);
    const now=sb.skillDir(skill);
    if(now)expect(inHead(sb,`${rel(sb,now)}/${name}`),`${label}: HEAD holds ${name}`).toBe(false);
  }
  // Statement 1: the user's bytes are still on disk or in a verified backup that the output names.
  if(user.marker){
    const backups=findRestoreSteps(out.json).map(step=>step.backup).filter(Boolean).map(b=>path.resolve(sb.root,b));
    const kept=[sb.skillDir(skill),...backups].flatMap(where=>holding(where,user.marker));
    expect(kept.length,`${label}: the user's bytes are gone`).toBeGreaterThan(0);
  }
  if(blocks){
    runResume(sb,warning);
    // With a staged change in the run's folders Pitbox prints only git status (plan 0.1.1, printed commands): the user
    // decides and commits; here the user keeps the file on disk and commits the folders.
    if(!warning.commands.some(command=>/ (add|commit) /.test(command))){
      expect(user.blob,`${label}: read-only step without a staged change`).toBeTruthy();
      expect(warning.message,label).toMatch(/staged changes/);
      expect(index(sb),`${label}: git status changed the index`).toBe(before.index);
      const mine=['skills','registry/skills.yaml','REPO_MAP.md'];
      sb.git(['add','-A','--',...mine]);
      sb.git(['commit','-qm','my decision','--',...mine]);
    }
    expect(sb.git(['status','--porcelain']).stdout.trim(),`${label}: resume left changes`).toBe('');
    if(follow){
      const after=head(sb);
      sb.apply(follow);
      expect(Number(sb.git(['rev-list','--count',`${after}..HEAD`]).stdout.trim()),`${label}: the next write did not commit`).toBe(1);
      expect(sb.git(['log','-1','--format=%s']).stdout.trim()).toMatch(/^pitbox /);
    }
  }
  baseline(sb);
  return out;
}

function cleanCase(sb,skill,args){
  baseline(sb);
  const before=head(sb);
  const out=sb.apply(args);
  expect(ownWarning({json:out}),`${args.join(' ')} [clean]`).toBeUndefined();
  expect(Number(sb.git(['rev-list','--count',`${before}..HEAD`]).stdout.trim()),`${args.join(' ')} [clean]: commits`).toBe(1);
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  return out;
}

const describeFollow=skill=>['edit',skill,'--description',`Edited after the resume step for ${skill}.`];

it('RISK-AST2-01 a move keeps a staged SKILL.md that changed again: index identical, staged blob referenced, no commit',()=>{
  const sb=box({name:'ast2-01'});
  sb.apply(['ingest-from',sb.source('gitdraft')]);
  baseline(sb);
  dirtyCase(sb,{skill:'gitdraft',state:'staged-changed',args:['activate','gitdraft'],follow:describeFollow('gitdraft')});
},240000);

it('RISK-AST2-02 a move never commits an untracked user file in the Skill folder; git show HEAD:<file> fails',()=>{
  const sb=box({name:'ast2-02'});
  sb.apply(['ingest-from',sb.source('privdraft')]);
  baseline(sb);
  // dirtyCase checks `git show HEAD:<new place>/private-draft.md` before the user's own resume commit.
  dirtyCase(sb,{skill:'privdraft',state:'untracked',args:['activate','privdraft'],follow:describeFollow('privdraft')});
},240000);

it('RISK-AST2-04 a newly staged file that changed again: no commit failure, the warning names it, text and brief carry it',()=>{
  const sb=box({name:'ast2-04'});
  for(const name of ['newstaged','newtext','newbrief'])sb.apply(['ingest-from',sb.source(name)]);
  baseline(sb);
  dirtyCase(sb,{skill:'newstaged',state:'new-staged',args:['activate','newstaged'],follow:describeFollow('newstaged')});
  // Text mode: the warning and every resume command on its own line.
  userState(sb,sb.skillDir('newtext'),'new-staged');
  const before=head(sb);
  const ref=sb.exec(['activate','newtext']).json.data.plan_ref;
  const text=sb.exec(['activate','newtext','--yes','--expect',ref],{json:false});
  expect(text.status,text.text).toBe(0);
  expect(head(sb)).toBe(before);
  expect(text.text).toMatch(/nothing was committed/i);
  expect(text.text).toContain('/newtext/staged.md');
  const lines=text.text.split(/\r?\n/).map(line=>line.trim()).filter(line=>line.startsWith('git -C '));
  // A staged change: only the read-only git status line (plan 0.1.1, printed commands).
  expect(lines.length).toBe(1);
  expect(lines[0]).toMatch(/^git -C "[^"]+" status /);
  for(const line of lines)expect(()=>commandArgv(line)).not.toThrow();
  expect(text.text).not.toMatch(/index\.lock|could not commit/);
  baseline(sb);
  // Brief: the warning type is named.
  userState(sb,sb.skillDir('newbrief'),'new-staged');
  const briefRef=sb.exec(['activate','newbrief']).json.data.plan_ref;
  const brief=sb.exec(['activate','newbrief','--yes','--expect',briefRef,'--brief'],{json:false});
  expect(brief.status,brief.text).toBe(0);
  expect(brief.text).toContain('history-not-committed');
},240000);

// The class sweep: per command class and per state of the user's files in the Skill folder.
const STATES=['staged-changed','unstaged','untracked','new-staged'];
const CLASSES=[
  // [class, setup (returns args), file the user's state lands on, which states touch a written path]
  ['move (activate)',sb=>name=>(sb.apply(['ingest-from',sb.source(name)]),['activate',name]),'SKILL.md',STATES],
  // Not installed: an installed copy that no longer matches the edited workspace Skill is refused before any write.
  // deactivate keeps the folder in place and rewrites skill.yaml: like provenance set, only that file's state blocks.
  ['in-place (deactivate)',sb=>name=>(sb.apply(['add',sb.source(name)]),sb.apply(['activate',name]),['deactivate',name]),
    'skill.yaml',['staged-changed','unstaged']],
  ['delete (remove)',sb=>name=>(sb.apply(['add',sb.source(name)]),['remove',name]),'SKILL.md',STATES],
  ['replace (edit)',sb=>name=>(sb.addInstalled(name),['edit',name,'--description',`Edited ${name} in the sweep.`]),'SKILL.md',STATES],
  ['replace (update)',sb=>name=>{
    sb.addInstalled(name);
    return ['update',name,'--from',sb.source(name,{dir:path.join(sb.base,'newer',name),body:'Newer sandbox body.\n'}),'--force'];
  },'SKILL.md',STATES],
  // provenance set rewrites skill.yaml in place; files it does not write stay out and do not stop the commit.
  ['in-place (provenance set)',sb=>name=>(sb.addInstalled(name),['provenance','set',name,'--layer','internal','--handle','sandbox']),
    'skill.yaml',['staged-changed','unstaged']]
];

it.each(CLASSES)('RISK-AST2-01 RISK-AST2-02 RISK-AST2-04 sweep %s: own changes block the commit, clean runs commit',
  (_kind,setup,file,blocking)=>{
    const sb=box({name:'ast2-sweep'});
    const prepare=setup(sb);
    const runs=['clean',...STATES].map((state,i)=>[state,`s${i}-${state.replace(/[^a-z]/g,'')}`]);
    const args=new Map(runs.map(([,name])=>[name,prepare(name)]));
    for(const [state,name] of runs){
      if(state==='clean')cleanCase(sb,name,args.get(name));
      else dirtyCase(sb,{skill:name,state,args:args.get(name),file,blocks:blocking.includes(state)});
    }
  },600000);

it('RISK-AST2-02 with a space and a non-ASCII character in the workspace path the resume step runs in PowerShell and Git Bash',()=>{
  const sb=box({name:'ast2-unicode',unicode:true});
  sb.apply(['ingest-from',sb.source('uniskill')]);
  baseline(sb);
  const dir=sb.skillDir('uniskill');
  const user=userState(sb,dir,'untracked');
  const before=head(sb);
  const ref=sb.exec(['activate','uniskill']).json.data.plan_ref;
  const out=sb.exec(['activate','uniskill','--yes','--expect',ref]);
  expect(out.status,out.stdout).toBe(0);
  expect(head(sb)).toBe(before);
  const warning=ownWarning(out);
  expect(warning.message).toContain('private-draft.md');
  expect(warning.commands.join('\n')).toContain('ws \u00c4 b');
  const shells=process.platform==='win32'
    ?[['powershell.exe',command=>['-NoProfile','-NonInteractive','-Command',command]],
      [path.join(process.env.ProgramFiles||'C:\\Program Files','Git','bin','bash.exe'),command=>['-c',command]]]
    :[['bash',command=>['-c',command]]];
  // Every printed command runs as printed in each shell; the first (status) is read-only, so it runs in all of them.
  const [status,...rest]=warning.commands;
  for(const [shell,argv] of shells){
    const r=spawnSync(shell,argv(status),{env:sb.env,encoding:'utf8',timeout:60000});
    expect(r.status,`${shell}: ${status}: ${r.stderr}`).toBe(0);
  }
  rest.forEach((command,i)=>{
    const [shell,argv]=shells[i%shells.length];
    const r=spawnSync(shell,argv(command),{env:sb.env,encoding:'utf8',timeout:60000});
    expect(r.status,`${shell}: ${command}: ${r.stderr}`).toBe(0);
  });
  expect(sb.git(['status','--porcelain']).stdout.trim()).toBe('');
  expect(user.paths.length).toBe(1);
  const after=head(sb);
  sb.apply(describeFollow('uniskill'));
  expect(Number(sb.git(['rev-list','--count',`${after}..HEAD`]).stdout.trim())).toBe(1);
},240000);

it('RISK-AST2-01 a generated projection with a staged user change is withheld; the Skill paths still commit',()=>{
  const sb=box({name:'ast2-projection'});
  sb.apply(['ingest-from',sb.source('projskill')]);
  baseline(sb);
  const map=path.join(sb.root,'REPO_MAP.md');
  fs.appendFileSync(map,'Staged by the user.\n');
  sb.git(['add','REPO_MAP.md']);
  const before={head:head(sb),entry:sb.git(['ls-files','-s','REPO_MAP.md']).stdout};
  const out=sb.apply(['activate','projskill']);
  expect(Number(sb.git(['rev-list','--count',`${before.head}..HEAD`]).stdout.trim())).toBe(1);
  const committed=sb.git(['show','--name-only','--format=','HEAD']).stdout;
  expect(committed).toContain('/projskill/SKILL.md');
  expect(committed).not.toContain('REPO_MAP.md');
  expect(sb.git(['ls-files','-s','REPO_MAP.md']).stdout).toBe(before.entry);
  expect(leftOutNote({json:out}).message).toContain('REPO_MAP.md');
},240000);
