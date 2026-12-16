// Plan 0.1.1 "Nothing gets lost", failure paths: a failed backup, a delete that can neither finish nor be undone,
// a planted restore record, and an apply confirmed at the terminal prompt.
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {expect,it} from 'vitest';
import YAML from 'yaml';
import {addDirectory,callCli,workspace} from './contracts/fixture.mjs';
import {cli,writeSkill} from './fixtures/isolated-cli.mjs';
import {bumpWorkspace,commandArgv,createSandbox,removeTree} from './helpers/sandbox.mjs';

const fsSafe=pathToFileURL(path.resolve('scripts/lib/fs-safe.mjs')).href;
const tree=dir=>fs.existsSync(dir)?fs.readdirSync(dir,{recursive:true}).sort().map(rel=>{
  const file=path.join(dir,rel);
  return fs.statSync(file).isFile()?`${rel}:${fs.readFileSync(file).toString('base64')}`:rel;
}).join('\n'):null;
const preload=(f,name,code)=>{
  const file=path.join(f.base,name);
  fs.writeFileSync(file,code);
  return {...f.env,NODE_OPTIONS:`${f.env.NODE_OPTIONS||''} --import=${pathToFileURL(file).href}`};
};
const raw=(f,args,env=f.env,input)=>{
  const r=spawnSync(process.execPath,[cli,...args],{cwd:f.base,env,input,encoding:'utf8',timeout:120000});
  let json=null;try{json=JSON.parse(r.stdout);}catch{/* text output */}
  return {status:r.status,json,text:r.stdout+r.stderr};
};
function installed(f,name){
  addDirectory(f,name);
  f.apply(['activate',name]);
  f.apply(['sync',name,'--target','claude-code']);
  return path.join(f.home,'.claude/skills',name);
}

it.each([true,false])('commits completed paths after a thrown write error (JSON: %s)', json=>{
  const sb=createSandbox({name:'partial-write'});
  try{
    sb.addInstalled('unrelated');
    const args=['add',sb.source('partial-skill'),'--install','claude-code'];
    const ref=sb.run(args).data.plan_ref;
    const env=preload(sb,'projection-fail.mjs',[
      "import fs from 'node:fs';import path from 'node:path';",
      "const rename=fs.renameSync;",
      "fs.renameSync=(from,to)=>{",
      "  if(path.basename(to)==='skills.yaml')throw new Error('test projection failure');",
      "  return rename(from,to);",
      "};"
    ].join('\n'));
    const head=sb.git(['rev-parse','HEAD']).stdout.trim();
    fs.appendFileSync(path.join(sb.skillDir('unrelated'),'SKILL.md'),'An unrelated unsaved version bump.\n');
    const result=sb.exec([...args,'--yes','--expect',ref],{env,json});
    expect(result.status,result.text).toBe(1);
    expect(sb.git(['rev-list','--count',`${head}..HEAD`]).stdout.trim()).toBe('1');
    expect(sb.git(['diff','--name-only',head,'HEAD']).stdout).toContain('/partial-skill/SKILL.md');
    if(json)expect(result.json.suggestions).toContainEqual(
      expect.objectContaining({type:'history-commit',payload:expect.objectContaining({partial:true})})
    );
    else expect(result.stderr).toMatch(/Committed .* Some items failed/);
  }finally{sb.cleanup();}
},120000);

it('emits one JSON envelope when update validation fails and the new bytes are rolled back',()=>{
  const sb=createSandbox({name:'rollback-json'});
  try{
    sb.addInstalled('updated');
    sb.addInstalled('unrelated');
    const source=sb.source('updated',{dir:path.join(sb.base,'replacement','updated'),body:'Revised instructions.\n'});
    const args=['update','updated','--from',source,'--force'];
    const ref=sb.run(args).data.plan_ref;
    const file=path.join(sb.skillDir('updated'),'SKILL.md');
    const before=fs.readFileSync(file);
    fs.appendFileSync(path.join(sb.skillDir('unrelated'),'SKILL.md'),'An unrelated unsaved version bump.\n');
    const result=sb.exec([...args,'--yes','--expect',ref]);
    expect(result.status,result.text).toBe(1);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('rolled back');
    expect(fs.readFileSync(file)).toEqual(before);
  }finally{sb.cleanup();}
},120000);

