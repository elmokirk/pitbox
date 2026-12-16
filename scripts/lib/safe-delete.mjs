// Skill deletes (plan 0.1.1, "Nothing gets lost"): before Pitbox deletes or replaces bytes, it saves them as a
// verified backup under registry/_backups and returns the one command that puts them back. Deletes are all or
// nothing: the folder is moved out of the way in one rename; if the clean-up fails, it is put back and named.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {copyPath,removePath} from './fs-safe.mjs';
import {atomicWriteFile,renameWithRetry} from './concurrency.mjs';
import {installTargets} from './harness-paths.mjs';

// The integrity records live in Pitbox's own area, never inside the saved bytes: a file inside a Skill is only data.
export const RECORDS='.records';
const NAME=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const BACKUP_ID=/^([a-z0-9]+(?:-[a-z0-9]+)*)-(\d{14})-([a-f0-9]{6})$/;
export const ASIDE_PREFIX='.pitbox-delete-';
const KEEP=3,MAX_AGE_MS=14*86400000;
const madeThisRun=new Set();
const CLOSE_HINT='Close programs that use files in this folder (agent, editor, antivirus, file indexer), then run the command again.';
const lstat=target=>fs.lstatSync(target,{throwIfNoEntry:false});
const posix=p=>p.split(path.sep).join('/');
const sameFsPath=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase()
  :path.resolve(a)===path.resolve(b);
const coded=(code,message,hint,extra={})=>Object.assign(new Error(message),{code,hint,...extra});
// Links are copied as links with their text unchanged, never followed (relative links stay relative).
const COPY={recursive:true,links:'verbatim'};

/** The printed restore command: one line, absolute path with forward slashes, quoted, works in every shell. */
export const restoreCommand=(backup,{replace=false}={})=>
  `pitbox restore "${posix(path.resolve(backup))}"${replace?' --replace':''}`;
export const backupsRoot=root=>path.join(root,'registry','_backups');
const recordFile=(root,name,id)=>path.join(backupsRoot(root),RECORDS,name,`${id}.json`);

// Tree listing of a folder or file: relative path -> {type, sha256 | link}. The backup record stores it.
export function treeRecord(target){
  const out={};
  const walk=(abs,rel)=>{
    const st=lstat(abs);
    if(st.isSymbolicLink())out[rel]={type:'link',link:fs.readlinkSync(abs)};
    else if(st.isDirectory()){
      out[rel]={type:'dir'};
      for(const name of fs.readdirSync(abs).sort())walk(path.join(abs,name),rel?`${rel}/${name}`:name);
    }else if(st.isFile())out[rel]={type:'file',sha256:createHash('sha256').update(fs.readFileSync(abs)).digest('hex')};
    else throw coded('unsafe-path',`Pitbox does not back up special files: "${abs}".`,
      'Move the special file out of the folder, then preview again.');
  };
  walk(target,'');
  return out;
}
export const sameRecord=(a,b)=>JSON.stringify(Object.entries(a).sort())===JSON.stringify(Object.entries(b).sort());

function labelFor(root,origin){
  const rel=path.relative(root,origin);
  return !rel.startsWith('..')&&!path.isAbsolute(rel)?'workspace':'copy';
}

// Backups rotate: keep the last three per Skill and label, and anything younger than 14 days.
// A backup made by this process is never pruned by it.
function prune(root,name,label){
  const folder=path.join(backupsRoot(root),name);
  const entries=(fs.existsSync(folder)?fs.readdirSync(folder):[]).flatMap(id=>{
    const match=id.match(BACKUP_ID);
    if(!match||match[1]!==label)return [];
    const time=Date.parse(match[2].replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/,'$1-$2-$3T$4:$5:$6Z'));
    return [{id,dir:path.join(folder,id),time}];
  }).sort((a,b)=>b.time-a.time||b.dir.localeCompare(a.dir));
  for(const entry of entries.slice(KEEP)){
    if(entry.time>=Date.now()-MAX_AGE_MS||madeThisRun.has(entry.dir))continue;
    try{
      removePath(entry.dir,{recursive:true,force:true});removePath(recordFile(root,name,entry.id),{force:true});
      for(const file of fs.existsSync(intentFolder(root))?fs.readdirSync(intentFolder(root)):[])
        if(file.startsWith(`${entry.id}-`))removePath(path.join(intentFolder(root),file),{force:true});
    }
    catch{/* rotation is best effort */}
  }
}

/**
 * Saves `origin` (a folder, file or link) as a verified backup without deleting it.
 * origin: an absolute path, or {path, name, label, replace}; name defaults to the folder name, label to workspace or copy.
 * Set replace when the original path will hold different bytes after this command.
 * Returns the restore step {origin, backup, command}, or null when nothing exists at origin.
 * Throws backup-failed when the backup cannot be made or verified; the caller then must not delete anything.
 */
