import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile, acquireLock, withProjectionLock, withWorkspaceRead } from '../scripts/lib/concurrency.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'concurrency-'));
afterEach(() => {
  for (const f of fs.readdirSync(tmp)) fs.rmSync(path.join(tmp, f), { force: true });
});

function readFixture(test){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'read-lock-'));
  const local=path.join(root,'private','local'),file=path.join(local,'ui-actions.lock');
  try{test({root,local,file});}finally{
    vi.restoreAllMocks();
    for(const name of ['ui-actions.lock','kept.txt'])fs.rmSync(path.join(local,name),{force:true});
    for(const directory of [local,path.dirname(local),root])if(fs.existsSync(directory))fs.rmdirSync(directory);
  }
}

describe('withWorkspaceRead directory cleanup',()=>{
  it.each(['','private','private/local'])('preserves existing directories (%s) after successful and failed reads',existing=>readFixture(({root,file})=>{
    if(existing)fs.mkdirSync(path.join(root,existing),{recursive:true});
    for(const fails of [false,true]){
      const read=()=>withWorkspaceRead(root,()=>{
        expect(fs.existsSync(file)).toBe(true);
        if(fails)throw new Error('read failed');
        return 'read result';
      });
      if(fails)expect(read).toThrow('read failed');
      else expect(read()).toBe('read result');
      expect(fs.existsSync(file)).toBe(false);
      expect(fs.existsSync(path.join(root,'private'))).toBe(Boolean(existing));
      expect(fs.existsSync(path.dirname(file))).toBe(existing==='private/local');
    }
  }));

  it('preserves new content in a directory created for the read',()=>readFixture(({root,local})=>{
    withWorkspaceRead(root,()=>fs.writeFileSync(path.join(local,'kept.txt'),'keep me'));
    expect(fs.readFileSync(path.join(local,'kept.txt'),'utf8')).toBe('keep me');
  }));

  it('preserves a concurrent acquirer between release and directory removal',()=>readFixture(({root,local,file})=>{
    const rmdir=fs.rmdirSync;
    let contender;
    vi.spyOn(fs,'rmdirSync').mockImplementation((directory,...args)=>{
      if(directory===local&&!contender)contender=acquireLock(file);
      return rmdir(directory,...args);
    });
    try{
      withWorkspaceRead(root,()=> 'read result');
      expect(contender.locked).toBe(false);
      expect(fs.existsSync(file)).toBe(true);
      expect(acquireLock(file).locked).toBe(true);
    }finally{contender?.release?.();}
  }));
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
   expect(acquireLock(file)).toMatchObject({locked:true,reason:expect.stringContaining('recovery busy')});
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
    expect(acquireLock(file)).toMatchObject({locked:true,code:'lock-io'});
  }finally{spy.mockRestore();}
});
