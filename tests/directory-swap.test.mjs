import {afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {replaceDirectoryFromCopy} from '../scripts/lib/directory-swap.mjs';

const roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-swap-'));roots.push(root);
  const live=path.join(root,'live'),source=path.join(root,'source'),stagingRoot=path.join(root,'private','local');
  fs.mkdirSync(live);fs.mkdirSync(source);
  fs.writeFileSync(path.join(live,'old.txt'),'old behavior');
  fs.writeFileSync(path.join(source,'new.txt'),'new behavior');
  return {live,source,stagingRoot};
}
const copy=(source,destination)=>fs.cpSync(source,destination,{recursive:true});

describe('staged directory replacement',()=>{
  it('keeps the live tree when copying a candidate fails',()=>{
    const state=fixture();
    expect(()=>replaceDirectoryFromCopy({...state,destination:state.live,copy:()=>{throw new Error('copy failed');}})).toThrow('copy failed');
    expect(fs.readFileSync(path.join(state.live,'old.txt'),'utf8')).toBe('old behavior');
  });
  it('restores the old tree when installing the prepared candidate fails',()=>{
    const state=fixture();
    const rename=(from,to)=>{
      if(from.endsWith('candidate')&&to===state.live)throw new Error('install failed');
      fs.renameSync(from,to);
    };
    expect(()=>replaceDirectoryFromCopy({source:state.source,destination:state.live,stagingRoot:state.stagingRoot,copy,rename})).toThrow('install failed');
    expect(fs.readFileSync(path.join(state.live,'old.txt'),'utf8')).toBe('old behavior');
  });
  it('preserves the backup if even the restore fails',()=>{
    const state=fixture();
    const rename=(from,to)=>{
      if(to===state.live)throw new Error('blocked destination');
      fs.renameSync(from,to);
    };
    let error;
    try{replaceDirectoryFromCopy({source:state.source,destination:state.live,stagingRoot:state.stagingRoot,copy,rename});}
    catch(caught){error=caught;}
    const [workspace]=fs.readdirSync(state.stagingRoot);
    const backup=path.join(state.stagingRoot,workspace,'backup');
    expect(error.message).toContain(backup);
    expect(fs.readFileSync(path.join(backup,'old.txt'),'utf8')).toBe('old behavior');
  });
  it('replaces the live tree only after the new copy is complete',()=>{
    const state=fixture();
    const result=replaceDirectoryFromCopy({source:state.source,destination:state.live,stagingRoot:state.stagingRoot,copy});
    expect(result.cleanupWarning).toBeNull();
    expect(fs.readFileSync(path.join(state.live,'new.txt'),'utf8')).toBe('new behavior');
    expect(fs.existsSync(path.join(state.live,'old.txt'))).toBe(false);
    expect(fs.readdirSync(state.stagingRoot)).toEqual([]);
  });
});
