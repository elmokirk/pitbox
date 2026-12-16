import fs from 'node:fs';
import {copyPath,removePath} from './fs-safe.mjs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {walkFiles,hashFile,sha256} from './hashing.mjs';
import {directoryIdentity,assertWritableTarget,installTargetInfo,targetDestination,OWN_TARGET_IDS,HARNESS_PATHS,targetFolderMissing} from './harness-paths.mjs';
import {atomicWriteFile,renameWithRetry} from './concurrency.mjs';
import {isInstalledFile,skipNonInstalledEntry} from './copy-set.mjs';
import {replaceDirectoryFromCopy} from './directory-swap.mjs';
import {recordBackup,restoreCommand,treeRecord} from './safe-delete.mjs';

export const backupPlan=(name,target)=>`registry/_backups/${name}/${target}-<yyyymmddHHMMss>-<6 hex>`;
function backupRoot(workspaceRoot,name){
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))throw new Error('Invalid backup Skill name');
  const folder=path.join(workspaceRoot,'registry','_backups',name);
  const relative=path.relative(directoryIdentity(workspaceRoot),directoryIdentity(folder));
  if(relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Backup directory escapes the workspace');
  return folder;
}
// Caller holds its command's existing lock; this helper never acquires another one.
export function backupInstall(workspaceRoot,name,target,destination,{copy=false,allowLink=false}={}){
  assertWritableTarget(target);
  if(!installTargetInfo(target))throw new Error('Invalid backup target');
  const stat=fs.lstatSync(destination,{throwIfNoEntry:false});
  if(!stat||stat.isSymbolicLink()&&!allowLink)return null;
  if(!stat.isSymbolicLink())treeFiles(destination);
  // The integrity record that pitbox restore verifies: taken from the origin before it is moved or copied.
  const files=treeRecord(destination);
  const copyOptions={recursive:true,...(stat.isSymbolicLink()?{verbatimSymlinks:true}:{})};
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
    if(copy){
      if(stat.isSymbolicLink())fs.rmdirSync(backup);
      copyPath(destination,backup,copyOptions);
    }
    else{
      fs.rmdirSync(backup);
      owned=false;
      try{renameWithRetry(destination,backup);}
      catch(error){
        if(error.code!=='EXDEV')throw error;
        if(!stat.isSymbolicLink())fs.mkdirSync(backup);
        owned=true;
        copyPath(destination,backup,copyOptions);
        complete=true;
        try{removePath(destination,{recursive:true});}
        catch(removeError){
          try{restoreInstall(destination,backup,workspaceRoot);}
          catch(restoreError){throw new Error(`Backup preserved at ${backup}; restore failed: ${restoreError.message}`,{cause:restoreError});}
          throw new Error(`Could not remove installed copy; restored from ${backup}`,{cause:removeError});
        }
      }
    }
  }catch(error){
    // A failed remove may have partially removed the original; retain its complete backup.
    if(owned&&!complete)removePath(backup,{recursive:true,force:true});
    throw error;
  }
  // The record names the configured agent folder, so the printed restore step passes restore's folder check.
  const configured=targetDestination(target),origin=configured&&path.basename(destination)===name?path.join(configured,name):destination;
  try{recordBackup(workspaceRoot,{backup,origin,name,label:target,files});}
  catch(error){
    // No verified record, no destructive step: a moved copy goes back to its place, a copy is dropped.
    if(!fs.lstatSync(destination,{throwIfNoEntry:false}))renameWithRetry(backup,destination);
    else removePath(backup,{recursive:true,force:true});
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
    try{copyPath(destination,backup,{recursive:true});}
    catch(error){removePath(backup,{recursive:true,force:true});throw error;}
    return backup;
  }
}
function swapInstalledDirectory({destination,...options}){
  // Both paths traverse the same agent folder mount or junction.
  const stagingRoot=path.join(path.dirname(destination),'.pitbox-swaps');
  const staging=fs.lstatSync(stagingRoot,{throwIfNoEntry:false});
  if(staging&&!staging.isDirectory())throw new Error('Install swap staging must be an ordinary directory');
  try{return replaceDirectoryFromCopy({...options,destination,stagingRoot});}
  finally{
    if(fs.existsSync(stagingRoot)&&fs.readdirSync(stagingRoot).length===0)removePath(stagingRoot,{recursive:true});
  }
}

