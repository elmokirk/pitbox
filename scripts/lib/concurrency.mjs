import {execFileSync} from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import {removePath} from './fs-safe.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {installTargets} from './harness-paths.mjs';
import {busyHints,operationBusy} from './operations.mjs';
import {historyLockTaken,recordWrite} from './history.mjs';

export const LOCK_STALE_MS = 30000;
// Which process ids a lock's pid refers to: Windows, WSL and other Linux or macOS systems each have their own.
const PID_NAMESPACE=process.platform==='linux'&&/microsoft/i.test(os.release())?'linux-wsl':process.platform;
export const ACTION_LOCK_STALE_MS=5*60*1000;
const RENAME_ATTEMPTS = 5;
export const workspaceSwapFile=root=>path.join(root,'private','local','skill-swap.json');
function readSwap(root){
  let raw;
  try{raw=fs.readFileSync(workspaceSwapFile(root),'utf8');}
  catch(error){if(!['ENOENT','ENOTDIR'].includes(error.code))throw error;return null;}
  try{return JSON.parse(raw);}
  catch{console.error('WARN ignoring corrupt Skill swap marker.');return null;}
}

export function alive(pid){
  if(!Number.isSafeInteger(pid)||pid<=0)return false;
  try{
    process.kill(pid,0);
    if(process.platform==='linux'){
      const stat=fs.readFileSync('/proc/'+pid+'/stat','utf8');
      return stat[stat.lastIndexOf(')')+2]!=='Z';
    }
    return true;
  }catch(error){return !['ENOENT','ESRCH'].includes(error.code);}
}

function swapLocation(root,marker){
  if(typeof marker?.destination!=='string')return;
  const destination=path.resolve(root,marker.destination);
  const parent=path.dirname(destination);
  const skills=path.join(root,'skills');
  const relative=path.relative(skills,destination);
  if(!path.isAbsolute(marker.destination)&&relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)){
    return {destination,staging:['private/local/swaps','registry/_edits'].map(area=>path.join(root,area))};
  }
  if(installTargets().some(target=>!path.relative(target.destination,parent))&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path.basename(destination))){
    return {destination,staging:[path.join(parent,'.pitbox-swaps')]};
  }
}

function unlinkedDirectory(directory){
  try{return !path.relative(directory,fs.realpathSync(directory))&&fs.lstatSync(directory).isDirectory();}
  catch(error){if(['ENOENT','ENOTDIR','EPERM','EACCES'].includes(error.code))return false;throw error;}
}

function liveSwapWriter(root,marker){
  try{
    const owner=JSON.parse(fs.readFileSync(path.join(root,'private','local','ui-actions.lock'),'utf8'));
    if(Date.parse(owner.acquired_at)>marker.started)return false;
    return Boolean(owner.host&&owner.host!==os.hostname())||alive(owner.pid)&&!reusedPid(owner);
  }catch{return false;}
}

function swapError(name){
  if(!name)return Object.assign(new Error('A Skill changed while Pitbox was reading the workspace.'),{code:'workspace-swapping',hint:'Retry shortly.'});
  return Object.assign(new Error('Skill directory is temporarily unavailable. Retry the read.'),{code:'skill-swapping',hint:'Retry this Skill read shortly.'});
}

export function skillSwapPending(root,name){
  const marker=readSwap(root);
  const target=swapLocation(root,marker)?.destination;
  if(marker?.state==='swapping'&&target&&path.basename(target)===name&&
    unlinkedDirectory(path.dirname(target))&&!fs.lstatSync(target,{throwIfNoEntry:false}))return liveSwapWriter(root,marker)?'live':'interrupted';
}

