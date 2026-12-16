// Plan 0.1.1, automatic history, findings of the property test: an ignored file of the user in a Skill folder, a
// printed sequence for a folder Git ignores as a whole, and the registry rows of a commit.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {afterEach,expect,it} from 'vitest';
import {createSandbox,removeTree} from './helpers/sandbox.mjs';

const boxes=[];
afterEach(()=>{for(const b of boxes.splice(0))b.cleanup();});
const box=opts=>{const b=createSandbox(opts);boxes.push(b);return b;};

const head=sb=>sb.git(['rev-parse','HEAD']).stdout.trim();
const index=sb=>sb.git(['ls-files','-s']).stdout;
const rel=(sb,file)=>path.relative(sb.root,file).split(path.sep).join('/');
const baseline=sb=>{sb.git(['add','-A']);sb.git(['commit','-qm','baseline','--allow-empty']);};
const inHead=(sb,file)=>sb.git(['cat-file','-e',`HEAD:${file}`]).status===0;
const warningOf=(out,type)=>(out.json?.warnings||[]).find(w=>w.type===type);
const applyRaw=(sb,args,opts)=>{
  const ref=sb.exec(args,opts).json?.data?.plan_ref;
  return sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])],opts);
};
function validHead(sb){
  const checkout=path.join(sb.base,`validate-head-${Math.random().toString(16).slice(2)}`);
  expect(sb.git(['clone','--quiet','--no-local',sb.root,checkout],sb.base).status).toBe(0);
  try{
    const result=sb.exec(['validate'],{cwd:checkout,env:{PITBOX_ROOT:checkout}});
    expect(result.json?.ok,JSON.stringify(result.json?.errors)).toBe(true);
  }finally{removeTree(checkout);}
}
const shells=process.platform==='win32'
  ?[['powershell.exe',command=>['-NoProfile','-NonInteractive','-Command',command]],
    [path.join(process.env.ProgramFiles||'C:\\Program Files','Git','bin','bash.exe'),command=>['-c',command]]]
  :[['bash',command=>['-c',command]]];
// Runs each printed command as printed in a shell (alternating), so a sequence that does not run as printed fails.
function runPrinted(sb,commands){
  commands.forEach((command,i)=>{
    expect(command.length).toBeLessThanOrEqual(2000);
    const [shell,argv]=shells[i%shells.length];
    const r=spawnSync(shell,argv(command),{env:sb.env,encoding:'utf8',timeout:60000});
    expect(r.status,`${shell}: ${command}: ${r.stderr}`).toBe(0);
  });
}

// Ways the user keeps a file of their own out of Git inside a Skill folder.
const IGNORE_WAYS=[
  ['info/exclude at the source path',(sb,dir,file)=>{
    fs.appendFileSync(path.join(sb.root,'.git','info','exclude'),`\n${rel(sb,path.join(dir,file))}\n`);
  }],
  ['the root ignore file',(sb,_dir,file)=>{fs.appendFileSync(path.join(sb.root,'.gitignore'),`\n${file}\n`);baseline(sb);}],
  ['the Skill\'s own ignore file',(sb,dir,file)=>{fs.writeFileSync(path.join(dir,'.gitignore'),`${file}\n`);baseline(sb);}],
  ['a global excludes file',(sb,_dir,file)=>{
    const excludes=path.join(sb.base,'global-excludes');
    fs.writeFileSync(excludes,`${file}\n`);
    sb.git(['config','core.excludesFile',excludes]);
  }]
];
// Commands over a Skill folder that holds such a file.
const COMMANDS=[
  ['activate (move)',sb=>{sb.apply(['ingest-from',sb.source('alpha')]);return ['activate','alpha'];}],
  ['edit (replace)',sb=>{sb.apply(['ingest-from',sb.source('alpha')]);return ['edit','alpha','--description','Edited over a user file.'];}],
  ['update (replace)',sb=>{
    sb.apply(['ingest-from',sb.source('alpha')]);
    return ['update','alpha','--from',sb.source('alpha',{dir:path.join(sb.base,'newer','alpha'),body:'Newer.\n'}),'--force'];
  }],
  ['remove (delete)',sb=>{sb.apply(['ingest-from',sb.source('alpha')]);return ['remove','alpha'];}]
];
const CASES=IGNORE_WAYS.flatMap(([way,ignore])=>COMMANDS.map(([command,setup])=>[`${command}, ${way}`,ignore,setup]));

