import fs from 'node:fs';
import {removePath} from './fs-safe.mjs';
import path from 'node:path';
import {atomicWriteFile,renameWithRetry,workspaceSwapFile} from './concurrency.mjs';

// Keep the live tree intact until the replacement has been copied in full.
// If installing the replacement fails, restore the old tree before cleaning up.
export function replaceDirectoryFromCopy({source,destination,stagingRoot,copy,readRoot,beforeSwap,afterSwap,rename=renameWithRetry}){
  fs.mkdirSync(stagingRoot,{recursive:true});
  const workspace=fs.mkdtempSync(path.join(stagingRoot,'swap-'));
  const candidate=path.join(workspace,'candidate'),backup=path.join(workspace,'backup');
  const result={cleanupWarning:null};
  let preserveBackup=false;
  try{
    copy(source,candidate);
    if(fs.statSync(workspace).dev!==fs.statSync(path.dirname(destination)).dev)throw new Error('Swap staging and destination must be on the same filesystem');
    beforeSwap?.();
    const marker=readRoot&&workspaceSwapFile(readRoot);
    const generation=path.basename(workspace);
    const publish=state=>{
      if(marker)atomicWriteFile(marker,JSON.stringify({generation,state,destination:path.relative(readRoot,destination),staging:path.relative(readRoot,stagingRoot).split(path.sep).join('/'),started:Date.now()}));
    };
    publish('swapping');
    let installed=false,backedUp=false;
    try{
      rename(destination,backup);
      backedUp=true;
      rename(candidate,destination);
      installed=true;
      publish('published');
      afterSwap?.();
    }catch(error){
      if(backedUp){
        try{
          if(installed){publish('swapping');rename(destination,candidate);}
          rename(backup,destination);
        }catch(restoreError){
          preserveBackup=true;
          throw new Error(`Replacement failed (${error.message}); live backup preserved at ${backup}`,{cause:restoreError});
        }
      }
      publish('restored');
      throw error;
    }
  }finally{
    if(!preserveBackup){
      try{removePath(workspace,{recursive:true,force:true});}
      catch(error){result.cleanupWarning=`Temporary swap directory remains at ${workspace}: ${error.message}`;}
    }
  }
  return result;
}