export function withWorkspaceRead(root, read, name){
  // ponytail: wait up to one second for a matching rename gap after the liveness probe, five seconds overall.
  const start=Date.now();
  let deadline=start+1000,retry,checkedGeneration,live;
  do{
    const before=readSwap(root);
    const matches=marker=>{
      const dest=swapLocation(root,marker)?.destination;
      return dest&&(!name||path.basename(dest)===name);
    };
    const destination=before?.state==='swapping'&&matches(before)&&swapLocation(root,before).destination;
    const target=destination&&unlinkedDirectory(path.dirname(destination))&&destination;
    const identity=target&&fs.lstatSync(target,{throwIfNoEntry:false});
    if(target&&!identity){
      if(checkedGeneration!==before.generation){
        checkedGeneration=before.generation;
        live=liveSwapWriter(root,before);
        // The Windows liveness probe starts PowerShell and can take a second; wait for the gap after it.
        deadline=Math.min(Date.now()+1000,start+5000);
      }
      if(live){sleepSync(20);continue;}
      if(name)throw swapError(name);
    }
    let result,error;
    try{result=read();}catch(cause){error=cause;}
    const after=readSwap(root);
    const observed=identity&&fs.lstatSync(target,{throwIfNoEntry:false});
    retry=(identity&&(observed?.ino!==identity.ino||observed?.dev!==identity.dev))||
      matches(after)&&(before?.generation!==after.generation||before?.state!==after.state);
    if(!retry){
      if(error)throw error;
      return result;
    }
  }while(Date.now()<deadline);
  throw swapError(name);
}

function recoverSwap(root){
  const marker=readSwap(root);
  const location=swapLocation(root,marker);
  const areas=['private/local/swaps','registry/_edits'].map(area=>path.join(root,area));
  areas.push(...installTargets().map(target=>path.join(target.destination,'.pitbox-swaps')));
  for(const staging of new Set(areas)){
    if(!unlinkedDirectory(staging))continue;
    for(const entry of fs.readdirSync(staging,{withFileTypes:true})){
      if(!entry.isDirectory()||!/^swap-[a-zA-Z0-9]+$/.test(entry.name))continue;
      const workspace=path.join(staging,entry.name);
      const backup=path.join(workspace,'backup');
      if(fs.existsSync(backup)){
        if(marker?.generation!==entry.name||typeof marker.staging!=='string'||
          path.relative(staging,path.resolve(root,marker.staging))||!location?.staging.some(area=>!path.relative(area,staging)))continue;
        const {destination}=location;
        if(!unlinkedDirectory(path.dirname(destination))||fs.lstatSync(backup).isSymbolicLink())continue;
        if(!fs.lstatSync(destination,{throwIfNoEntry:false}))renameWithRetry(backup,destination);
      }
      removePath(workspace,{recursive:true,force:true});
    }
  }
  if(marker?.state==='swapping')removePath(workspaceSwapFile(root),{force:true});
}

export function actionLockHint(lock){
  if(lock.code==='lock-io')return 'Check workspace access and permissions, then retry.';
  if(lock.code==='lock-recovery-busy')return 'Wait for lock recovery to finish, then retry.';
  return busyHints.cli;
}

export function actionLockMessage(lockFile,lock){
  if(lock.code==='lock-recovery-busy')return lock.reason;
  if(lock.code==='lock-io')return 'Could not acquire the Pitbox action lock: '+lock.reason+'. Check workspace access and permissions, then retry. Nothing changed.';
  return busyLockDiagnostic(lockFile).message;
}

export function busyLockDiagnostic(lockFile){
  let started_at,command;
  try{
    started_at=fs.statSync(lockFile).mtime.toISOString();
    const saved=JSON.parse(fs.readFileSync(lockFile,'utf8')).command;
    if(typeof saved==='string'&&/^[a-z][a-z-]*( [a-z][a-z-]*)?$/.test(saved))command=saved;
  }catch{ /* A concurrent release can remove the owner metadata. */ }
  return operationBusy(null,{command,started_at});
}

// Blocks the thread without burning CPU (Atomics.wait on a private buffer never wakes early).
export function sleepSync(ms){
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function atomicWriteFile(file, content, encoding = 'utf8'){
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmp, content, { encoding });
    renameWithRetry(tmp, file);
    recordWrite(null,file,'write');
  } catch (error) {
    removePath(tmp, { force: true });
    throw error;
  }
}