export function saveBackup(root,origin){
  const spec=typeof origin==='string'?{path:origin}:origin;
  const source=path.resolve(spec.path);
  if(!lstat(source))return null;
  const name=spec.name||path.basename(source),label=spec.label||labelFor(root,source);
  if(!NAME.test(name)||!NAME.test(label))throw coded('backup-failed',`Pitbox cannot name a backup for "${source}".`,
    'Rename the folder to lowercase letters, digits and hyphens, then preview again.');
  const folder=path.join(backupsRoot(root),name);
  let backup,id;
  try{
    const base=backupsRoot(root);
    fs.mkdirSync(folder,{recursive:true});
    if(!fs.existsSync(path.join(base,'.gitignore')))atomicWriteFile(path.join(base,'.gitignore'),'*\n');
    const stamp=new Date().toISOString().replace(/\D/g,'').slice(0,14);
    do{id=`${label}-${stamp}-${randomBytes(3).toString('hex')}`;backup=path.join(folder,id);}while(lstat(backup));
    const files=treeRecord(source);
    copyPath(source,backup,COPY);
    if(!sameRecord(treeRecord(backup),files))throw new Error('the copy differs from its origin');
    const kind=lstat(source).isDirectory()?'dir':'entry';
    const record={version:2,id,name,label,origin:source,kind,created_at:new Date().toISOString(),files};
    atomicWriteFile(recordFile(root,name,id),JSON.stringify(record,null,2)+'\n');
  }catch(error){
    if(backup&&lstat(backup))try{removePath(backup,{recursive:true,force:true});}catch{/* the origin is untouched */}
    if(error.code==='backup-failed')throw error;
    throw coded('backup-failed',`Pitbox could not back up "${source}": ${error.message}.`,
      'Check free disk space and access to registry/_backups in the workspace, then preview again.',{cause:error});
  }
  madeThisRun.add(backup);
  prune(root,name,label);
  return {origin:source,backup,command:restoreCommand(backup,{replace:spec.replace})};
}

/**
 * Writes the integrity record for a backup another helper already made (the agent copy backups of sync, deactivate,
 * unsync and uninstall move or copy the folder themselves). files: the tree record of the origin taken before the
 * move or copy. The bytes now at backup must equal it. Returns the restore step {origin, backup, command}.
 * Throws backup-failed; the caller then must not delete or replace anything, or must put the folder back.
 */
export function recordBackup(root,{backup,origin,name,label,files}){
  const id=path.basename(backup);
  try{
    if(!NAME.test(name)||!BACKUP_ID.test(id)||id.match(BACKUP_ID)[1]!==label||!sameFsPath(path.dirname(backup),path.join(backupsRoot(root),name)))
      throw new Error('the backup is not named registry/_backups/<name>/<label>-<stamp>-<hex>');
    if(!sameRecord(treeRecord(backup),files))throw new Error('the backup differs from its origin');
    const kind=lstat(backup).isDirectory()&&!lstat(backup).isSymbolicLink()?'dir':'entry';
    const record={version:2,id,name,label,origin:path.resolve(origin),kind,created_at:new Date().toISOString(),files};
    atomicWriteFile(recordFile(root,name,id),JSON.stringify(record,null,2)+'\n');
  }catch(error){
    throw coded('backup-failed',`Pitbox could not record the backup of "${origin}": ${error.message}.`,
      'Check free disk space and access to registry/_backups in the workspace, then preview again.',{cause:error});
  }
  madeThisRun.add(backup);
  return {origin:path.resolve(origin),backup,command:restoreCommand(backup)};
}

/**
 * Deletes the origin of a saved step. All or nothing: the origin is moved aside in one rename (a file that another
 * program holds makes the rename fail and nothing changes), then the moved copy is deleted. If that fails, the copy
 * is moved back and completed from the backup. Errors carry `whole`: true only when the origin was checked to hold
 * its bytes again; otherwise the backup is the only full copy and must be kept and named.
 */
