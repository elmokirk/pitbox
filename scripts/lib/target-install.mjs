import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {walkFiles,hashFile,sha256} from './hashing.mjs';
import {directoryIdentity,assertWritableTarget,installTargetInfo,OWN_TARGET_IDS,HARNESS_PATHS,targetFolderMissing} from './harness-paths.mjs';
import {atomicWriteFile,renameWithRetry} from './concurrency.mjs';
import {replaceDirectoryFromCopy} from './directory-swap.mjs';

export const backupPlan=(name,target)=>`registry/_backups/${name}/${target}-<yyyymmddHHMMss>-<6 hex>`;
function backupRoot(workspaceRoot,name){
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))throw new Error('Invalid backup Skill name');
  const folder=path.join(workspaceRoot,'registry','_backups',name);
  const relative=path.relative(directoryIdentity(workspaceRoot),directoryIdentity(folder));
  if(relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Backup directory escapes the workspace');
  return folder;
}
// Caller holds its command's existing lock; this helper never acquires another one.
export function backupInstall(workspaceRoot,name,target,destination,{copy=false}={}){
  assertWritableTarget(target);
  if(!installTargetInfo(target))throw new Error('Invalid backup target');
  if(!fs.existsSync(destination)||fs.lstatSync(destination).isSymbolicLink())return null;
  treeFiles(destination);
  const folder=backupRoot(workspaceRoot,name),base=path.dirname(folder);
  fs.mkdirSync(folder,{recursive:true});
  const ignore=path.join(base,'.gitignore');
  if(!fs.existsSync(ignore))atomicWriteFile(ignore,'*\n');
  const stamp=new Date().toISOString().replace(/\D/g,'').slice(0,14);
  // mkdir is exclusive: retry a random collision rather than merging two backups.
  let backup;
  for(;;){
    backup=path.join(folder,`${target}-${stamp}-${randomBytes(3).toString('hex')}`);
    try{fs.mkdirSync(backup);break;}catch(error){if(error.code!=='EEXIST')throw error;}
  }
  let owned=true,complete=false;
  try{
    if(copy)fs.cpSync(destination,backup,{recursive:true});
    else{
      fs.rmdirSync(backup);
      owned=false;
      try{renameWithRetry(destination,backup);}
      catch(error){
        if(error.code!=='EXDEV')throw error;
        fs.mkdirSync(backup);owned=true;
        fs.cpSync(destination,backup,{recursive:true});
        complete=true;
        try{fs.rmSync(destination,{recursive:true});}
        catch(removeError){
          try{restoreInstall(destination,backup,workspaceRoot);}
          catch(restoreError){throw new Error(`Backup preserved at ${backup}; restore failed: ${restoreError.message}`,{cause:restoreError});}
          throw new Error(`Could not remove installed copy; restored from ${backup}`,{cause:removeError});
        }
      }
    }
  }catch(error){
    // A failed remove may have partially removed the original; retain its complete backup.
    if(owned&&!complete)fs.rmSync(backup,{recursive:true,force:true});
    throw error;
  }
  return backup;
}
// Copies outside the global install targets (project folders): same backup folder, label instead of a target id.
export function backupCopy(workspaceRoot,name,label,destination){
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(label))throw new Error('Invalid backup label');
  if(!fs.existsSync(destination)||fs.lstatSync(destination).isSymbolicLink())return null;
  const folder=backupRoot(workspaceRoot,name),ignore=path.join(path.dirname(folder),'.gitignore');
  fs.mkdirSync(folder,{recursive:true});
  if(!fs.existsSync(ignore))atomicWriteFile(ignore,'*\n');
  const stamp=new Date().toISOString().replace(/\D/g,'').slice(0,14);
  for(;;){
    const backup=path.join(folder,`${label}-${stamp}-${randomBytes(3).toString('hex')}`);
    try{fs.mkdirSync(backup);}catch(error){if(error.code==='EEXIST')continue;throw error;}
    try{fs.cpSync(destination,backup,{recursive:true});}
    catch(error){fs.rmSync(backup,{recursive:true,force:true});throw error;}
    return backup;
  }
}
export function restoreInstall(destination,backup,workspaceRoot){
  const copy=(source,dest)=>fs.cpSync(source,dest,{recursive:true});
  if(fs.existsSync(destination))return replaceDirectoryFromCopy({source:backup,destination,readRoot:workspaceRoot,stagingRoot:workspaceRoot?path.join(path.dirname(destination),'.pitbox-swaps'):path.dirname(destination),copy});
  const staging=fs.mkdtempSync(path.join(path.dirname(destination),'.pitbox-restore-'));
  try{copy(backup,path.join(staging,'copy'));renameWithRetry(path.join(staging,'copy'),destination);}
  finally{fs.rmSync(staging,{recursive:true,force:true});}
}
export function pruneInstallBackups(workspaceRoot,name,target){
  const folder=backupRoot(workspaceRoot,name);
  if(!fs.existsSync(folder))return [];
  const pattern=new RegExp(`^${target}-(\\d{14})-[a-f0-9]{6}$`);
  const entries=fs.readdirSync(folder,{withFileTypes:true}).flatMap(entry=>{
    const stamp=entry.name.match(pattern)?.[1];
    if(!stamp||!entry.isDirectory()||entry.isSymbolicLink())return [];
    const time=Date.parse(`${stamp.slice(0,4)}-${stamp.slice(4,6)}-${stamp.slice(6,8)}T${stamp.slice(8,10)}:${stamp.slice(10,12)}:${stamp.slice(12,14)}Z`);
    return [{dir:path.join(folder,entry.name),time}];
  }).sort((a,b)=>b.time-a.time||b.dir.localeCompare(a.dir));
  const pruned=[];
  for(const entry of entries.slice(3))if(entry.time<Date.now()-14*86400000){
    fs.rmSync(entry.dir,{recursive:true});
    pruned.push(path.relative(workspaceRoot,entry.dir).replaceAll(path.sep,'/'));
  }
  return pruned;
}
export function backupReceipt(workspaceRoot,name,target,backup){
  return {target,backup_dir:backup?path.relative(workspaceRoot,backup).replaceAll(path.sep,'/'):null,pruned_backups:pruneInstallBackups(workspaceRoot,name,target)};
}

