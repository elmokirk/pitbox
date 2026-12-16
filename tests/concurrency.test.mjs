import { describe, it, expect, afterEach, vi } from 'vitest';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {replaceDirectoryFromCopy} from '../scripts/lib/directory-swap.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile, acquireLock, withProjectionLock, withWorkspaceRead, workspaceSwapFile } from '../scripts/lib/concurrency.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'concurrency-'));
afterEach(() => {
  for (const f of fs.readdirSync(tmp)) fs.rmSync(path.join(tmp, f), { force: true });
});

it('reads without acquiring or removing a writer lock',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'read-lock-'));
  const file=path.join(root,'private','local','ui-actions.lock');
  const writer=acquireLock(file,{command:'update'});
  try{
    const before=fs.readFileSync(file,'utf8');
    expect(withWorkspaceRead(root,()=> 'read result')).toBe('read result');
    expect(fs.readFileSync(file,'utf8')).toBe(before);
  }finally{
    writer.release();
    fs.rmSync(root,{recursive:true,force:true});
  }
});

it('discards an observation spanning a directory swap',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'read-swap-'));
  try{
    const read=vi.fn()
      .mockImplementationOnce(()=>{
        atomicWriteFile(workspaceSwapFile(root),JSON.stringify({generation:'replacement',destination:'skills/sample'}));
        return 'incomplete';
      })
      .mockReturnValueOnce('complete');
    expect(withWorkspaceRead(root,read)).toBe('complete');
    expect(read).toHaveBeenCalledTimes(2);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

it('ignores a corrupt marker and an unrelated publication on a named read',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'read-swap-marker-'));
  const warn=vi.spyOn(console,'error').mockImplementation(()=>{});
  try{
    atomicWriteFile(workspaceSwapFile(root),'{');
    const read=vi.fn(()=>{
      atomicWriteFile(workspaceSwapFile(root),JSON.stringify({generation:'replacement',destination:'skills/unrelated'}));
      return 'detail';
    });
    expect(withWorkspaceRead(root,read,'sample')).toBe('detail');
    expect(read).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('corrupt Skill swap marker'));
  }finally{warn.mockRestore();fs.rmSync(root,{recursive:true,force:true});}
});

describe('atomicWriteFile', () => {
  it('writes content atomically (file exists, no tmp residue)', () => {
    const f = path.join(tmp, 'out.json');
    atomicWriteFile(f, '{"a":1}');
    expect(fs.readFileSync(f, 'utf8')).toBe('{"a":1}');
    expect(fs.readdirSync(tmp).filter(x => x.endsWith('.tmp')).length).toBe(0);
  });
  it('overwrites existing file cleanly', () => {
    const f = path.join(tmp, 'out.json');
    atomicWriteFile(f, 'v1');
    atomicWriteFile(f, 'v2');
    expect(fs.readFileSync(f, 'utf8')).toBe('v2');
  });
});

describe('acquireLock', () => {
  it('exclusive acquire (second attempt fails)', () => {
    const lf = path.join(tmp, 'registry.lock');
    const a = acquireLock(lf);
    expect(a.locked).toBe(false);
    expect(typeof a.release).toBe('function');
    const b = acquireLock(lf);
    expect(b.locked).toBe(true);
    a.release();
    const c = acquireLock(lf);
    expect(c.locked).toBe(false);
    c.release();
  });
  it('does not steal an old lock from a process that is still running', () => {
    const lf = path.join(tmp, 'stale.lock');
    const owner = acquireLock(lf);
    expect(owner.locked).toBe(false);
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(lf, old, old);
    const b = acquireLock(lf);
    expect(b.locked).toBe(true);
    owner.release();
  });
  it('recovers an old lock whose owner is gone', () => {
    const lf = path.join(tmp, 'abandoned.lock');
    fs.writeFileSync(lf, JSON.stringify({pid:2147483647,token:'abandoned'}));
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(lf, old, old);
    const next = acquireLock(lf);
    expect(next.locked).toBe(false);
    next.release();
  });
  it('fresh lock blocks', () => {
    const lf = path.join(tmp, 'fresh.lock');
    const a = acquireLock(lf);
    const b = acquireLock(lf);
    expect(b.locked).toBe(true);
    a.release();
  });
});

