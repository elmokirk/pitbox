import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {atomicWriteFile,renameWithRetry} from './concurrency.mjs';
import {copyPath,removePath} from './fs-safe.mjs';
import {isInstalledFile,skipNonInstalledEntry} from './copy-set.mjs';
import {walkFiles} from './hashing.mjs';
import {exactScanHash} from './scan-state.mjs';
import {MAX_DEPTH,MAX_FILES} from './skill-scan.mjs';
import {assertWritableTarget,directoryIdentity,isOwnTarget,targetDestination,unsupportedTarget} from './harness-paths.mjs';
import {backupInstall,backupReceipt,restoreInstall} from './target-install.mjs';
import {resolveHarnessEnv} from './harness-env.mjs';
import {installerEnv,nodeCliInvocation,runNodeCli} from './node-cli.mjs';
import {actionLock,root as cliRoot,SKILLS_CLI_TIMEOUT_MS,skillsCliSpec} from './cli/core.mjs';

const validName=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function ownsWorkspaceWriteLock(root){
  try{
    const file=path.join(root,'private','local','ui-actions.lock');
    const owner=JSON.parse(fs.readFileSync(file,'utf8'));
    return owner.pid===process.pid&&owner.host===os.hostname()&&Date.parse(owner.acquired_at)>=performance.timeOrigin;
  }catch{return false;}
}

// Intake, update and batch sync already own this lock. The shared write path
// also serves harness sync, which reaches it without an outer write lock.
export function takeInstallWorkspaceLock(root){
  if(path.relative(cliRoot,root))throw new Error('Installer writes require the selected workspace lock');
  return ownsWorkspaceWriteLock(root)?{release(){}}:actionLock('ui-actions.lock',{structured:true});
}

function assertInstallWorkspaceLock(root){
  if(!ownsWorkspaceWriteLock(root))throw new Error('Installer writes require the workspace write lock');
}

export function installSourceDir(root,name){
  if(!validName.test(name))throw new Error('Invalid install snapshot Skill name');
  return path.join(root,'registry','_install-src',name);
}

function lockEntry(name){
  const state=process.env.XDG_STATE_HOME;
  const dir=state?path.resolve(state,'skills'):path.dirname(targetDestination('agents'));
  try{
    const lock=JSON.parse(fs.readFileSync(path.join(dir,'.skill-lock.json'),'utf8'));
    if(!lock.skills||typeof lock.skills!=='object'||Array.isArray(lock.skills))throw new Error('Invalid installer lock');
    return Object.hasOwn(lock.skills,name)?lock.skills[name]:null;
  }catch(error){
    if(error.code==='ENOENT')return null;
    throw error;
  }
}

function pointsTo(entry,dir){
  return entry?.sourceType==='local'&&typeof entry.source==='string'&&path.isAbsolute(entry.source)&&
    path.relative(dir,entry.source)==='';
}

function wasServed(entry,name){
  if(entry?.sourceType!=='local'||typeof entry.source!=='string')return false;
  const source=entry.source.replaceAll('\\','/');
  const parent=path.posix.dirname(source);
  return path.posix.basename(source)===name&&(parent.endsWith('/registry/_install-src')||isLegacySource(entry));
}

function isLegacySource(entry){
  if(entry?.sourceType!=='local'||typeof entry.source!=='string')return false;
  return /(?:^|\/)pitbox-install-source-[A-Za-z0-9]{6}(?:\/[^/]+)?$/.test(entry.source.replaceAll('\\','/'));
}

function assertSnapshotParent(root,snapshot){
  const relative=path.relative(directoryIdentity(root),directoryIdentity(path.dirname(snapshot)));
  if(relative!==path.join('registry','_install-src'))throw new Error('Install snapshot folder must be an ordinary workspace directory');
}

function installTransaction(snapshot){
  return path.join(path.dirname(snapshot),'.pitbox-src-'+path.basename(snapshot));
}

function pendingSnapshotEntry(snapshot){
  const transaction=installTransaction(snapshot);
  if(!fs.lstatSync(transaction,{throwIfNoEntry:false})?.isDirectory())return;
  const journal=path.join(transaction,'entry.json');
  if(fs.lstatSync(journal,{throwIfNoEntry:false})?.isFile())return JSON.parse(fs.readFileSync(journal,'utf8'));
}

