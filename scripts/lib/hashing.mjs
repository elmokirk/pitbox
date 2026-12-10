import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function sha256(data){
  return crypto.createHash('sha256').update(data).digest('hex');
}

// Text bytes with CRLF turned into LF, so CRLF and LF checkouts hash alike. A NUL byte marks binary, as in git.
export function lfBytes(bytes){
  return bytes.includes(0) ? bytes : Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
}

export function textSha256(text){
  return sha256(lfBytes(Buffer.from(text)));
}

export const skipSkillCopyEntry=entry=>['node_modules','.git','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc');

function scanLimit(limitReason,detail){
  return Object.assign(new Error(detail),{code:'scan-limit',limitReason});
}

// Calls visit(absolutePath, dirent) for every non-directory entry below dir.
// Symlinks are never followed: they reach visit as non-file entries. skip(dirent) prunes entries and whole directories.
// maxDepth/maxFiles fail closed: an over-limit tree throws instead of being walked partially and silently.
export function walkFiles(dir, visit, {skip = () => false, maxDepth = Infinity, maxFiles = Infinity} = {}){
  if(!fs.existsSync(dir)) return;
  let files = 0;
  const walk = (current, depth) => {
    for(const entry of fs.readdirSync(current, {withFileTypes: true})){
      if(skip(entry)) continue;
      const full = path.join(current, entry.name);
      if(entry.isDirectory()){
        if(depth >= maxDepth){
          const reason=`directory depth limit (${maxDepth}) exceeded`;
          throw scanLimit(reason,`${reason} at ${path.relative(dir, full).replaceAll(path.sep, '/') || full}`);
        }
        walk(full, depth + 1);
      }else{
        if(entry.isFile() && ++files > maxFiles){
          const reason=`file limit (${maxFiles}) exceeded`;
          throw scanLimit(reason,`${reason} at ${path.relative(dir, full).replaceAll(path.sep, '/') || full}`);
        }
        visit(full, entry);
      }
    }
  };
  try{walk(dir, 0);}
  catch(error){
    if(error.code==='ENOENT'||error.code==='ENOTDIR')throw Object.assign(new Error('Bundle changed meanwhile; preview again',{cause:error}),{code:'stale-bundle'});
    throw error;
  }
}

// Order-independent digest over regular files: relative name, size and bytes, hashed row by row.
// include(rel, absolute) filters files; content(rel, bytes) may rewrite the bytes that get hashed,
// but only for files up to HASH_MEMORY_LIMIT. contentFor(rel) selects the transform per file.
// additionalContentFor(rel) enables a second digest and optionally transforms the primary bytes.
// Custom over-cap transforms fail explicitly; only built-in byte/line-ending transforms stream.
// Larger files stream in fixed chunks with the same CRLF/NUL normalization as lfBytes, so a huge
// file can no longer be read into memory whole. Links are never followed or hashed.
const HASH_MEMORY_LIMIT = 1024 * 1024, CHUNK = 256 * 1024;
const CR = Buffer.from('\r'), LF = Buffer.from('\n');
const rawContent = (_, bytes) => bytes;
export const lfContent = (_, bytes) => lfBytes(bytes);

// One file above the in-memory cap: pass 1 decides raw (NUL found) or CRLF-normalized length,
// pass 2 feeds the running hash chunk by chunk. Both passes read at most CHUNK bytes at a time.
export function hashTree(dir, options={}){
  try{return hashTreeSnapshot(dir,options);}
  catch(error){
    if(error.code==='ENOENT'||error.code==='ENOTDIR')throw Object.assign(new Error('Bundle changed meanwhile; preview again',{cause:error}),{code:'stale-bundle'});
    throw error;
  }
}

