import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {createSandbox} from './helpers/sandbox.mjs';

const boxes=[];
afterEach(()=>{for(const sb of boxes.splice(0))sb.cleanup();});
function box(options={}){
  const sb=createSandbox({name:'history boundary',unicode:true,...options});
  boxes.push(sb);
  return sb;
}
function git(sb,args){
  const result=sb.git(['-C',sb.root,...args],sb.base);
  expect(result.status,result.stderr).toBe(0);
  return result.stdout.trim();
}
const rel=(sb,file)=>path.relative(sb.root,file).split(path.sep).join('/');
const index=sb=>fs.readFileSync(path.join(sb.root,'.git','index'));
const head=sb=>git(sb,['rev-parse','HEAD']);
const note=(out,type)=>out.json?.warnings.find(w=>w.type===type);
function strings(value){
  if(typeof value==='string')return [value];
  return value&&typeof value==='object'?Object.values(value).flatMap(strings):[];
}
function commands(out,safe=false){
  const prose=out.json?[...strings(out.json),out.stderr]:[out.text];
  const scoped=[...new Set(prose.flatMap(line=>[...line.matchAll(/git -C "[^"]+" [^\r\n]+/g)].map(match=>match[0])))];
  const readOnly=new Set(['status','diff','show','config']);
  const verbs=scoped.map(command=>command.match(/^git -C "[^"]+" (\S+)/)?.[1]);
  expect(verbs.filter(verb=>!readOnly.has(verb))).toEqual(safe?verbs.filter(verb=>verb==='add'||verb==='commit'):[]);
  for(const line of prose){
    const bare=line.replace(/git -C "[^"]+" \S+/g,'');
    expect(bare).not.toMatch(/\bgit (?:add|commit|restore|reset|rebase|switch|checkout|update-index|update-ref)\s/);
  }
  return scoped;
}
function apply(sb,args,json=true){
  const preview=sb.run(args);
  const ref=preview.data?.plan_ref;
  const out=sb.exec([...args,'--yes',...(ref?['--expect',ref]:[])],{json});
  expect(out.status,out.text).toBe(0);
  return out;
}
const stageSkill=(sb,name='alpha')=>sb.apply(['add',sb.source(name)]);
const gitBash=process.platform==='win32'?path.join(process.env.ProgramFiles,'Git','bin','bash.exe'):'bash';
function runPrinted(sb,list,powershell=false){
  return list.map(command=>{
    const [bin,args]=powershell?['powershell.exe',['-NoProfile','-NonInteractive','-Command',`${command}; exit $LASTEXITCODE`]]
      :[gitBash,['--noprofile','--norc','-c',command]];
    const r=spawnSync(bin,args,{cwd:sb.base,env:sb.env,encoding:'utf8',timeout:60000});
    expect(r.status,`${command}: ${r.stderr}`).toBe(0);
    return r.stdout;
  });
}

const actions=[
  ['move',()=>['activate','alpha']],
  ['delete',()=>['remove','alpha']],
  ['replace',sb=>['update','alpha','--from',sb.source('alpha',{
    dir:path.join(sb.base,'replacement','alpha'),body:'Replacement body.\n'
  }),'--force']],
  ['in place',()=>['deactivate','alpha']]
];
const hiddenCases=['assume-unchanged','skip-worktree'].flatMap(bit=>actions.map(([label,action])=>[bit,label,action]));
it.each(hiddenCases)('AST3-01 checks %s bytes before a %s write', (bit,label,action)=>{
  const sb=box();
  stageSkill(sb);
  if(label==='in place')sb.apply(['activate','alpha']);
  const args=action(sb),dir=sb.skillDir('alpha');
  const hidden=label==='in place'?path.join(dir,'skill.yaml'):path.join(dir,'notes','lf.md');
  const original=rel(sb,hidden);
  git(sb,['update-index',`--${bit}`,original]);
  fs.appendFileSync(hidden,'\n# owner draft under an index bit\n');
  expect(git(sb,['status','--porcelain'])).toBe('');
  const before=head(sb),saved=index(sb);
  const json=bit==='assume-unchanged';
  const out=apply(sb,args,json);
  expect(out.text).toContain(bit);
  expect(out.text).toContain(label==='move'?original.replace('/inbox/','/active/'):original);
  commands(out);
  expect(head(sb)).toBe(before);
  expect(index(sb)).toEqual(saved);
  git(sb,['update-index',`--no-${bit}`,original]);
  stageSkill(sb,'recovery');
  expect(head(sb)).not.toBe(before);
},120000);

it.each(['assume-unchanged','skip-worktree'])('AST3-01 a clean %s entry allows a commit',bit=>{
  const sb=box();
  stageSkill(sb);
  const file=rel(sb,path.join(sb.skillDir('alpha'),'notes','lf.md'));
  git(sb,['update-index',`--${bit}`,file]);
  const before=head(sb);
  const out=apply(sb,['activate','alpha']);
  commands(out);
  expect(head(sb)).not.toBe(before);
},120000);

it('AST3-01 an absent skip-worktree entry in a sparse Skill prevents a partial move commit',()=>{
  const sb=box();
  stageSkill(sb);
  const noteFile=rel(sb,path.join(sb.skillDir('alpha'),'notes','lf.md'));
  git(sb,['sparse-checkout','set','--no-cone','/*',`!/${noteFile}`]);
  expect(fs.existsSync(path.join(sb.root,noteFile))).toBe(false);
  expect(git(sb,['ls-files','-v','--',noteFile])).toBe(`S ${noteFile}`);
  const before=head(sb),saved=index(sb);
  const out=apply(sb,['activate','alpha']);
  expect(note(out,'history-not-committed').message).toContain(`${noteFile} (skip-worktree)`);
  commands(out);
  expect(head(sb)).toBe(before);
  expect(index(sb)).toEqual(saved);
},120000);

it.each([true,false])('AST3-02 the staged registry stays reachable (JSON: %s)',json=>{
  const sb=box();
  stageSkill(sb);
  const registry='registry/skills.yaml',draft='# local registry draft in the index';
  fs.appendFileSync(path.join(sb.root,registry),`\n${draft}\n`);
  git(sb,['add',registry]);
  const staged=git(sb,['rev-parse',`:${registry}`]);
  const out=apply(sb,['activate','alpha'],json);
  expect(out.text).toContain('rewritten');
  expect(out.text).toContain('redirect it into a file to keep it');
  expect(fs.readFileSync(path.join(sb.root,registry),'utf8')).not.toContain(draft);
  const printed=commands(out);
  expect(printed).toHaveLength(2);
  for(const body of runPrinted(sb,printed))expect(body).toContain(draft);
  expect(git(sb,['rev-parse',`:${registry}`])).toBe(staged);
  expect(git(sb,['fsck','--unreachable','--no-reflogs'])).not.toContain(staged);
},120000);

it('AST3-03 read-only hints name a foreign Skill and leave its bytes outside history',()=>{
  const sb=box();
  stageSkill(sb,'first');
  const file=path.join(sb.skillDir('first'),'personal.md');
  fs.writeFileSync(file,'An uncommitted note in the first Skill.\n');
  const out=apply(sb,['add',sb.source('second')]);
  const warning=note(out,'history-left-out');
  expect(warning.message).toContain(rel(sb,file));
  expect(warning.message).toContain('registry');
  const printed=commands(out);
  expect(printed.some(line=>line.includes(' status '))).toBe(true);
  runPrinted(sb,printed);
  expect(sb.git(['cat-file','-e',`HEAD:${rel(sb,file)}`]).status).not.toBe(0);
},120000);

it('AST3-03 a suggested commit names the registry lag when it leaves out a foreign Skill',()=>{
  const sb=box();
  stageSkill(sb,'first');
  stageSkill(sb);
  const other=path.join(sb.skillDir('first'),'personal.md');
  fs.writeFileSync(other,'A draft outside the run.\n');
  fs.writeFileSync(path.join(sb.skillDir('alpha'),'metadata.json'),'{"owner":"draft"}\n');
  const out=apply(sb,['activate','alpha']);
  const notice=note(out,'history-left-out'),steps=commands(out,true);
  expect(notice.paths).toContain('registry/skills.yaml');
  expect(notice.message).toContain(rel(sb,other));
  expect(steps.some(command=>command.includes(' status ')&&command.includes(rel(sb,sb.skillDir('first'))))).toBe(true);
  const start=head(sb);
  runPrinted(sb,steps);
  const files=git(sb,['diff','--no-renames','--name-only',start,'HEAD']).split(/\r?\n/).sort();
  expect(files).toEqual(note(out,'history-not-committed').commits);
  expect(files.every(file=>file.includes('/alpha/'))).toBe(true);
  expect(git(sb,['ls-files','--others','--exclude-standard'])).toContain(rel(sb,other));
},120000);

function draftMove(sb,ignored){
  stageSkill(sb);
  const file=path.join(sb.skillDir('alpha'),'owner.draft');
  if(ignored)fs.appendFileSync(path.join(sb.root,'.git','info','exclude'),'\n*.draft\n');
  fs.writeFileSync(file,'Only the owner wrote this draft.\n');
  return file;
}
it.each([true,false])('AST3-04 a held move writes no Git object for the user file (ignored: %s)',ignored=>{
  const sb=box();
  const file=draftMove(sb,ignored);
  const blob=git(sb,['hash-object','--no-filters',file]);
  const before=git(sb,['count-objects','-v']),start=head(sb),saved=index(sb);
  const out=apply(sb,['activate','alpha']);
  expect(head(sb)).toBe(start);
  expect(index(sb)).toEqual(saved);
  expect(note(out,'history-not-committed').paths).toContain(rel(sb,file).replace('/inbox/','/active/'));
  expect(sb.git(['cat-file','-e',blob]).status).not.toBe(0);
  expect(git(sb,['count-objects','-v'])).toBe(before);
  expect(commands(out,true)).toContainEqual(expect.stringContaining(' commit '));
},120000);

it.each(process.platform==='win32'?[true,false]:[false])(
  'AST3-03 safe printed commands affect exactly the named files (PowerShell: %s)',powershell=>{
    const sb=box();
    draftMove(sb,true);
    fs.writeFileSync(path.join(sb.root,'outside.txt'),'Already staged outside the Skill.\n');
    git(sb,['add','outside.txt']);
    const staged=git(sb,['rev-parse',':outside.txt']),start=head(sb);
    const out=apply(sb,['activate','alpha'],powershell);
    const warning=note(out,'history-not-committed');
    const printed=commands(out,true);
    expect(printed).toContainEqual(expect.stringContaining(' add -f '));
    runPrinted(sb,printed,powershell);
    const committed=git(sb,['diff','--no-renames','--name-only',start,'HEAD']).split(/\r?\n/).sort();
    expect(committed).toEqual(warning?.commits||out.text.match(/The commands commit exactly these files: (.*?)\. A \.gitignore/)[1]
      .split(', ').sort());
    expect(committed.every(file=>/^(?:registry\/skills\.yaml|REPO_MAP\.md|skills\/(?:inbox|active)\/[^/]+\/alpha\/.+)$/
      .test(file))).toBe(true);
    expect(git(sb,['rev-parse',':outside.txt'])).toBe(staged);
    expect(git(sb,['fsck','--unreachable','--no-reflogs'])).not.toContain(staged);
  },120000
);

it.each([true,false])('AST3-05 a home without a Git identity gets read-only advice (JSON: %s)',json=>{
  const sb=box({gitIdentity:false});
  draftMove(sb,true);
  const before=head(sb),saved=index(sb);
  const out=apply(sb,['activate','alpha'],json);
  expect(out.text).toContain('config --local user.name');
  expect(out.text).toContain('config --local user.email');
  expect(out.text).toContain('next');
  const printed=commands(out);
  runPrinted(sb,printed.filter(command=>command.includes(' status ')));
  expect(index(sb)).toEqual(saved);
  expect(head(sb)).toBe(before);
  if(json){
    git(sb,['config','--local','user.name','Local Owner']);
    git(sb,['config','--local','user.email','local@example.invalid']);
    stageSkill(sb,'beta');
    fs.writeFileSync(path.join(sb.skillDir('beta'),'owner.draft'),'A second user draft.\n');
    const later=apply(sb,['activate','beta']);
    expect(commands(later,true)).toContainEqual(expect.stringContaining(' commit '));
  }
},120000);