export function needsInstallSource(root,name,sourceDir){
  const entry=lockEntry(name),snapshot=installSourceDir(root,name);
  assertSnapshotParent(root,snapshot);
  const oldEntry=pendingSnapshotEntry(snapshot);
  // A killed installer may have copied the reviewed bytes before recording them.
  // Plan a refresh before journal recovery removes the evidence of that interrupted copy.
  if(oldEntry!==undefined&&sameEntry(oldEntry,entry)&&!foreignInstallerEntry(root,name))return true;
  if(!wasServed(entry,name))return false;
  if(isLegacySource(entry))return true;
  if(!pointsTo(entry,snapshot))return false;
  if(!fs.lstatSync(snapshot,{throwIfNoEntry:false})?.isDirectory()||!fs.existsSync(path.join(snapshot,'SKILL.md')))return true;
  return exactScanHash(snapshot)!==exactScanHash(sourceDir,undefined,skipNonInstalledEntry);
}

function installerOptions(extraEnv){
  const env=resolveHarnessEnv({...installerEnv(),...extraEnv});
  if(env.XDG_STATE_HOME)env.XDG_STATE_HOME=path.resolve(env.XDG_STATE_HOME);
  return {timeout:SKILLS_CLI_TIMEOUT_MS,encoding:'utf8',env};
}

export function foreignInstallerEntry(root,name){
  const entry=lockEntry(name);
  return entry&&!pointsTo(entry,installSourceDir(root,name))&&!isLegacySource(entry)?entry:null;
}

// Include the original installer's source and bytes without recording its private paths.
export function installerEntryDigest(entry){
  const fields=['sourceType','source','sourceUrl','skillPath','ref','skillFolderHash','installedAt','updatedAt'];
  return createHash('sha256').update(JSON.stringify(fields.map(field=>entry[field]))).digest('hex');
}

function resolvedPackage(stdout){
  const {bin,cwd}=JSON.parse(stdout);
  const cache=typeof bin==='string'&&path.isAbsolute(bin)&&path.dirname(path.dirname(bin));
  if(!cache||path.basename(bin)!=='.bin'||path.basename(path.dirname(bin))!=='node_modules'||
    !/^[a-f0-9]+$/i.test(path.basename(cache))||path.basename(path.dirname(cache))!=='_npx')
    throw new Error('npm did not expose a cache package');
  if(typeof cwd!=='string'||!path.isAbsolute(cwd)||!path.basename(cwd).startsWith('pitbox-npm-'))
    throw new Error('npm used an unexpected working directory');
  return {dir:path.join(path.dirname(bin),'skills'),cwd};
}