// Delete intents: written before the first rename, cleared when the run's result is reported (clearDeleteIntents),
// so a run killed after a delete still leaves a named way back for doctor and status.
const intents=new Set();
const intentFolder=root=>path.join(backupsRoot(root),RECORDS,'.pending');
const rootOfBackup=backup=>path.resolve(backup,'..','..','..','..');
function writeIntent(step){
  const file=path.join(intentFolder(rootOfBackup(step.backup)),`${path.basename(step.backup)}-${path.basename(step.origin)}.json`);
  try{atomicWriteFile(file,JSON.stringify({origin:step.origin,backup:step.backup,command:step.command,created_at:new Date().toISOString()}));intents.add(file);}
  catch{/* the backup itself is recorded; the intent only adds a hint */}
}
/** Called when the result of this run is reported: the printed output now names every restore step. */
export function clearDeleteIntents(){
  for(const file of intents){try{removePath(file,{force:true});}catch{/* a stale intent is ignored while its origin exists */}}
  intents.clear();
}
/** Deletes of earlier runs that were never reported: the origin is missing and the run's output never named it. */
export function unreportedDeletes(root){
  const folder=intentFolder(root);
  let files=[];
  try{files=fs.readdirSync(folder);}catch{return [];}
  return files.flatMap(file=>{
    if(intents.has(path.join(folder,file)))return [];
    try{const intent=JSON.parse(fs.readFileSync(path.join(folder,file),'utf8'));return lstat(intent.origin)?[]:[intent];}catch{return [];}
  });
}

export function deleteSaved(step){
  const source=step.origin;
  if(!lstat(source))return step;
  writeIntent(step);
  const aside=path.join(path.dirname(source),`${ASIDE_PREFIX}${path.basename(source)}-${randomBytes(4).toString('hex')}`);
  try{renameWithRetry(source,aside);}
  catch(error){
    throw coded('delete-blocked',`Pitbox could not delete "${source}": a program holds a file in it (${error.code||error.message}). `
      +'Nothing was deleted.',CLOSE_HINT,{path:source,whole:true});
  }
  try{removePath(aside,{recursive:true,force:true});}
  catch(error){
    let whole=false;
    try{
      renameWithRetry(aside,source);
      copyPath(step.backup,source,{...COPY,mode:'merge'});
      whole=sameRecord(treeRecord(source),treeRecord(step.backup));
    }catch{whole=false;}
    if(!whole)throw coded('delete-unverified',`Pitbox could not finish deleting "${source}" and could not put it back whole. `
      +`The verified backup "${step.backup}" keeps every byte.`,
    `Close programs that use the folder, delete any ${ASIDE_PREFIX}* folder next to it, then run: ${step.command} `
      +'and then the Next: line it prints.',{path:source,whole:false});
    // The cause keeps its own contract code (for example delete-unverified); the folder was checked to be whole again.
    throw coded(error.hint&&error.code?error.code:'delete-blocked',
      `Pitbox could not delete "${source}" (${error.code||error.message}); it put the folder back and checked its bytes.`,
      error.hint||CLOSE_HINT,{path:source,whole:true});
  }
  return step;
}

/** Forgets a backup that was made but not needed because its origin was checked to be whole. */
export function discardBackup(step){
  if(!step)return;
  madeThisRun.delete(step.backup);
  const id=path.basename(step.backup),name=path.basename(path.dirname(step.backup));
  const root=path.resolve(step.backup,'..','..','..','..');
  try{removePath(step.backup,{recursive:true,force:true});removePath(recordFile(root,name,id),{force:true});}
  catch{/* an unused backup is harmless */}
}

/**
 * Deletes `origin` after a verified backup (saveBackup, then deleteSaved). Returns the restore step
 * {origin, backup, command}, or null when nothing existed. If the backup fails, nothing is deleted; if the delete
 * fails and the origin was not checked whole, the error carries the step (`error.steps`) so the output names it.
 */
export function removeWithBackup(root,origin){
  const step=saveBackup(root,origin);
  if(!step)return null;
  try{return deleteSaved(step);}
  catch(error){
    if(error.whole)discardBackup(step);
    else error.steps=[step];
    throw error;
  }
}

/**
 * Reads and verifies a backup that Pitbox wrote: the path must be registry/_backups/<name>/<label>-<stamp>-<hex>
 * of this workspace, its record must come from Pitbox's record area and match name, label and id, and the bytes
 * must equal the record. Returns {backup, record}; throws backup-invalid otherwise.
 */