// RT3-#6: Windows denies rename-over-open-file (EPERM) - bounded retry with 10-40ms backoff.
export function renameWithRetry(from, to){
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      recordWrite(null,to,'move',from);
      return;
    } catch (error) {
      const busy = error.code === 'EPERM' || error.code === 'EACCES';
      if (!busy || attempt >= RENAME_ATTEMPTS) throw error;
      sleepSync(10 * attempt);
    }
  }
}

function processStartedAt(pid){
  if(!Number.isSafeInteger(pid)||pid<=0)return NaN;
  if(process.platform==='win32'){
    const powershell=path.join(process.env.SystemRoot||'C:/Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    return Number(execFileSync(powershell,['-NoProfile','-NonInteractive','-Command',
      '([DateTimeOffset](Get-Process -Id '+pid+').StartTime).ToUnixTimeMilliseconds()'],
      {timeout:3000,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim());
  }
  // ponytail: needs a ps with lstart (procps, macOS); without it the lookup fails safe and keeps the lock.
  const ps=fs.existsSync('/bin/ps')?'/bin/ps':'/usr/bin/ps';
  const timestamp=execFileSync(ps,['-o','lstart=','-p',String(pid)],
    {timeout:3000,encoding:'utf8',env:{...process.env,LC_ALL:'C'},stdio:['ignore','pipe','ignore']}).trim();
  return Date.parse(timestamp);
}

export function reusedPid(owner,lookup=processStartedAt){
  const acquired=Date.parse(owner.acquired_at);
  if(owner.host!==os.hostname()||!Number.isSafeInteger(owner.pid)||owner.pid<=0||!Number.isFinite(acquired))return false;
  try{
    const started=lookup(owner.pid);
    return Number.isFinite(started)&&started>acquired;
  }catch{return false;}
}

export function acquireLock(lockFile, { staleMs = LOCK_STALE_MS, command, recoverOwner } = {}){
  try{fs.mkdirSync(path.dirname(lockFile), { recursive: true });}
  catch(error){return {locked:true,code:'lock-io',reason:error.message};}
  if (fs.existsSync(lockFile)) {
    // The exclusive create and the metadata write are separate. A fresh, incomplete lock still belongs to a writer.
    if(liveFreshLock(lockFile,staleMs,recoverOwner))return {locked:true,reason:`another writer holds ${path.basename(lockFile)}`};
    // Serialize stale recovery itself. A second recoverer must never unlink a fresh lock.
    const recovery=lockFile+'.recovery';
    let guard;
    try{guard=fs.openSync(recovery,'wx');}
    // ponytail: a crash inside this millisecond window leaves the guard behind; the message names it instead of auto-takeover (which would reopen the race).
    catch(error){if(error.code!=='EEXIST')return {locked:true,code:'lock-io',reason:error.message};return {locked:true,code:'lock-recovery-busy',reason:`Another Pitbox process is recovering a stale lock. Wait a moment and retry. Only if this keeps happening, no Pitbox process is running and ${recovery} is older than a minute, delete that file.`};}
    try{
      let ageMs = Infinity;
      try { ageMs = Date.now() - fs.statSync(lockFile).mtimeMs; } catch {}
      let interrupted = false;
      if(recoverOwner){
        try{interrupted=recoverOwner(JSON.parse(fs.readFileSync(lockFile,'utf8')));}
        catch{ /* Leave an unreadable lock to the existing stale-lock policy. */ }
      }
      if(!interrupted&&path.basename(lockFile)==='ui-actions.lock'){
        try{
          const owner=JSON.parse(fs.readFileSync(lockFile,'utf8'));
          const marker=readSwap(path.resolve(path.dirname(lockFile),'../..'));
          interrupted=marker?.state==='swapping'&&marker.started>=Date.parse(owner.acquired_at)&&
            (!owner.host||owner.host===os.hostname())&&!alive(owner.pid);
        }catch{/* Leave unreadable state to the existing stale-lock policy. */}
      }
      // A writer on this host whose process no longer exists cannot release its lock: recover it now instead of
      // blocking writes until the lock is stale. A live or unverifiable writer is never touched.
      if(!interrupted){
        try{
          const owner=JSON.parse(fs.readFileSync(lockFile,'utf8'));
          // Only a lock proven to come from this process-id namespace (same host, platform and WSL kind) counts:
          // WSL and Windows share the host name but not their process ids. Anything else waits for the age rule.
          interrupted=owner.host===os.hostname()&&owner.namespace===PID_NAMESPACE
            &&Number.isSafeInteger(owner.pid)&&owner.pid>0&&!alive(owner.pid);
        }catch{/* unreadable: the stale-lock policy decides */}
      }
      if (!interrupted && ageMs < staleMs) return { locked: true, reason: `another writer holds ${path.basename(lockFile)} (age ${Math.round(ageMs / 1000)}s < stale ${Math.round(staleMs / 1000)}s)` };
      // A long-running batch must not lose its lock merely because its timestamp aged.
      try {
        const owner = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
        if(owner.host&&owner.host!==os.hostname())return {locked:true,reason:'writer belongs to another host'};
        if (!interrupted && Number.isInteger(owner.pid) && owner.pid > 0) {
          try { process.kill(owner.pid, 0); if(!reusedPid(owner))return { locked: true, reason: `writer ${owner.pid} is still running` }; }
          catch (error) { if (error.code !== 'ESRCH') return { locked: true, reason: `writer ${owner.pid} could not be checked` }; }
        }
      } catch {}
      try { removePath(lockFile, { force: true }); } catch {}
      return createLock(lockFile,command);
    }finally{fs.closeSync(guard);removePath(recovery,{force:true});}
  }
  return createLock(lockFile,command);
}