let resolvedInstaller;
// offline: resolve from the npm cache only (doctor); cache:false leaves the memoized runner untouched.
export function resolveSkillsInstaller({progress=false,offline=false,cache=true}={}){
  if(resolvedInstaller)return resolvedInstaller;
  const keep=runner=>cache?(resolvedInstaller=runner):runner;
  try{
    // An explicitly configured debug runner replaces npm entirely for offline fixtures.
    if(process.env.PITBOX_DEBUG==='1'&&process.env.PITBOX_NPM_CLI_DIR){
      nodeCliInvocation('npx',[]);
      return keep((args,env)=>runNodeCli('npx',[...(offline?['--offline']:[]),skillsCliSpec,...args],installerOptions(env)));
    }
    if(progress)console.error(`Resolving ${skillsCliSpec} through npm. First use may take a moment.`);
    const windows=process.platform==='win32';
    // npm adds ancestor bins to PATH. Use the running Node to report paths as UTF-8 JSON.
    // cmd strips the outer quotes from a command starting with a quoted executable.
    const node=windows?'if defined PITBOX_RESOLVER_NODE "%PITBOX_RESOLVER_NODE%"':'"$PITBOX_RESOLVER_NODE"';
    const report="process.stdout.write(JSON.stringify({bin:process.env.PATH.split(require('node:path').delimiter)[0],cwd:process.cwd()}))";
    const command=`${node} -e "${report}"`;
    const shell=windows
      ?path.join(process.env.SystemRoot||'C:\\Windows','System32','cmd.exe'):'/bin/sh';
    if(!path.isAbsolute(shell))throw new Error('npm requires an absolute script shell');
    const options=installerOptions({PITBOX_RESOLVER_NODE:process.execPath});
    const result=runNodeCli('npx',['--yes',...(offline?['--offline']:[]),'--package',skillsCliSpec,'--script-shell',shell,'--call',command],options);
    if(result.status!==0){
      const code=result.stderr?.match(/^npm (?:error|ERR!) code ([A-Z][A-Z0-9_]+)$/m)?.[1];
      throw Object.assign(new Error('npm could not resolve the package'),{npmCode:code});
    }
    const {dir,cwd}=resolvedPackage(result.stdout);
    const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
    const entry=fs.realpathSync.native(path.join(dir,'dist','cli.mjs'));
    if(pkg.name!=='skills'||`skills@${pkg.version}`!==skillsCliSpec||
      path.relative(fs.realpathSync.native(dir),entry)!==path.join('dist','cli.mjs')||!fs.statSync(entry).isFile())
      throw new Error('npm resolved an unexpected installer entry');
    return keep((args,env)=>spawnSync(process.execPath,[entry,...args],{...installerOptions(env),cwd,shell:false}));
  }catch(error){
    const reason=error.npmCode?` (npm ${error.npmCode})`:'';
    throw Object.assign(new Error(`Could not resolve the pinned installer ${skillsCliSpec}${reason}.`,{cause:error}),{
      code:'sync-failed',hint:'Check the npm cache or registry access, then preview and retry.'
    });
  }
}

function sameEntry(left,right){
  return JSON.stringify(left)===JSON.stringify(right);
}

function recoverSnapshot(root,name){
  const snapshot=installSourceDir(root,name),transaction=installTransaction(snapshot);
  const previous=path.join(transaction,'backup'),current=lockEntry(name),before=pendingSnapshotEntry(snapshot);
  if(pointsTo(current,snapshot)&&sameEntry(before,current)&&fs.existsSync(previous)){
    removePath(snapshot,{recursive:true,force:true});
    renameWithRetry(previous,snapshot);
  }
  if(!pointsTo(current,snapshot))removePath(snapshot,{recursive:true,force:true});
  removePath(transaction,{recursive:true,force:true});
}

// Called by a writer holding the workspace lock. A killed process leaves its journal
// intact so the next writer can keep the committed source or restore the previous one.
export function recoverInstallSnapshots(root,names){
  assertInstallWorkspaceLock(root);
  for(const name of names){
    const snapshot=installSourceDir(root,name);
    assertSnapshotParent(root,snapshot);
    if(fs.lstatSync(installTransaction(snapshot),{throwIfNoEntry:false})?.isDirectory())recoverSnapshot(root,name);
  }
}

export function withInstallSnapshot(root,sourceDir,name,verify,run){
  assertInstallWorkspaceLock(root);
  const snapshot=installSourceDir(root,name),folder=path.dirname(snapshot);
  if(foreignInstallerEntry(root,name))throw Object.assign(new Error(`${name} has a foreign installer lock entry.`),{
    code:'foreign-installer-entry',hint:'Review removal through the original installer, then preview sync again.'
  });
  assertSnapshotParent(root,snapshot);
  if(fs.lstatSync(snapshot,{throwIfNoEntry:false})?.isSymbolicLink())
    throw new Error('Install snapshot must be an ordinary workspace directory');
  recoverSnapshot(root,name);
  const before=lockEntry(name);
  walkFiles(sourceDir,(file,entry)=>{
    if(!entry.isFile())throw new Error(`Install snapshot refuses links and special files: ${file}`);
  },{skip:skipNonInstalledEntry,maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});
  fs.mkdirSync(folder,{recursive:true});
  const ignore=path.join(folder,'.gitignore');
  if(!fs.existsSync(ignore))atomicWriteFile(ignore,'*\n');
  const transaction=installTransaction(snapshot);
  const candidate=path.join(transaction,'candidate'),backup=path.join(transaction,'backup');
  fs.mkdirSync(transaction);
  let result;
  try{
    copyPath(sourceDir,candidate,{recursive:true,links:'skip',
      filter:file=>file===sourceDir||isInstalledFile(path.relative(sourceDir,file))});
    verify(candidate);
    atomicWriteFile(path.join(transaction,'entry.json'),JSON.stringify(before));
    if(fs.existsSync(snapshot))renameWithRetry(snapshot,backup);
    renameWithRetry(candidate,snapshot);
    result=run(snapshot);
    if(before&&!pointsTo(lockEntry(name),snapshot)&&result.status===0)
      result={...result,status:1,error:new Error('The pinned installer did not update its source entry.')};
    return result;
  }finally{
    // A successful CLI call may leave an identical entry (the timestamp can coincide).
    if(result?.status===0&&pointsTo(lockEntry(name),snapshot))removePath(backup,{recursive:true,force:true});
    recoverSnapshot(root,name);
  }
}