export function readBackup(root,backup){
  const dir=path.resolve(backup),rel=path.relative(backupsRoot(root),dir).split(path.sep);
  const [name,id]=rel,match=id?.match(BACKUP_ID);
  const invalid=message=>coded('backup-invalid',message,'Name a backup path exactly as Pitbox printed it after a delete or replace.');
  if(rel.length!==2||!NAME.test(name)||!match)throw invalid(`"${dir}" is not a Pitbox backup of this workspace.`);
  let record;
  try{record=JSON.parse(fs.readFileSync(recordFile(root,name,id),'utf8'));}
  catch{
    throw invalid(lstat(dir)?`"${dir}" has no Pitbox backup record; Pitbox restores only backups it recorded.`
      :`The backup "${dir}" no longer exists (backups rotate after 14 days, keeping the last three).`);
  }
  if(record?.version!==2||record.id!==id||record.name!==name||record.label!==match[1]||typeof record.origin!=='string'
    ||!path.isAbsolute(record.origin)||!record.files||typeof record.files!=='object')throw invalid(`The record of "${dir}" is damaged.`);
  let now;
  try{now=lstat(dir)&&treeRecord(dir);}catch{now=null;}
  if(!now||!sameRecord(now,record.files))throw coded('backup-invalid',
    `The backup "${dir}" fails its integrity check: its bytes differ from what Pitbox recorded.`,
    'Pitbox restores only verified bytes. Name another backup of the same origin, or inspect this folder yourself.');
  return {backup:dir,record};
}

/** The newest recorded backup of an origin, or null. */
export function latestBackup(root,name,origin){
  const dir=path.join(backupsRoot(root),RECORDS,name);
  const records=(fs.existsSync(dir)?fs.readdirSync(dir):[]).flatMap(file=>{
    try{return [JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'))];}catch{return [];}
  }).filter(record=>sameFsPath(record.origin,origin))
    .sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  if(!records[0])return null;
  const backup=path.join(backupsRoot(root),name,records[0].id);
  return {backup,command:restoreCommand(backup)};
}

/**
 * Folders a delete moved aside and never finished (the process died between the rename and the delete).
 * folders: the parent folders to look in (Skill category folders, agent folders). Returns {aside, origin, name,
 * origin_missing, restore} for each, restore being the newest backup's command when one exists.
 */
export function leftoverDeletes(root,folders){
  const found=[];
  for(const folder of new Set(folders)){
    let names=[];
    try{names=fs.readdirSync(folder);}catch{continue;}
    for(const entry of names){
      if(entry.startsWith('.pitbox-restore-')){
        found.push({aside:path.join(folder,entry),kind:'restore-staging',origin:null,name:null,origin_missing:false,restore:null});
        continue;
      }
      if(!entry.startsWith(ASIDE_PREFIX))continue;
      const name=entry.slice(ASIDE_PREFIX.length).replace(/-[a-f0-9]{8}$/,'');
      const origin=path.join(folder,name);
      found.push({aside:path.join(folder,entry),kind:'delete',origin,name,origin_missing:!lstat(origin),
        restore:latestBackup(root,name,origin)?.command||null});
    }
  }
  return found;
}

/** The folders where a delete may leave an aside folder: workspace Skill category folders and agent folders. */
export function deleteFolders(root,project){
  const skills=path.join(root,'skills'),folders=installTargets().map(target=>target.destination);
  if(project)folders.push(path.join(project,'.claude','skills'),path.join(project,'.agents','skills'));
  for(const stage of ['active','inbox','deprecated']){
    try{for(const category of fs.readdirSync(path.join(skills,stage)))folders.push(path.join(skills,stage,category));}catch{/* none */}
  }
  return folders;
}

/**
 * Warnings naming what an interrupted run left behind, each with the way to recover or clean it: a moved-aside folder
 * (.pitbox-delete-*), a restore staging folder (.pitbox-restore-*), a delete whose output was never printed.
 * name: only this Skill. project: also its .claude/skills and .agents/skills folders.
 */
export function leftoverWarnings(root,name,{project}={}){
  const left=leftoverDeletes(root,deleteFolders(root,project)).filter(item=>!name||item.name===name).map(item=>item.kind==='restore-staging'
    ?{type:'unfinished-restore',message:`An interrupted restore left the staging folder "${item.aside}".`,
      hint:'The backup is unchanged; delete the staging folder, then run the restore command again.'}
    :{type:'unfinished-delete',
      message:`An interrupted delete left "${item.aside}"; it holds the bytes of "${item.origin}"${item.origin_missing?', which is missing now':''}.`,
      hint:item.origin_missing&&item.restore?`Put the Skill back with: ${item.restore} Then delete the leftover folder.`
        :item.origin_missing?`Rename the leftover folder back to ${item.name}.`
          :'The Skill folder exists again; delete the leftover folder after a look at it.'});
  const unreported=unreportedDeletes(root).filter(intent=>!name||path.basename(intent.origin)===name).map(intent=>({type:'unreported-delete',
    message:`A run deleted "${intent.origin}" and stopped before it printed the result; the verified backup "${intent.backup}" holds its bytes.`,
    hint:`Put it back with: ${intent.command} If you meant to delete it, ignore this; it clears when that backup rotates.`}));
  return [...left,...unreported];
}
