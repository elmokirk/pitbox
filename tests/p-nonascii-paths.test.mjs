// Paths with non-ASCII characters (AC-P1, AC-P2). Node 24.11.1 for Windows silently skips fs.rmSync and
// crashes or misplaces fs.cpSync on a directory when the path holds a character such as Ä; the product
// deletes and copies through scripts/lib/fs-safe.mjs instead.
import {describe,it,expect,afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {copyPath,removePath} from '../scripts/lib/fs-safe.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(repo,'scripts','skillctl.mjs');
const temps=[];
// Cleanup itself must work on these paths, so it uses the module under test.
afterEach(()=>{for(const dir of temps.splice(0))removePath(dir,{recursive:true,force:true});});
function scratch(){
  const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-p-')));
  temps.push(base);
  const home=path.join(base,'home Ä'),root=path.join(base,'ws Ä b');
  fs.mkdirSync(home);
  const env={...process.env,HOME:home,USERPROFILE:home,APPDATA:path.join(home,'AppData'),LOCALAPPDATA:path.join(home,'Local'),
    PITBOX_ROOT:root,CLAUDE_CONFIG_DIR:path.join(home,'.claude'),GIT_CONFIG_GLOBAL:path.join(base,'gitconfig'),GIT_CONFIG_NOSYSTEM:'1'};
  const json=args=>{
    const result=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:base,env,encoding:'utf8',timeout:120000});
    return {status:result.status,body:JSON.parse(result.stdout),raw:result.stdout+result.stderr};
  };
  const apply=args=>{
    const preview=json(args);
    return json([...args,'--yes',...(preview.body.data?.plan_ref?['--expect',preview.body.data.plan_ref]:[])]);
  };
  return {base,root,env,json,apply};
}
const leftovers=root=>{
  const local=path.join(root,'private','local');
  return fs.existsSync(local)?fs.readdirSync(local,{recursive:true}).filter(name=>/\.lock$|\.recovery$/.test(name)):[];
};

describe('paths with non-ASCII characters, CLI',()=>{
  it('AC-P1 init creates one folder, two writes succeed, no lock remains, a removed Skill is gone',()=>{
    const s=scratch();
    const init=s.json(['init',s.root,'--yes']);
    expect(init.status,init.raw).toBe(0);
    expect(fs.readdirSync(s.base).filter(name=>name.startsWith('ws ')),'one workspace folder').toEqual(['ws Ä b']);
    expect(fs.existsSync(path.join(s.root,'registry','skills.yaml'))).toBe(true);
    expect(leftovers(s.root)).toEqual([]);

    const first=s.apply(['provenance','set','pitbox','--labels','first']);
    expect(first.status,first.raw).toBe(0);
    expect(leftovers(s.root)).toEqual([]);
    const second=s.apply(['provenance','set','pitbox','--labels','second']);
    expect(second.status,second.raw).toBe(0);
    expect(leftovers(s.root)).toEqual([]);

    const preview=s.json(['remove','pitbox']);
    const deleted=preview.body.plan.filter(step=>step.type==='delete-folder').map(step=>step.target);
    expect(deleted.length,preview.raw).toBeGreaterThan(0);
    for(const folder of deleted)expect(fs.existsSync(path.join(s.root,...folder.split('/')))).toBe(true);
    const removed=s.json(['remove','pitbox','--yes','--expect',preview.body.data.plan_ref]);
    expect(removed.status,removed.raw).toBe(0);
    for(const folder of deleted)expect(fs.existsSync(path.join(s.root,...folder.split('/'))),folder).toBe(false);
    expect(leftovers(s.root)).toEqual([]);
  },240000);

  it('fs-safe deletes and copies a tree with a link under such a path and verifies both',()=>{
    const s=scratch(),source=path.join(s.base,'src Ä'),target=path.join(s.base,'dst Ä');
    fs.mkdirSync(path.join(source,'sub é'),{recursive:true});
    fs.writeFileSync(path.join(source,'sub é','a.txt'),'bytes Ä');
    fs.symlinkSync(path.join(source,'sub é'),path.join(source,'link'),'junction');
    copyPath(source,target,{recursive:true,filter:file=>path.basename(file)!=='link'});
    expect(fs.readFileSync(path.join(target,'sub é','a.txt'),'utf8')).toBe('bytes Ä');
    expect(fs.existsSync(path.join(target,'link'))).toBe(false);
    removePath(source,{recursive:true});
    expect(fs.existsSync(source)).toBe(false);
    expect(fs.existsSync(path.join(target,'sub é','a.txt'))).toBe(true);
    expect(()=>removePath(source)).toThrow(/ENOENT/);
    expect(()=>removePath(target)).toThrow(/directory/);
    removePath(source,{force:true});
  });

  it('remove keeps the delete-unverified code of a delete that left the folder behind',()=>{
    const s=scratch();
    expect(s.json(['init',s.root,'--yes']).status).toBe(0);
    // Deletes under a skills folder silently do nothing, as fs.rmSync did on such paths.
    const fault=path.join(s.base,'silent-delete.mjs');
    fs.writeFileSync(fault,["import fs from 'node:fs';",'const skills=/[\\\\/]skills[\\\\/]/;',
      'for(const key of ["unlinkSync","rmdirSync"]){',
      '  const real=fs[key];fs[key]=(p,...a)=>skills.test(String(p))?undefined:real(p,...a);',
      '}'].join('\n'));
    const preview=s.json(['remove','pitbox']);
    const env={...s.env,NODE_OPTIONS:`--import=${pathToFileURL(fault).href}`};
    const result=spawnSync(process.execPath,[cli,'remove','pitbox','--yes','--expect',preview.body.data.plan_ref,'--json'],
      {cwd:s.base,env,encoding:'utf8',timeout:120000});
    const body=JSON.parse(result.stdout);
    expect(result.status,result.stdout+result.stderr).toBe(1);
    expect(body.errors[0]).toMatchObject({code:'delete-unverified',hint:expect.stringContaining('still there')});
    expect(body.actions.filter(action=>action.result==='deleted')).toEqual([]);
  },240000);
});