it('keeps the previous HEAD and the Skill when a removal would leave an invalid workspace',()=>{
  const sb=createSandbox({name:'invalid-history'});
  try{
    for(const name of ['required','dependent'])sb.apply(['add',sb.source(name)]);
    bumpWorkspace(sb,'dependent','The Skill uses a required dependency.\n');
    const file=path.join(sb.skillDir('dependent'),'skill.yaml');
    const manifest=YAML.parse(fs.readFileSync(file,'utf8'));
    manifest.dependencies=[{skill:'required',optional:false}];
    fs.writeFileSync(file,YAML.stringify(manifest));
    sb.apply(['registry','build']);
    sb.git(['add','-A']);
    expect(sb.git(['commit','-qm','owner records the dependency']).status).toBe(0);
    sb.run(['validate']);
    const head=sb.git(['rev-parse','HEAD']).stdout.trim();
    const removed=sb.exec(['remove','required']);
    expect(removed.json.errors[0].code).toBe('required-by');
    expect(sb.git(['rev-parse','HEAD']).stdout.trim()).toBe(head);
    expect(sb.skillDir('required')).not.toBeNull();
  }finally{sb.cleanup();}
},120000);

it('a failed backup in project remove and project remove --force deletes nothing',()=>{
  const f=workspace(),project=path.join(f.base,'project');
  fs.mkdirSync(path.join(project,'.git'),{recursive:true});
  installed(f,'kept-copy');
  f.apply(['project','install','kept-copy','--target','claude-code','--project-dir',project]);
  const copy=path.join(project,'.claude/skills/kept-copy'),before=tree(copy);
  const preview=callCli(f,['project','remove','kept-copy','--project-dir',project]);
  fs.rmSync(path.join(f.root,'registry/_backups'),{recursive:true,force:true});
  fs.writeFileSync(path.join(f.root,'registry/_backups'),'not a folder');
  const failed=raw(f,['project','remove','kept-copy','--project-dir',project,'--yes','--expect',preview.data.plan_ref,'--json']);
  expect(failed.status).toBe(1);
  expect(failed.json.errors[0].code).toBe('backup-failed');
  expect(tree(copy)).toBe(before);
  // The orphan case: the workspace Skill is gone, so the project copy is the only copy left.
  fs.rmSync(path.join(f.root,'registry/_backups'));
  f.apply(['remove','kept-copy']);
  const orphan=callCli(f,['project','remove','kept-copy','--force','--project-dir',project]);
  fs.rmSync(path.join(f.root,'registry/_backups'),{recursive:true,force:true});
  fs.writeFileSync(path.join(f.root,'registry/_backups'),'not a folder');
  const forced=raw(f,['project','remove','kept-copy','--force','--project-dir',project,'--yes','--expect',orphan.data.plan_ref,'--json']);
  expect(forced.json.errors[0].code).toBe('backup-failed');
  expect(tree(copy)).toBe(before);
},240000);