function removeInstallerCopy(name,target,origin,run){
  // Universal agents can cause the remover to retain its canonical folder.
  if(target==='agents')removePath(origin,{recursive:true,force:true});
  const shared=targetDestination('agents');
  const env=target==='claude-code'&&fs.lstatSync(path.join(shared,name),{throwIfNoEntry:false})
    ?{CODEX_HOME:path.dirname(shared)}:{};
  const result=run(['remove','--skill',name,'-g','-y','--no-config','-a',target==='agents'?'codex':target],env);
  if(result.status!==0||fs.lstatSync(origin,{throwIfNoEntry:false}))
    throw new Error(`The pinned installer could not remove ${name} from ${target} (exit ${result.status??'unknown'}).`);
}

export function discardFailedInstall(root,name,target,origin){
  assertInstallWorkspaceLock(root);
  const snapshot=installSourceDir(root,name);
  if(!pointsTo(lockEntry(name),snapshot)){
    removePath(origin,{recursive:true,force:true});
    return;
  }
  assertSnapshotParent(root,snapshot);
  removeInstallerCopy(name,target,origin,resolveSkillsInstaller());
  if(!lockEntry(name))removePath(snapshot,{recursive:true,force:true});
}

// True when the pinned installer's lock entry says it served this Skill (then its own remove must drop the entry).
export function installerServed(name,target){
  target=target==='codex'?'agents':target;
  return !isOwnTarget(target)&&wasServed(lockEntry(name),name);
}

export function uninstallTarget(root,name,target){
  const lock=takeInstallWorkspaceLock(root);
  try{return uninstallLockedTarget(root,name,target);}
  finally{lock.release();}
}

function uninstallLockedTarget(root,name,target){
  const snapshot=installSourceDir(root,name);
  target=target==='codex'?'agents':target;
  assertWritableTarget(target);
  const destination=targetDestination(target);
  if(!destination)throw unsupportedTarget([target]);
  const origin=path.join(destination,name);
  if(!fs.lstatSync(origin,{throwIfNoEntry:false})){
    recoverInstallSnapshots(root,[name]);
    return {target,removed:false,origin};
  }
  const entry=isOwnTarget(target)?null:lockEntry(name);
  const owned=wasServed(entry,name)||isLegacySource(entry);
  const run=owned?resolveSkillsInstaller():null;
  recoverInstallSnapshots(root,[name]);
  const prune=pointsTo(entry,snapshot);
  if(prune)assertSnapshotParent(root,snapshot);
  // Universal agents can cause the pinned remover to retain its canonical folder.
  // Move that selected copy to its backup first, then let the remover update its lock.
  const moved=owned&&target==='agents';
  const backup=backupInstall(root,name,target,origin,{copy:!moved,allowLink:true});
  if(!backup)throw new Error(`Cannot verify a backup of ${origin}`);
  try{
    if(run)removeInstallerCopy(name,target,origin,run);
    else removePath(origin,{recursive:true});
  }catch(error){
    try{restoreInstall(origin,backup,root);}
    catch(restoreError){throw new Error(`Removal failed and the copy could not be restored. Backup: ${backup}`,{cause:restoreError});}
    throw error;
  }
  if(prune&&!lockEntry(name)){
    assertSnapshotParent(root,snapshot);
    removePath(snapshot,{recursive:true,force:true});
  }
  return {target,removed:true,origin,...backupReceipt(root,name,target,backup)};
}
