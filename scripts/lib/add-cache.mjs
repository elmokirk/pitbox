import fs from 'node:fs';
import {removePath} from './fs-safe.mjs';
import path from 'node:path';
import {assertUnlinkedPath} from './copy-diff.mjs';
import {sha256} from './hashing.mjs';

const ttl=10*60*1000;
const maxPlans=8;
const planKey=/^[a-f0-9]{64}$/;

export function addCache(root,source){
  const directory=path.join(root,'private','local','add-cache');
  const key=ref=>sha256(JSON.stringify([source.url,source.branch,source.subPath,ref]));
  const prune=()=>{
    const entries=fs.readdirSync(directory,{withFileTypes:true})
      .filter(entry=>entry.isDirectory()&&!entry.isSymbolicLink()&&planKey.test(entry.name))
      .map(entry=>{
        const file=path.join(directory,entry.name);
        return {file,mtime:fs.statSync(file,{throwIfNoEntry:false})?.mtimeMs??0};
      }).sort((a,b)=>b.mtime-a.mtime);
    for(const [index,{file,mtime}] of entries.entries()){
      if(index>=maxPlans||Date.now()-mtime>=ttl)removePath(file,{recursive:true,force:true});
    }
  };
  try{
    assertUnlinkedPath(directory);
    fs.mkdirSync(directory,{recursive:true,mode:0o700});
    const dir=fs.lstatSync(directory);
    if(!dir.isDirectory()||process.getuid&&(dir.uid!==process.getuid()||(dir.mode&0o077)!==0))return undefined;
    prune();
  }catch{return undefined;}

  return {
    tempRoot:directory,
    take(ref){
      if(!planKey.test(ref??''))return undefined;
      const cached=path.join(directory,key(ref));
      let claimed;
      try{
        assertUnlinkedPath(path.join(cached,'.git'));
        if(Date.now()-fs.statSync(cached).mtimeMs>=ttl)return undefined;
        claimed=fs.mkdtempSync(path.join(directory,'apply-'));
        const clone=path.join(claimed,'clone');
        fs.renameSync(cached,clone);
        return {clone,claimed};
      }catch{
        if(claimed)removePath(claimed,{recursive:true,force:true});
        return undefined;
      }
    },
    save(ref,clone){
      const cached=path.join(directory,key(ref));
      try{
        const time=new Date();
        fs.utimesSync(clone,time,time);
        fs.renameSync(clone,cached);
      }catch{return false;}
      try{prune();}catch{/* Cache upkeep is best effort. */}
      return true;
    }
  };
}