export function restoreInstall(destination,backup,workspaceRoot){
  const copy=(source,dest)=>copyPath(source,dest,{recursive:true,verbatimSymlinks:true});
  if(fs.existsSync(destination))return swapInstalledDirectory({source:backup,destination,readRoot:workspaceRoot,copy});
  const staging=fs.mkdtempSync(path.join(path.dirname(destination),'.pitbox-restore-'));
  try{copy(backup,path.join(staging,'copy'));renameWithRetry(path.join(staging,'copy'),destination);}
  finally{removePath(staging,{recursive:true,force:true});}
}
export function pruneInstallBackups(workspaceRoot,name,target){
  const folder=backupRoot(workspaceRoot,name);
  if(!fs.existsSync(folder))return [];
  const pattern=new RegExp(`^${target}-(\\d{14})-[a-f0-9]{6}$`);
  const entries=fs.readdirSync(folder,{withFileTypes:true}).flatMap(entry=>{
    const stamp=entry.name.match(pattern)?.[1];
    if(!stamp||!entry.isDirectory()&&!entry.isSymbolicLink())return [];
    const time=Date.parse(`${stamp.slice(0,4)}-${stamp.slice(4,6)}-${stamp.slice(6,8)}T${stamp.slice(8,10)}:${stamp.slice(10,12)}:${stamp.slice(12,14)}Z`);
    return [{dir:path.join(folder,entry.name),time}];
  }).sort((a,b)=>b.time-a.time||b.dir.localeCompare(a.dir));
  const pruned=[];
  for(const entry of entries.slice(3))if(entry.time<Date.now()-14*86400000){
    removePath(entry.dir,{recursive:true});
    pruned.push(path.relative(workspaceRoot,entry.dir).replaceAll(path.sep,'/'));
  }
  return pruned;
}
// backup: absolute, or relative to root (the backup_dir of a receipt). The command is the one pitbox restore accepts.
export function installRestoreStep(origin,backup,{replace=false,root}={}){
  const absolute=root?path.resolve(root,backup):path.resolve(backup);
  return {origin,backup:absolute,command:`${restoreCommand(absolute)}${replace?' --replace':''}`};
}
export function backupReceipt(workspaceRoot,name,target,backup){
  return {target,backup_dir:backup?path.relative(workspaceRoot,backup).replaceAll(path.sep,'/'):null,pruned_backups:pruneInstallBackups(workspaceRoot,name,target)};
}

function treeFiles(dir,{install=false}={}){
  const files=new Map();let bytes=0;
  if(fs.lstatSync(dir).isSymbolicLink())throw new Error('Native copies require an ordinary directory, not a link');
  walkFiles(dir,(file,entry)=>{
    if(!entry.isFile())throw new Error('Native copies refuse links and special files');
    bytes+=fs.statSync(file).size;
    if(bytes>64*1024*1024)throw new Error('Install tree exceeds 64 MiB');
    const rel=path.relative(dir,file).replaceAll(path.sep,'/');
    files.set(rel,{file,hash:hashFile(file)});
  },{skip:install?skipNonInstalledEntry:undefined,maxDepth:32,maxFiles:10000});
  return files;
}
export function replacementDiff(installed,source){
  const old=treeFiles(installed),next=treeFiles(source,{install:true});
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
  treeFiles(source,{install:true});
  if(!info.available)throw targetFolderMissing(target);
  let backup=null;
  const present=fs.existsSync(destination);
  if(present&&fs.lstatSync(destination).isSymbolicLink())throw new Error('Native install refuses to overwrite a link');
  if(present)treeFiles(destination);
  // Prepare the full copy before moving the reviewed installation out of its folder.
  fs.mkdirSync(info.destination,{recursive:true});
  const staging=fs.mkdtempSync(path.join(info.destination,'.pitbox-install-'));
  try{
    copyPath(source,staging,{recursive:true,links:'skip',filter:file=>file===source||isInstalledFile(path.relative(source,file))});
    checkCopy?.(staging);
    if(present)backup=backupInstall(workspaceRoot,name,target,destination,{copy:true});
    beforeWrite?.(staging);
    if(present)swapInstalledDirectory({source:staging,destination,readRoot:workspaceRoot,copy:renameWithRetry});
    else renameWithRetry(staging,destination);
  }finally{removePath(staging,{recursive:true,force:true});}
  return backupReceipt(workspaceRoot,name,target,backup);
}
export function doubleVisibilityWarnings(name,targets,installations,{remove=[]}={}){
  const copies=installations.get(name)?.perHarness||{};
  const remains=id=>!remove.includes(id)&&(targets.includes(id)||!!copies[id]);
  return remains('agents')?OWN_TARGET_IDS.filter(id=>remains(id)&&directoryIdentity(installTargetInfo(id).destination)!==directoryIdentity(installTargetInfo('agents').destination)).map(id=>({type:'double-visibility',message:`${HARNESS_PATHS[id].label} will see two copies of ${name} (General agents and its own folder).`})) : [];
}