describe('withProjectionLock', () => {
  it('reports contention with the lock reason and preserves the current writer', () => {
    const lf = path.join(tmp, 'contended.lock');
    withProjectionLock(lf, () => {
      expect(() => withProjectionLock(lf, () => 'unreachable')).toThrow(/registry busy: another writer holds contended.lock/);
      expect(fs.existsSync(lf)).toBe(true);
    });
  });
  it('runs fn under lock and releases', () => {
    const lf = path.join(tmp, 'proj.lock');
    expect(withProjectionLock(lf, () => 'ok')).toBe('ok');
    // lock released: can re-acquire
    expect(withProjectionLock(lf, () => 'again')).toBe('again');
  });
  it('throws when lock is held by another writer', () => {
    const lf = path.join(tmp, 'busy.lock');
    const held = acquireLock(lf);
    expect(() => withProjectionLock(lf, () => 'x')).toThrow(/registry busy/);
    held.release();
  });
});

 it('serializes two stale-lock recoverers before either can replace the lock',()=>{
   const file=path.join(tmp,'race.lock');
   fs.writeFileSync(file,JSON.stringify({pid:2147483647,token:'dead'}));
   const old=new Date(Date.now()-60000);fs.utimesSync(file,old,old);
   const read=fs.readFileSync;let contender,interleaved=false;
   const spy=vi.spyOn(fs,'readFileSync').mockImplementation((target,...args)=>{
     const value=read(target,...args);
     if(target===file&&!interleaved){interleaved=true;contender=acquireLock(file);}
     return value;
   });
   let owner;
   try{
     owner=acquireLock(file);
     expect([owner,contender].filter(lock=>!lock.locked)).toHaveLength(1);
     expect(fs.existsSync(file)).toBe(true);
   }finally{spy.mockRestore();owner?.release?.();contender?.release?.();}
 });

 it('fails closed if stale recovery itself was interrupted',()=>{
   const file=path.join(tmp,'interrupted.lock');
   fs.writeFileSync(file,JSON.stringify({pid:2147483647,token:'dead'}));
   const old=new Date(Date.now()-60000);fs.utimesSync(file,old,old);
   fs.writeFileSync(file+'.recovery','');
   expect(acquireLock(file)).toMatchObject({locked:true,code:'lock-recovery-busy',reason:expect.stringContaining('recovering a stale lock')});
   expect(JSON.parse(fs.readFileSync(file,'utf8')).token).toBe('dead');
 });

it('distinguishes lock acquisition I/O errors from active writers and recovery contention',()=>{
  const file=path.join(tmp,'io.lock');
  const error=Object.assign(new Error('Permission denied'),{code:'EACCES'});
  const open=fs.openSync;
  const spy=vi.spyOn(fs,'openSync').mockImplementation((target,flags,...args)=>{if(flags==='wx')throw error;return open(target,flags,...args);});
  try{
    expect(acquireLock(file)).toMatchObject({locked:true,code:'lock-io',reason:expect.stringContaining('Permission denied')});
    fs.writeFileSync(file,'owner');
    expect(acquireLock(file)).not.toHaveProperty('code');
    const old=new Date(0);
    fs.utimesSync(file,old,old);
    expect(acquireLock(file)).toMatchObject({locked:true,code:'lock-io'});
  }finally{spy.mockRestore();}
});