function liveFreshLock(lockFile,staleMs,recoverOwner){
  let ageMs;
  try{ageMs=Date.now()-fs.statSync(lockFile).mtimeMs;}catch{return false;}
  if(!(ageMs<staleMs))return false;
  let owner;
  try{owner=JSON.parse(fs.readFileSync(lockFile,'utf8'));}catch{return true;}
  if(!Number.isSafeInteger(owner?.pid)||owner.pid<=0)return true;
  if(owner.host&&owner.host!==os.hostname())return true;
  try{
    process.kill(owner.pid,0);
    // An interrupted operation whose PID now belongs to another process goes to recovery.
    return !recoverOwner?.(owner);
  }catch{return false;}
}

// Test barrier (plan 0.1.1 A7), only with PITBOX_DEBUG=1 and PITBOX_TEST_HOLD=<file>: a writer that holds the
// workspace write lock creates <file>.held and waits, at most 60 seconds, until <file> no longer exists.
function testHold(){
  const hold=process.env.PITBOX_DEBUG==='1'&&process.env.PITBOX_TEST_HOLD;
  if(!hold)return;
  fs.writeFileSync(hold+'.held',String(process.pid));
  for(const end=Date.now()+60000;fs.existsSync(hold)&&Date.now()<end;)sleepSync(50);
}

function createLock(lockFile,command){
  try {
    const fd = fs.openSync(lockFile, 'wx');
    // RT3-#5: unique ownership token - release only deletes the lock it still owns.
    const token = `${process.pid}-${randomUUID().slice(0, 8)}`;
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, host:os.hostname(), namespace:PID_NAMESPACE, token, ...(command?{command}:{}), acquired_at: new Date().toISOString() }), 'utf8');
    fs.closeSync(fd);
    const lock={ locked: false, token, release: () => {
      try {
        const cur = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
        if (cur.token !== token) return; // someone else owns it now (steal happened) - never delete their lock
      } catch { return; }
      try { removePath(lockFile, { force: true }); } catch {}
    } };
    if(path.basename(lockFile)==='ui-actions.lock'){
      try{recoverSwap(path.resolve(path.dirname(lockFile),'../..'));}
      catch(error){lock.release();throw error;}
      historyLockTaken(lockFile);
      testHold();
    }
    return lock;
  } catch (e) {
    if (e.code === 'EEXIST') return { locked: true, reason: 'lock exists (fresh)' };
    return { locked: true, code:'lock-io', reason: e.message };
  }
}

export function withProjectionLock(lockFile, fn){
  const l = acquireLock(lockFile);
  if (l.locked) throw new Error(`registry busy: ${l.reason}`);
  try { return fn(); } finally { l.release(); }
}