describe('paths with non-ASCII characters, fs-safe',()=>{
  it('AC-P2 no file in scripts/ or ui/server/ calls fs.rmSync or fs.cpSync directly',()=>{
    // The probe in the job evidence showed these broken on such paths; every other fs call works.
    const broken=/\b(?:rmSync|cpSync)\b|\brmdirSync\([^)]*recursive/;
    const scope=['scripts','ui/server'];
    // The product export contract omits Git metadata, so test the actual exported scripts.
    const shipped=!fs.existsSync(path.join(repo,'.git'))&&!fs.existsSync(path.join(repo,'export-allowlist.txt'));
    const candidates=shipped
      ? scope.flatMap(dir=>fs.readdirSync(path.join(repo,dir),{recursive:true}).map(file=>path.posix.join(dir,file.replaceAll('\\','/'))))
      : spawnSync('git',['ls-files','-z','--',...scope],{cwd:repo,encoding:'utf8'}).stdout.split('\0');
    const files=candidates.filter(file=>/\.(?:mjs|js|cjs|ts)$/.test(file)&&file!=='scripts/lib/fs-safe.mjs');
    expect(files.length).toBeGreaterThan(50);
    const samples=['fs.rmSync(dir)','import {cpSync} from','fs.rmdirSync(dir,{recursive:true})'];
    for(const call of samples)expect(broken.test(call),call).toBe(true);
    expect(broken.test('fs.rmdirSync(dir)')).toBe(false);
    const offenders=files.flatMap(file=>fs.readFileSync(path.join(repo,file),'utf8').split(/\r?\n/)
      .flatMap((line,index)=>broken.test(line)?[`${file}:${index+1}: ${line.trim().slice(0,120)}`]:[]));
    expect(offenders).toEqual([]);
  });

  it('a delete that leaves the path behind is an error, never a success',()=>{
    const s=scratch(),file=path.join(s.base,'keep Ä.txt');
    fs.writeFileSync(file,'x');
    const unlink=fs.unlinkSync;
    fs.unlinkSync=()=>{};
    try{expect(()=>removePath(file)).toThrow(expect.objectContaining({code:'delete-unverified'}));}
    finally{fs.unlinkSync=unlink;}
    expect(fs.existsSync(file)).toBe(true);
  });

  it('an exact copy rejects stale entries in the target, a merge copy keeps them',()=>{
    const s=scratch(),source=path.join(s.base,'src Ä'),target=path.join(s.base,'dst Ä');
    fs.mkdirSync(source);fs.writeFileSync(path.join(source,'a.txt'),'a');
    fs.mkdirSync(target);fs.writeFileSync(path.join(target,'stale.txt'),'old');
    expect(()=>copyPath(source,target,{recursive:true}))
      .toThrow(expect.objectContaining({code:'copy-unverified',message:expect.stringContaining('exact copy')}));
    copyPath(source,target,{recursive:true,mode:'merge'});
    expect(fs.readFileSync(path.join(target,'stale.txt'),'utf8')).toBe('old');
  });

  it('a copy whose target differs is an error, never a success',()=>{
    const s=scratch(),source=path.join(s.base,'src Ä'),target=path.join(s.base,'dst Ä');
    fs.mkdirSync(source);fs.writeFileSync(path.join(source,'a.txt'),'original');
    const copyFile=fs.copyFileSync;
    fs.copyFileSync=(from,to)=>fs.writeFileSync(to,'tampered');
    try{expect(()=>copyPath(source,target,{recursive:true})).toThrow(expect.objectContaining({code:'copy-unverified'}));}
    finally{fs.copyFileSync=copyFile;}
  });
  it('a copy recreates a link to an outside folder as a link and never copies the outside bytes',()=>{
    const s=scratch(),source=path.join(s.base,'src Ä'),target=path.join(s.base,'dst Ä'),outside=path.join(s.base,'outside Ä');
    fs.mkdirSync(source);fs.mkdirSync(outside);
    fs.writeFileSync(path.join(source,'a.txt'),'a');fs.writeFileSync(path.join(outside,'secret.txt'),'outside');
    fs.symlinkSync(outside,path.join(source,'link'),'junction');
    copyPath(source,target,{recursive:true});
    expect(fs.lstatSync(path.join(target,'link')).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(path.join(target,'link'))).toBe(fs.realpathSync(outside));
    removePath(target,{recursive:true});
    expect(fs.readFileSync(path.join(outside,'secret.txt'),'utf8')).toBe('outside');
    const symlink=fs.symlinkSync;
    fs.symlinkSync=()=>{throw Object.assign(new Error('operation not permitted'),{code:'EPERM'});};
    try{
      expect(()=>copyPath(source,target,{recursive:true})).toThrow(expect.objectContaining({code:'copy-unverified',
        message:expect.stringContaining('never follows'),hint:expect.stringContaining('Developer Mode')}));
    }finally{fs.symlinkSync=symlink;}
    expect(fs.existsSync(path.join(target,'link','secret.txt'))).toBe(false);
  });

  it('a delete skips an entry that vanished and keeps a read-only file unchanged when the retry fails',()=>{
    const s=scratch(),dir=path.join(s.base,'tree Ä'),file=path.join(dir,'locked.txt');
    fs.mkdirSync(dir);fs.writeFileSync(file,'x');
    const readdir=fs.readdirSync;
    fs.readdirSync=(...args)=>[...readdir(...args),'vanished.txt'];
    try{removePath(dir,{recursive:true});}finally{fs.readdirSync=readdir;}
    expect(fs.existsSync(dir)).toBe(false);
    fs.mkdirSync(dir);fs.writeFileSync(file,'x');fs.chmodSync(file,0o444);
    const before=fs.statSync(file).mode,unlink=fs.unlinkSync;
    fs.unlinkSync=()=>{throw Object.assign(new Error('operation not permitted'),{code:'EPERM'});};
    try{expect(()=>removePath(file)).toThrow(/not permitted/);}finally{fs.unlinkSync=unlink;}
    expect(fs.statSync(file).mode).toBe(before);
    fs.chmodSync(file,0o666);
  });
});