function treeFiles(dir){
  const files=new Map();let bytes=0;
  if(fs.lstatSync(dir).isSymbolicLink())throw new Error('Native copies require an ordinary directory, not a link');
  walkFiles(dir,(file,entry)=>{
    if(!entry.isFile())throw new Error('Native copies refuse links and special files');
    bytes+=fs.statSync(file).size;
    if(bytes>64*1024*1024)throw new Error('Install tree exceeds 64 MiB');
    const rel=path.relative(dir,file).replaceAll(path.sep,'/');
    files.set(rel,{file,hash:hashFile(file)});
  },{maxDepth:32,maxFiles:10000});
  return files;
}
export function replacementDiff(installed,source){
  const old=treeFiles(installed),next=treeFiles(source);
  const added=[],removed=[],changed=[];
  for(const [rel,row] of next){
    if(!old.has(rel))added.push(rel);
    else if(old.get(rel).hash!==row.hash)changed.push(rel);
  }
  for(const rel of old.keys())if(!next.has(rel))removed.push(rel);
  added.sort();removed.sort();changed.sort();
  const fingerprint=files=>sha256(JSON.stringify([...files].map(([rel,row])=>[rel,row.hash]).sort(([a],[b])=>a.localeCompare(b))));
  return {added,removed,changed,installed_sha256:fingerprint(old),workspace_sha256:fingerprint(next),counts:{added:added.length,removed:removed.length,changed:changed.length}};
}
export function nativeInstall(source,target,name,{workspaceRoot,checkCopy,beforeWrite}={}){
  assertWritableTarget(target);
  const info=installTargetInfo(target),destination=path.join(info.destination,name);
  const files=treeFiles(source);
  if(!info.available)throw targetFolderMissing(target);
  let backup=null;
  const present=fs.existsSync(destination);
  if(present&&fs.lstatSync(destination).isSymbolicLink())throw new Error('Native install refuses to overwrite a link');
  if(present)treeFiles(destination);
  // Prepare the full copy before moving the reviewed installation out of its folder.
  fs.mkdirSync(info.destination,{recursive:true});
  const staging=fs.mkdtempSync(path.join(info.destination,'.pitbox-install-'));
  try{
    for(const [rel,{file}] of files){
      const out=path.join(staging,rel);fs.mkdirSync(path.dirname(out),{recursive:true});
      fs.copyFileSync(file,out);
    }
    checkCopy?.(staging);
    if(present)backup=backupInstall(workspaceRoot,name,target,destination,{copy:true});
    beforeWrite?.(staging);
    if(present)replaceDirectoryFromCopy({source:staging,destination,readRoot:workspaceRoot,
      stagingRoot:path.join(info.destination,'.pitbox-swaps'),copy:renameWithRetry});
    else renameWithRetry(staging,destination);
  }finally{fs.rmSync(staging,{recursive:true,force:true});}
  return backupReceipt(workspaceRoot,name,target,backup);
}
export function doubleVisibilityWarnings(name,targets,installations,{remove=[]}={}){
  const copies=installations.get(name)?.perHarness||{};
  const remains=id=>!remove.includes(id)&&(targets.includes(id)||!!copies[id]);
  return remains('agents')?OWN_TARGET_IDS.filter(id=>remains(id)&&directoryIdentity(installTargetInfo(id).destination)!==directoryIdentity(installTargetInfo('agents').destination)).map(id=>({type:'double-visibility',message:`${HARNESS_PATHS[id].label} will see two copies of ${name} (General agents and its own folder).`})) : [];
}