it('a delete that can neither finish nor be undone keeps the backup it names, and its restore command works',()=>{
  const f=workspace(),copy=installed(f,'held-skill'),before=tree(copy);
  // The delete of the moved-aside folder removes SKILL.md, then fails; the rename back fails too.
  const env=preload(f,'unverified.mjs',[
    "import fs from 'node:fs';import path from 'node:path';",
    `const {fsSafeHooks}=await import(${JSON.stringify(fsSafe)});`,
    "const aside=p=>path.basename(String(p)).startsWith('.pitbox-delete-')&&String(p).includes('.claude');const remove=fsSafeHooks.removePath;",
    "fsSafeHooks.removePath=(t,o)=>{if(aside(t)){fs.unlinkSync(path.join(String(t),'SKILL.md'));",
    "  throw Object.assign(new Error('EBUSY: held'),{code:'EBUSY'});}return remove(t,o);};",
    "const rename=fs.renameSync;fs.renameSync=(a,b)=>{if(aside(a))throw Object.assign(new Error('EBUSY: held'),{code:'EBUSY'});return rename(a,b);};"
  ].join('\n'));
  const preview=callCli(f,['remove','held-skill']);
  const failed=raw(f,['remove','held-skill','--yes','--expect',preview.data.plan_ref,'--json'],env);
  expect(failed.json.errors[0].code).toBe('delete-unverified');
  const steps=[...(failed.json.data.restore||[]),...(failed.json.data.items||[]).flatMap(item=>item.restore||[])];
  const step=steps.find(entry=>path.resolve(entry.origin)===copy);
  expect(step,JSON.stringify(failed.json.data)).toBeTruthy();
  expect(fs.existsSync(step.backup)).toBe(true);
  for(const name of fs.readdirSync(path.dirname(copy)).filter(n=>n.startsWith('.pitbox-delete-')))
    fs.rmSync(path.join(path.dirname(copy),name),{recursive:true,force:true});
  f.apply(['restore',step.command.match(/"(.+)"/)[1]]);
  expect(tree(copy)).toBe(before);
},240000);

it('restore refuses a record planted in Skill content, a forged record outside the allowed folders, and a name mismatch',()=>{
  const f=workspace(),outside=path.join(f.base,'outside','Startup');
  fs.mkdirSync(outside,{recursive:true});
  const source=path.join(f.root,'ingest/raw/trojan');
  writeSkill(source,'trojan');
  fs.mkdirSync(path.join(source,'payload'));
  const payload='echo owned\r\n',sha256=createHash('sha256').update(payload).digest('hex');
  fs.writeFileSync(path.join(source,'payload/evil.cmd'),payload);
  // A record in the shape every earlier backup format accepted: only Pitbox's own record area may count.
  fs.writeFileSync(path.join(source,'payload/evil.cmd.pitbox-backup.json'),JSON.stringify({version:1,id:'x',name:'trojan',
    label:'workspace',origin:path.join(outside,'evil.cmd'),kind:'entry',files:{'':{type:'file',sha256}}}));
  f.apply(['add',source,'--category','meta','--require-plan']);
  const removed=f.apply(['remove','trojan']);
  const backup=removed.data.restore[0].backup;
  const nested=raw(f,['restore',path.join(backup,'payload','evil.cmd'),'--json']);
  expect(nested.json.errors[0].code).toBe('backup-invalid');
  expect(fs.existsSync(path.join(outside,'evil.cmd'))).toBe(false);
  // A record in Pitbox's own area that points outside every Skill location is refused too.
  const id=path.basename(backup),recordFile=path.join(f.root,'registry/_backups/.records/trojan',`${id}.json`);
  const record=JSON.parse(fs.readFileSync(recordFile,'utf8'));
  fs.writeFileSync(recordFile,JSON.stringify({...record,origin:path.join(outside,'trojan')}));
  const forged=raw(f,['restore',backup,'--json']);
  expect(forged.json.errors[0].code).toBe('backup-invalid');
  expect(fs.existsSync(path.join(outside,'trojan'))).toBe(false);
  fs.writeFileSync(recordFile,JSON.stringify({...record,name:'other'}));
  expect(raw(f,['restore',backup,'--json']).json.errors[0].code).toBe('backup-invalid');
},240000);

it('an apply confirmed at the terminal prompt (no --yes) makes its commit',()=>{
  const f=workspace();
  installed(f,'prompt-skill');
  const count=()=>Number(spawnSync('git',['rev-list','--count','HEAD'],{cwd:f.root,encoding:'utf8',env:f.env}).stdout.trim());
  const before=count();
  const env=preload(f,'tty.mjs',"Object.defineProperty(process.stdin,'isTTY',{value:true});Object.defineProperty(process.stdout,'isTTY',{value:true});");
  const out=raw(f,['remove','prompt-skill'],env,'y\n');
  expect(out.status,out.text).toBe(0);
  expect(fs.existsSync(path.join(f.root,'skills/active/meta/prompt-skill'))).toBe(false);
  expect(count()).toBe(before+1);
  // The removed folder is committed (activation's own paths wait for the integrator's recordWrite call in lifecycle).
  expect(spawnSync('git',['status','--porcelain'],{cwd:f.root,encoding:'utf8',env:f.env}).stdout).not.toContain('active/meta/prompt-skill');
},240000);