it('recovers the old Skill after the writer is killed in the rename gap',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'crashed-swap-'));
  const destination=path.join(root,'skills','sample');
  const stage=path.join(root,'private','local','swaps');
  fs.mkdirSync(destination,{recursive:true});
  fs.writeFileSync(path.join(destination,'SKILL.md'),'old');
  let child, closed;
  try{
    const checkpoint=path.join(root,'renamed');
    const script=path.join(root,'writer.mjs');
    const code=`
      import fs from 'node:fs';
      import path from 'node:path';
      import {acquireLock,renameWithRetry,sleepSync} from ${JSON.stringify(new URL('../scripts/lib/concurrency.mjs',import.meta.url).href)};
      import {replaceDirectoryFromCopy} from ${JSON.stringify(new URL('../scripts/lib/directory-swap.mjs',import.meta.url).href)};
      const [root,destination,stagingRoot,checkpoint]=process.argv.slice(2);
      acquireLock(path.join(root,'private','local','ui-actions.lock'));
      replaceDirectoryFromCopy({readRoot:root,source:destination,destination,stagingRoot,copy:(from,to)=>fs.cpSync(from,to,{recursive:true}),rename(from,to){
        renameWithRetry(from,to);
        fs.writeFileSync(checkpoint,'');
        sleepSync(15000);
      }});
    `;
    fs.writeFileSync(script,code);
    child=spawn(process.execPath,[script,root,destination,stage,checkpoint],{env:{...process.env,NODE_OPTIONS:''},windowsHide:true});
    let stderr='';
    child.stderr.on('data',chunk=>{stderr+=chunk;});
    closed=once(child,'close');
    await vi.waitFor(()=>expect(fs.existsSync(checkpoint),stderr).toBe(true),{timeout:5000});
    expect(child.kill('SIGKILL')).toBe(true);
    await closed;
    expect(fs.existsSync(destination)).toBe(false);
    expect(()=>withWorkspaceRead(root,()=>fs.readFileSync(path.join(destination,'SKILL.md'),'utf8'),'sample'))
      .toThrow(expect.objectContaining({code:'skill-swapping'}));
    const lock=acquireLock(path.join(root,'private','local','ui-actions.lock'),{staleMs:300000});
    try{
      expect(fs.readFileSync(path.join(destination,'SKILL.md'),'utf8')).toBe('old');
      expect(fs.readdirSync(stage)).toEqual([]);
    }finally{lock.release();}
  }finally{
    child?.kill('SIGKILL');
    await closed?.catch(()=>{});
    fs.rmSync(root,{recursive:true,force:true});
  }
});

it('protects the Skill when a live writer spends more than five seconds in the rename gap',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'slow-swap-'));
  const destination=path.join(root,'skills','active','sample');
  const source=path.join(root,'candidate');
  for(const [dir,text] of [[destination,'old'],[source,'new']]){
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'SKILL.md'),text);
  }
  const lock=acquireLock(path.join(root,'private','local','ui-actions.lock'));
  const read=vi.fn(()=>fs.readFileSync(path.join(destination,'SKILL.md'),'utf8'));
  try{
    replaceDirectoryFromCopy({source,destination,readRoot:root,stagingRoot:path.join(root,'private','local','swaps'),
      copy:(from,to)=>fs.cpSync(from,to,{recursive:true}),rename(from,to){
        fs.renameSync(from,to);
        if(from!==destination)return;
        const clock=vi.spyOn(Date,'now');
        const afterPause=Date.now()+5100;
        clock.mockReturnValueOnce(afterPause).mockReturnValueOnce(afterPause+1001);
        try{expect(()=>withWorkspaceRead(root,read,'sample')).toThrow(expect.objectContaining({code:'skill-swapping'}));}
        finally{clock.mockRestore();}
        expect(read).not.toHaveBeenCalled();
      }});
    expect(withWorkspaceRead(root,read,'sample')).toBe('new');
  }finally{lock.release();fs.rmSync(root,{recursive:true,force:true});}
},15000);

it('rejects a mixed unscoped observation when a live swap outlasts the read deadline',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'inventory-swap-'));
  const destination=path.join(root,'skills','active','sample');
  fs.mkdirSync(destination,{recursive:true});
  fs.writeFileSync(path.join(destination,'SKILL.md'),'old');
  const lock=acquireLock(path.join(root,'private','local','ui-actions.lock'));
  const clock=vi.spyOn(Date,'now');
  try{
    const read=vi.fn(()=>{
      const previous=fs.readFileSync(path.join(destination,'SKILL.md'),'utf8');
      atomicWriteFile(workspaceSwapFile(root),JSON.stringify({generation:'active',state:'swapping',destination:'skills/active/sample',started:Date.now()}));
      fs.renameSync(destination,path.join(root,'old'));
      clock.mockReturnValue(Date.now()+1100);
      return {text:previous,hasDirectory:fs.existsSync(destination)};
    });
    expect(()=>withWorkspaceRead(root,read)).toThrow(expect.objectContaining({code:'workspace-swapping',hint:'Retry shortly.'}));
    expect(read).toHaveBeenCalledOnce();
  }finally{clock.mockRestore();lock.release();fs.rmSync(root,{recursive:true,force:true});}
});
