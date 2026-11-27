import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const LOCK_STALE_MS = 30000;
export const ACTION_LOCK_STALE_MS=5*60*1000;
const RENAME_ATTEMPTS = 5;
const ownedLocks = new Set();

// Synchronous readers share the existing action lock with canonical writers.
// Reads inside that writer's synchronous work must not reacquire their own lock.
export function withWorkspaceRead(root, read){
  const file=path.resolve(root,'private','local','ui-actions.lock');
  if(ownedLocks.has(file))return read();
  const created=[];
  let lock;
  try{
    for(const directory of [path.dirname(path.dirname(file)),path.dirname(file)]){
      try{fs.mkdirSync(directory);created.push(directory);}
      catch(error){if(error.code!=='EEXIST')break;}
    }
    lock=acquireLock(file,{staleMs:ACTION_LOCK_STALE_MS});
    if(lock.locked)throw Object.assign(new Error(actionLockMessage(file,lock)),{
      code:lock.code||'workspace-busy',
      hint:lock.code==='lock-io'?'Check workspace access and permissions, then retry.':'Wait for the active Pitbox operation to finish, then retry.'
    });
    return read();
  }finally{
    lock?.release?.();
    // Only remove directories this read created, and only while still empty.
    // A concurrent lock or newly written content makes rmdir refuse safely.
    for(const directory of created.reverse()){
      try{fs.rmdirSync(directory);}catch{ /* Preserve concurrent content. */ }
    }
  }
}

export function actionLockMessage(lockFile,lock){
  if(lock.code==='lock-recovery-busy')return lock.reason;
  if(lock.code==='lock-io')return 'Could not acquire the Pitbox action lock: '+lock.reason+'. Check workspace access and permissions, then retry. Nothing changed.';
  let age='an unknown time',owner='';
  try{
    age=Math.max(0,Math.round((Date.now()-fs.statSync(lockFile).mtimeMs)/1000))+'s';
    const saved=JSON.parse(fs.readFileSync(lockFile,'utf8')).command;
    if(typeof saved==='string'&&/^[a-z][a-z-]*( [a-z][a-z-]*)?$/.test(saved))owner=' by '+saved;
  }catch{ /* A concurrent release can remove the owner metadata. */ }
  return 'Another Pitbox action is running (started '+age+' ago'+owner+'). Wait for it to finish and retry. If no Pitbox command is running, the lock clears itself after '+ACTION_LOCK_STALE_MS/60000+' minutes.';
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
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

// RT3-#6: Windows denies rename-over-open-file (EPERM) - bounded retry with 10-40ms backoff.
function renameWithRetry(from, to){
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      const busy = error.code === 'EPERM' || error.code === 'EACCES';
      if (!busy || attempt >= RENAME_ATTEMPTS) throw error;
      sleepSync(10 * attempt);
    }
  }
}

export function acquireLock(lockFile, { staleMs = LOCK_STALE_MS, command } = {}){
  try{fs.mkdirSync(path.dirname(lockFile), { recursive: true });}
  catch(error){return {locked:true,code:'lock-io',reason:error.message};}
  if (fs.existsSync(lockFile)) {
    // Serialize stale recovery itself. A second recoverer must never unlink a fresh lock.
    const recovery=lockFile+'.recovery';
    let guard;
    try{guard=fs.openSync(recovery,'wx');}
    // ponytail: a crash inside this millisecond window leaves the guard behind; the message names it instead of auto-takeover (which would reopen the race).
    catch(error){if(error.code!=='EEXIST')return {locked:true,code:'lock-io',reason:error.message};return {locked:true,code:'lock-recovery-busy',reason:`lock recovery busy; retry shortly. If this persists, no Pitbox process is running and ${recovery} is older than a minute, delete that file`};}
    try{
      let ageMs = Infinity;
      try { ageMs = Date.now() - fs.statSync(lockFile).mtimeMs; } catch {}
      if (ageMs < staleMs) return { locked: true, reason: `another writer holds ${path.basename(lockFile)} (age ${Math.round(ageMs / 1000)}s < stale ${Math.round(staleMs / 1000)}s)` };
      // A long-running batch must not lose its lock merely because its timestamp aged.
      try {
        const owner = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
        if (Number.isInteger(owner.pid) && owner.pid > 0) {
          try { process.kill(owner.pid, 0); return { locked: true, reason: `writer ${owner.pid} is still running` }; }
          catch (error) { if (error.code !== 'ESRCH') return { locked: true, reason: `writer ${owner.pid} could not be checked` }; }
        }
      } catch {}
      try { fs.rmSync(lockFile, { force: true }); } catch {}
      return createLock(lockFile,command);
    }finally{fs.closeSync(guard);fs.rmSync(recovery,{force:true});}
  }
  return createLock(lockFile,command);
}

function createLock(lockFile,command){
  try {
    const fd = fs.openSync(lockFile, 'wx');
    // RT3-#5: unique ownership token - release only deletes the lock it still owns.
    const token = `${process.pid}-${randomUUID().slice(0, 8)}`;
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, ...(command?{command}:{}), acquired_at: new Date().toISOString() }), 'utf8');
    fs.closeSync(fd);
    ownedLocks.add(path.resolve(lockFile));
    return { locked: false, release: () => {
      ownedLocks.delete(path.resolve(lockFile));
      try {
        const cur = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
        if (cur.token !== token) return; // someone else owns it now (steal happened) - never delete their lock
      } catch { return; }
      try { fs.rmSync(lockFile, { force: true }); } catch {}
    } };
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