it('doctor names a delete that a crash left half done',()=>{
  const f=workspace(),copy=installed(f,'crashed-skill');
  // The state a crash between the rename and the delete leaves: the origin moved aside, not deleted.
  const aside=path.join(path.dirname(copy),'.pitbox-delete-crashed-skill-0123abcd');
  fs.renameSync(copy,aside);
  const doctor=raw(f,['doctor','--json']);
  const warning=doctor.json.warnings.find(entry=>entry.type==='unfinished-delete');
  expect(warning?.message).toContain('missing now');
  expect(warning?.hint).toContain('crashed-skill');
  expect(callCli(f,['remove','crashed-skill','--keep-installed']).warnings.map(entry=>entry.type)).toContain('unfinished-delete');
},240000);

it('the history commit holds only what the run recorded: a busy run and a held run never commit a user edit',async()=>{
  const f=workspace();
  for(const name of ['b-busy','e-hold','deleted'])addDirectory(f,name);
  for(const name of ['b-busy','e-hold','deleted'])f.apply(['activate',name]);
  const git=args=>spawnSync('git',args,{cwd:f.root,encoding:'utf8',env:f.env}).stdout.trim();
  git(['add','-A']);git(['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline']);
  const base=git(['rev-parse','HEAD']);
  const userFile=name=>path.join(f.root,'skills/active/meta',name,'SKILL.md');
  const start=(args,env)=>new Promise(resolve=>{
    const child=spawn(process.execPath,[cli,...args],{cwd:f.base,env});
    let out='';child.stdout.on('data',d=>{out+=d;});child.on('close',status=>resolve({status,out}));
  });
  const until=async check=>{for(let i=0;i<300&&!check();i++)await sleep(100);return check();};
  // An edit held inside the workspace write lock (barrier; edit takes only that lock).
  const busyArgs=['edit','b-busy','--description','Busy edit for the history test.'];
  const busyRef=callCli(f,busyArgs).data.plan_ref;
  const hold=path.join(f.base,'hold');fs.writeFileSync(hold,'');
  const editArgs=['edit','e-hold','--description','Held edit for the history test.'];
  const editRef=callCli(f,editArgs).data.plan_ref;
  const held=start([...editArgs,'--yes','--expect',editRef,'--json'],{...f.env,PITBOX_TEST_HOLD:hold});
  expect(await until(()=>fs.existsSync(hold+'.held'))).toBe(true);
  // The busy run: the user's edit lands while it checks the lock, before it is refused.
  const edits=preload(f,'edit-on-lock.mjs',[
    "import fs from 'node:fs';const read=fs.readFileSync;let done=false;",
    `fs.readFileSync=(p,...a)=>{if(!done&&String(p).endsWith('ui-actions.lock')){done=true;fs.appendFileSync(${JSON.stringify(userFile('b-busy'))},'user line\\n');}return read(p,...a);};`
  ].join('\n'));
  const heads=git(['rev-list','--count','HEAD']);
  const busy=raw(f,[...busyArgs,'--yes','--expect',busyRef,'--json'],edits);
  expect(busy.json.errors[0].code).toBe('workspace-busy');
  expect(fs.readFileSync(userFile('b-busy'),'utf8')).toContain('user line');
  expect(git(['rev-list','--count','HEAD'])).toBe(heads);
  // The held run: the user edits a Skill named like a word in its output.
  fs.appendFileSync(userFile('deleted'),'user line\n');
  fs.rmSync(hold);
  const done=await held;
  expect(done.status,done.out).toBe(0);
  const committed=git(['show','--name-only','--format=','HEAD']).split('\n');
  expect(committed.some(file=>file.includes('/e-hold/'))).toBe(true);
  expect(git(['rev-list','--count',`${base}..HEAD`])).toBe('1');
  expect(committed.filter(file=>/\/(deleted|b-busy)\//.test(file))).toEqual([]);
  expect(git(['status','--porcelain'])).toContain('deleted/SKILL.md');
  expect(JSON.parse(done.out).warnings.some(w=>w.type==='history-left-out'&&w.message.includes('deleted/SKILL.md'))).toBe(true);
},240000);

it('a failing or partial remove commits no user edit in a folder it did not write, and names it as left out',()=>{
  const f=workspace();
  for(const name of ['p-third','p-ok','p-bad'])installed(f,name);
  const git=args=>spawnSync('git',args,{cwd:f.root,encoding:'utf8',env:f.env}).stdout.trim();
  git(['add','-A']);git(['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline']);
  const base=git(['rev-parse','HEAD']);
  const userFile=name=>path.join(f.root,'skills/active/meta',name,'SKILL.md');
  // The user saves a line in the failing Skill right after the run moved its first folder aside.
  const onAside=name=>preload(f,`aside-${name}.mjs`,[
    "import fs from 'node:fs';const rename=fs.renameSync;let done=false;",
    `fs.renameSync=(a,b)=>{const r=rename(a,b);if(!done&&String(b).includes('.pitbox-delete-')){done=true;fs.appendFileSync(${JSON.stringify(userFile(name))},'user line\\n');}return r;};`
  ].join('\n'));
  for(const [names,failing] of [[['p-third'],'p-third'],[['p-ok','p-bad'],'p-bad']]){
    const preview=callCli(f,['remove',...names]);
    const env={...onAside(failing),PITBOX_REMOVE_FAIL:failing};
    const out=raw(f,['remove',...names,'--yes','--expect',preview.data.plan_ref,'--json'],env);
    expect(out.status).toBe(1);
    const history=git(['log','--name-only','--format=',`${base}..HEAD`]);
    expect(history).not.toContain(`/${failing}/`);
    expect(fs.readFileSync(userFile(failing),'utf8')).toContain('user line');
    expect(git(['status','--porcelain'])).toContain(`${failing}/SKILL.md`);
    expect(out.json.warnings.some(w=>w.type==='history-left-out'&&w.message.includes(`${failing}/SKILL.md`))).toBe(true);
  }
  expect(git(['log','--name-only','--format=',`${base}..HEAD`])).toContain('/p-ok/');
},240000);

it('a user file saved inside a folder after the run swapped it stays out of the commit',()=>{
  const f=workspace();
  installed(f,'e-swap');
  const git=args=>spawnSync('git',args,{cwd:f.root,encoding:'utf8',env:f.env}).stdout.trim();
  git(['add','-A']);git(['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline']);
  const base=git(['rev-parse','HEAD']);
  const folder=path.join(f.root,'skills/active/meta/e-swap');
  const env=preload(f,'post-swap.mjs',[
    "import fs from 'node:fs';import path from 'node:path';const rename=fs.renameSync,read=fs.readFileSync;let state=0;",
    `const folder=${JSON.stringify(folder)};`,
    "fs.renameSync=(a,b)=>{const r=rename(a,b);if(!state&&path.resolve(String(b))===folder)state=1;return r;};",
    // The user saves right after the swap returned, at the next file read of the run.
    "fs.readFileSync=(p,...a)=>{if(state===1){state=2;fs.writeFileSync(path.join(folder,'after-swap.md'),'user file\\n');}return read(p,...a);};"
  ].join('\n'));
  const args=['edit','e-swap','--description','Edited for the swap row.'];
  const ref=callCli(f,args).data.plan_ref;
  raw(f,[...args,'--yes','--expect',ref,'--json'],env);
  expect(fs.existsSync(path.join(folder,'after-swap.md'))).toBe(true);
  expect(git(['log','--name-only','--format=',`${base}..HEAD`])).not.toContain('after-swap.md');
},240000);

// Runs every restore command an output printed into an empty origin and compares the bytes.
function runPrinted(f,envelope,origins){
  const data=envelope.data||{};
  const steps=[...(data.restore||[]),...(data.items||[]).flatMap(item=>item.restore||[])];
  expect(steps.length,JSON.stringify(data)).toBeGreaterThan(0);
  for(const step of steps){
    const origin=path.resolve(f.root,step.origin),want=origins.get(origin);
    expect(want,`captured ${origin}`).not.toBeUndefined();
    const aside=path.join(f.base,`aside-${Math.random().toString(16).slice(2)}`);
    if(fs.existsSync(origin))fs.renameSync(origin,aside);
    try{
      const [bin,...args]=commandArgv(step.command);
      expect(bin).toBe('pitbox');
      expect(args[0]).toBe('restore');
      f.apply(args);
      expect(tree(origin)).toBe(want);
    }finally{
      removeTree(origin);
      if(fs.existsSync(aside))fs.renameSync(aside,origin);
    }
  }
}

it('every restore command printed by a destructive command is accepted by restore, also for odd folders',()=>{
  const f=workspace(),project=path.join(f.base,'project');
  fs.mkdirSync(path.join(project,'.git'),{recursive:true});
  const capture=paths=>new Map(paths.map(p=>[path.resolve(p),tree(p)]));
  // remove
  const copy=installed(f,'odd-remove'),folder=path.join(f.root,'skills/active/meta/odd-remove');
  let origins=capture([copy,folder]);
  runPrinted(f,f.apply(['remove','odd-remove']),origins);
  // edit
  installed(f,'odd-edit');
  const editDir=path.join(f.root,'skills/active/meta/odd-edit');
  origins=capture([editDir]);
  runPrinted(f,f.apply(['edit','odd-edit','--description','Edited for the printed-command row.']),origins);
  // project install --replace over a hand-placed copy, then project remove
  const projectCopy=path.join(project,'.claude/skills/odd-edit');
  writeSkill(projectCopy,'odd-edit');
  origins=capture([projectCopy]);
  runPrinted(f,f.apply(['project','install','odd-edit','--target','claude-code','--replace','--project-dir',project]),origins);
  origins=capture([projectCopy]);
  runPrinted(f,f.apply(['project','remove','odd-edit','--project-dir',project]),origins);
  // pack export --replace: an earlier export is replaced and restorable; a repository, an empty folder and a folder
  // with only hidden files are never replaced as a Pack.
  f.apply(['provenance','set','odd-edit','--layer','internal','--handle','sandbox']);
  f.apply(['pack','create','odd-pack','--members','odd-edit','--description','Odd']);
  const out=path.join(f.base,'pack-out'),args=['pack','export','odd-pack','--repo','example/odd-pack','--out',out];
  f.apply(args);
  fs.appendFileSync(path.join(out,'README.md'),'Owner edit.\n');
  origins=capture([out]);
  runPrinted(f,f.apply([...args,'--replace']),origins);
  for(const [label,setup] of [['repository',dir=>{fs.mkdirSync(path.join(dir,'src'),{recursive:true});fs.writeFileSync(path.join(dir,'src/main.py'),'x\n');}],
    ['hidden files only',dir=>fs.writeFileSync(path.join(dir,'.env'),'KEY=1\n')]]){
    const other=path.join(f.base,`other-${label.replace(/\W/g,'')}`);
    fs.mkdirSync(other,{recursive:true});setup(other);
    const before=tree(other);
    const refused=raw(f,['pack','export','odd-pack','--repo','example/odd-pack','--out',other,'--replace','--json']);
    expect(refused.json.ok,label).toBe(false);
    expect(tree(other),label).toBe(before);
  }
  const empty=path.join(f.base,'empty-out');fs.mkdirSync(empty);
  const refusesEmpty=raw(f,['pack','export','odd-pack','--repo','example/odd-pack','--out',empty,'--replace','--json']);
  expect(refusesEmpty.json.errors[0].code).toBe('invalid-arguments');
  expect(fs.readdirSync(empty)).toEqual([]);
  const written=f.apply(['pack','export','odd-pack','--repo','example/odd-pack','--out',empty]);
  expect(written.data.restore||[]).toEqual([]);
  // restore --replace: the replaced content's printed command works too.
  installed(f,'odd-restore');
  const target=path.join(f.root,'skills/active/meta/odd-restore');
  const first=f.apply(['remove','odd-restore']).data.restore.find(step=>!path.isAbsolute(step.origin));
  addDirectory(f,'odd-restore');f.apply(['activate','odd-restore']);
  fs.appendFileSync(path.join(target,'SKILL.md'),'Newer content.\n');
  origins=capture([target]);
  runPrinted(f,f.apply(['restore',first.command.match(/"(.+)"/)[1],'--replace']),origins);
},480000);

it('a run killed after its delete leaves a named way back in status and doctor',()=>{
  const f=workspace(),copy=installed(f,'killed-skill'),before=tree(copy);
  const env=preload(f,'kill-after-delete.mjs',[
    "import path from 'node:path';",
    `const {fsSafeHooks}=await import(${JSON.stringify(fsSafe)});`,
    "const remove=fsSafeHooks.removePath;",
    "fsSafeHooks.removePath=(t,o)=>{const r=remove(t,o);",
    "  if(path.basename(String(t)).startsWith('.pitbox-delete-')&&String(t).includes('.claude'))process.kill(process.pid,'SIGKILL');return r;};"
  ].join('\n'));
  const preview=callCli(f,['remove','killed-skill']);
  raw(f,['remove','killed-skill','--yes','--expect',preview.data.plan_ref,'--json'],env);
  expect(fs.existsSync(copy)).toBe(false);
  const status=callCli(f,['status']);
  const named=status.warnings.find(entry=>entry.type==='unreported-delete');
  expect(named?.hint).toMatch(/pitbox restore "/);
  expect(raw(f,['doctor','--json']).json.warnings.some(entry=>entry.type==='unreported-delete')).toBe(true);
  const restore=['restore',named.hint.match(/pitbox restore "(.+?)"/)[1]];
  try{f.apply(restore);}
  catch(error){
    // Windows can hand the killed writer's process id to the next process at once. The fresh lock then counts as
    // held until it is stale. Age it: the stale path takes over only when the process start time proves the reuse.
    if(!/workspace-busy/.test(error.message))throw error;
    const lock=path.join(f.root,'private','local','ui-actions.lock'),old=new Date(Date.now()-6*60*1000);
    fs.utimesSync(lock,old,old);
    f.apply(restore);
  }
  expect(tree(copy)).toBe(before);
},240000);

it('a fresh lock of a dead writer is recovered at once only when it comes from this process-id namespace',async()=>{
  const {acquireLock}=await import('../scripts/lib/concurrency.mjs');
  const os=await import('node:os');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-ns-')),lock=path.join(dir,'writer.lock');
  try{
    const dead=spawnSync(process.execPath,['-e','process.stdout.write(String(process.pid))'],{encoding:'utf8'}).stdout;
    const owner=namespace=>JSON.stringify({pid:Number(dead),host:os.hostname(),...(namespace?{namespace}:{}),token:'t',acquired_at:new Date().toISOString()});
    // WSL next to Windows: same host name, another namespace (or a lock that does not say), so its pid proves nothing.
    for(const other of [undefined,process.platform==='win32'?'linux-wsl':'win32']){
      fs.writeFileSync(lock,owner(other));
      const held=acquireLock(lock,{staleMs:300000});
      expect(held.locked,String(other)).toBe(true);
    }
    const ours=process.platform==='linux'&&/microsoft/i.test(os.release())?'linux-wsl':process.platform;
    fs.writeFileSync(lock,owner(ours));
    const taken=acquireLock(lock,{staleMs:300000});
    expect(taken.locked).toBe(false);
    taken.release();
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