it.each(CASES)('F1P-03 a file the user keeps out of Git in a Skill folder is never committed by Pitbox: %s',(_label,ignore,setup)=>{
  const sb=box({name:'f1p03'});
  const args=setup(sb);
  baseline(sb);
  const dir=sb.skillDir('alpha'),file='ignored-1.local';
  fs.writeFileSync(path.join(dir,file),'THE USER\'S OWN BYTES\n');
  ignore(sb,dir,file);
  const before={head:head(sb),index:index(sb)};
  const out=applyRaw(sb,args);
  expect(out.status,out.stdout.slice(0,500)).toBe(0);
  expect(head(sb),'HEAD moved').toBe(before.head);
  expect(index(sb),'the real index changed').toBe(before.index);
  const now=sb.skillDir('alpha'),named=now?`${rel(sb,now)}/${file}`:`${rel(sb,dir)}/${file}`;
  if(now)expect(inHead(sb,named)).toBe(false);
  const warning=warningOf(out,'history-not-committed');
  expect(warning,JSON.stringify(out.json.warnings)).toBeTruthy();
  expect(warning.message).toContain(named);
  // The bytes are on disk or in the backup the output names.
  const backups=(out.json.data?.restore||[]).map(step=>step.backup).filter(Boolean).map(b=>path.resolve(sb.root,b));
  const kept=[now,...backups].filter(Boolean).some(where=>fs.existsSync(where)&&fs.readdirSync(where,{recursive:true})
    .some(name=>String(name).endsWith(file)));
  expect(kept,'the user\'s bytes are gone').toBe(true);
  // A file still on disk gets an exact git add -f in the step; one the command replaced is only in the backup.
  const onDisk=fs.existsSync(path.join(sb.root,...named.split('/')));
  if(now&&warning.commands.some(command=>/ commit /.test(command))){
    expect(warning.commands.some(command=>/ add -f /.test(command)&&command.includes(named))).toBe(onDisk);
    runPrinted(sb,warning.commands);
    expect(inHead(sb,named)).toBe(onDisk);
    validHead(sb);
  }
},300000);

it('F1P-05 a Skill folder Git ignores as a whole: the printed sequence runs as printed and HEAD validates',()=>{
  const sb=box({name:'f1p05'});
  sb.apply(['ingest-from',sb.source('tmpl')]);
  fs.appendFileSync(path.join(sb.root,'.gitignore'),'\nhidden/\n');
  baseline(sb);
  // A hand-made Skill the user keeps out of Git as a whole.
  const dir=path.join(sb.root,'skills','inbox','knowledge','hidden');
  fs.cpSync(sb.skillDir('tmpl'),dir,{recursive:true});
  for(const file of ['SKILL.md','skill.yaml']){
    const target=path.join(dir,file);
    fs.writeFileSync(target,fs.readFileSync(target,'utf8').replace(/^(\s*name:\s*)tmpl$/m,'$1hidden'));
  }
  const before=head(sb);
  const out=applyRaw(sb,['activate','hidden']);
  expect(out.status,out.stdout.slice(0,500)).toBe(0);
  expect(head(sb)).toBe(before);
  const warning=warningOf(out,'history-not-committed');
  expect(warning.commands.some(command=>/ commit /.test(command)),JSON.stringify(warning)).toBe(true);
  runPrinted(sb,warning.commands);
  expect(inHead(sb,`${rel(sb,sb.skillDir('hidden'))}/skill.yaml`)).toBe(true);
  validHead(sb);
},300000);