function hashTreeSnapshot(dir, {include = () => true, content = rawContent, contentFor = () => content, additionalContentFor, readFile = fs.readFileSync, skip, maxFiles = Infinity, maxDepth = Infinity}){
  const before=fs.statSync(dir);
  const rows = [];
  walkFiles(dir, (file, entry) => {
    if(!entry.isFile()) return;
    const rel = path.relative(dir, file).replaceAll(path.sep, '/');
    if(!include(rel, file)) return;
    rows.push([rel, file]);
  }, {skip, maxFiles, maxDepth});
  // Names are unique and cannot contain NUL, so sorting by name bytes equals the old
  // whole-row Buffer.compare order while keeping file content out of the sort.
  rows.sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const hash = crypto.createHash('sha256');
  const additionalHash = additionalContentFor && crypto.createHash('sha256');
  const sharedHash = additionalHash ? {update(bytes){hash.update(bytes);additionalHash.update(bytes);}} : hash;
  for(const [rel, file] of rows){
    const size = fs.statSync(file).size;
    const transform = contentFor(rel);
    const additionalTransform = additionalContentFor?.(rel);
    if(size <= HASH_MEMORY_LIMIT){
      const bytes = transform(rel, readFile(file));
      if(additionalTransform){
        hashRow(hash, rel, bytes);
        hashRow(additionalHash, rel, additionalTransform(rel, bytes));
      }else{
        hashRow(sharedHash, rel, bytes);
      }
    }else{
      if(additionalTransform || (transform !== rawContent && transform !== lfContent))throw new Error(`${rel}: content transform exceeds 1 MiB; cannot hash with bounded memory`);
      const {length, raw} = transform === rawContent ? {length: size, raw: true} : streamLength(file, size);
      sharedHash.update(`${rel}\0${length}\0`);
      streamBytes(file, size, raw, sharedHash);
      sharedHash.update('\0');
    }
  }
  const after=fs.statSync(dir);
  if(before.ino!==after.ino||before.dev!==after.dev||before.mtimeMs!==after.mtimeMs)throw Object.assign(new Error('Bundle changed meanwhile; preview again'),{code:'stale-bundle'});
  const digest = hash.digest('hex');
  return additionalHash ? [digest, additionalHash.digest('hex')] : digest;
}

function hashRow(hash, name, bytes){
  hash.update(`${name}\0${bytes.length}\0`);
  hash.update(bytes);
  hash.update('\0');
}

export function hashFileEntries(entries){
  const hash=crypto.createHash('sha256');
  for(const [name,bytes] of [...entries].sort(([a],[b])=>Buffer.compare(Buffer.from(a),Buffer.from(b)))){
    hash.update(`${name}\0${bytes.length}\0`);
    hash.update(bytes);
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function hashFile(file){
  const hash = crypto.createHash('sha256');
  streamBytes(file, fs.statSync(file).size, true, hash);
  return hash.digest('hex');
}

export function readBoundedFile(file, encoding = 'utf8', base = process.cwd()){
  if(fs.statSync(file).size > HASH_MEMORY_LIMIT)throw scanLimit('metadata file size limit (1 MiB) exceeded',
    `${path.relative(base,file).replaceAll(path.sep,'/')}: ${path.basename(file)} over 1 MiB; metadata cannot be normalized`);
  return fs.readFileSync(file, encoding);
}

function streamLength(file, size){
  const fd = fs.openSync(file, 'r');
  try{
    const chunk = Buffer.allocUnsafe(CHUNK);
    let position = 0, pendingCR = false, pairs = 0, nul = false, read;
    while(!nul && position < size && (read = fs.readSync(fd, chunk, 0, CHUNK, position)) > 0){
      for(let i = 0; i < read; i++){
        if(chunk[i] === 0){ nul = true; break; }
        if(pendingCR && chunk[i] === 0x0A) pairs++;
        pendingCR = chunk[i] === 0x0D;
      }
      position += read;
    }
    return {length: nul ? size : size - pairs, raw: nul};
  }finally{ fs.closeSync(fd); }
}

function streamBytes(file, size, raw, hash){
  const fd = fs.openSync(file, 'r');
  try{
    const chunk = Buffer.allocUnsafe(CHUNK);
    let position = 0, pendingCR = false, read;
    const emit = (start, end) => { if(end > start) hash.update(chunk.subarray(start, end)); };
    while(position < size && (read = fs.readSync(fd, chunk, 0, CHUNK, position)) > 0){
      position += read;
      if(raw){ hash.update(chunk.subarray(0, read)); continue; }
      let start = 0;
      for(let i = 0; i < read; i++){
        if(!pendingCR){ pendingCR = chunk[i] === 0x0D; continue; }
        if(chunk[i] === 0x0A){ emit(start, i - 1); hash.update(LF); start = i + 1; pendingCR = false; }
        else{
          emit(start, i - 1); hash.update(CR);
          start = chunk[i] === 0x0D ? i + 1 : i;
          pendingCR = chunk[i] === 0x0D;
        }
      }
      emit(start, pendingCR ? read - 1 : read);
    }
    if(!raw && pendingCR) hash.update(CR);
  }finally{ fs.closeSync(fd); }
}
