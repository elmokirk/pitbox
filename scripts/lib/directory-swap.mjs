import fs from 'node:fs';
import path from 'node:path';

// Keep the live tree intact until the replacement has been copied in full.
// If installing the replacement fails, restore the old tree before cleaning up.
export function replaceDirectoryFromCopy({source,destination,stagingRoot,copy,rename=fs.renameSync}){
  fs.mkdirSync(stagingRoot,{recursive:true});
  const workspace=fs.mkdtempSync(path.join(stagingRoot,'swap-'));
  const candidate=path.join(workspace,'candidate'),backup=path.join(workspace,'backup');
  const result={cleanupWarning:null};
  let preserveBackup=false;
  try{
    copy(source,candidate);
    if(fs.statSync(workspace).dev!==fs.statSync(path.dirname(destination)).dev)throw new Error('Swap staging and destination must be on the same filesystem');
    rename(destination,backup);
    try{rename(candidate,destination);}
    catch(error){
      try{rename(backup,destination);}
      catch(restoreError){preserveBackup=true;throw new Error(`Replacement failed (${error.message}); live backup preserved at ${backup}`,{cause:restoreError});}
      throw error;
    }
  }finally{
    if(!preserveBackup){
      try{fs.rmSync(workspace,{recursive:true,force:true});}
      catch(error){result.cleanupWarning=`Temporary swap directory remains at ${workspace}: ${error.message}`;}
    }
  }
  return result;
}
