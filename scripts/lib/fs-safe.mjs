import fs from 'node:fs';
import path from 'node:path';
import {recordWrite} from './history.mjs';

// Deletes and copies of the product go through this module. On Node 24.11.1 for Windows, fs.rmSync does
// nothing for a path with a character such as Ä, and fs.cpSync on a directory crashes the process or writes
// to a wrongly encoded folder (see the path probe in the release evidence). One route for every path, built
// from calls that work on such paths (lstat, readdir, unlink, rmdir, mkdir, copyFile, readlink, symlink),
// and verified afterwards.

const DELETE_HINT='The path is still there and was not reported as deleted. Close programs that hold files in it '
  +'(editor, antivirus, file indexer), then run the command again.';
const COPY_HINT='Check free disk space and programs that change files during a copy (antivirus, sync tools), '
  +'then run the command again. Pitbox did not use the copy; the source is unchanged.';
const LINK_HINT='Windows needs Developer Mode or administrator rights for this kind of link. Replace the link with the '
  +'folder or file it points to, or remove it, then run the command again. The source is unchanged.';
const unverified=(code,message,target,hint)=>Object.assign(new Error(`${message}: ${target}`),{code,path:target,hint});
const lstat=target=>fs.lstatSync(target,{throwIfNoEntry:false});

function unlink(target){
  try{fs.unlinkSync(target);}
  catch(error){
    if(error.code!=='EPERM'&&error.code!=='EISDIR')throw error;
    // A directory junction or link unlinks with rmdir on Windows; a read-only file needs its write bit first.
    const stat=lstat(target);
    if(!stat)return;
    if(stat.isSymbolicLink()){fs.rmdirSync(target);return;}
    if(stat.mode&0o200)throw error;
    fs.chmodSync(target,stat.mode|0o200);
    try{fs.unlinkSync(target);}
    catch(retry){fs.chmodSync(target,stat.mode);throw retry;}
  }
}

function removeEntry(target,stat){
  if(stat.isDirectory()){
    for(const name of fs.readdirSync(target)){
      const child=path.join(target,name),childStat=lstat(child);
      // An entry that vanished since readdir is already where a delete wants it.
      if(childStat)removeEntry(child,childStat);
    }
    fs.rmdirSync(target);
  }else unlink(target);
}

// Same contract as fs.rmSync(target,{recursive,force}): force ignores a missing path, a directory needs recursive.
// Links are removed, never followed. Throws `delete-unverified` when the path still exists afterwards.
function removePathImpl(target,{recursive=false,force=false}={}){
  const stat=lstat(target);
  if(!stat){
    if(force)return;
    throw Object.assign(new Error(`ENOENT: no such file or directory, rm '${target}'`),{code:'ENOENT',path:target});
  }
  if(stat.isDirectory()&&!recursive){
    throw Object.assign(new Error(`Path is a directory: rm '${target}'`),{code:'ERR_FS_EISDIR',path:target});
  }
  removeEntry(target,stat);
  if(lstat(target))throw unverified('delete-unverified','Delete did not remove the path',target,DELETE_HINT);
  recordWrite(null,target,'delete');
}

const linkTarget=(source,link,links)=>links==='verbatim'||path.isAbsolute(link)?link:path.resolve(path.dirname(source),link);
// The entries a copy of source must hold: the filter and the link rule decide, as during the copy.
function wanted(source,target,options){
  if(options.filter&&!options.filter(source,target))return false;
  const stat=lstat(source);
  return stat.isDirectory()||stat.isFile()||stat.isSymbolicLink()&&options.links!=='skip';
}

// A link is recreated as a link and never followed, so a copy never pulls in bytes from outside its source tree.
// On Windows a link to a folder becomes a junction, which needs no extra rights; a link that cannot be recreated
// stops the copy with `copy-unverified` instead of a raw system error.
function makeLink(source,target,links){
  const link=linkTarget(source,fs.readlinkSync(source),links);
  const folder=process.platform==='win32'&&path.isAbsolute(link)&&fs.statSync(source,{throwIfNoEntry:false})?.isDirectory();
  try{fs.symlinkSync(link,target,folder?'junction':undefined);}
  catch(error){
    throw unverified('copy-unverified',`Could not recreate a link; Pitbox copies links as links and never follows them (${error.code})`,
      target,LINK_HINT);
  }
}

function copyEntry(source,target,options){
  if(!wanted(source,target,options))return;
  const stat=lstat(source);
  if(stat.isDirectory()){
    fs.mkdirSync(target,{recursive:true});
    for(const name of fs.readdirSync(source))copyEntry(path.join(source,name),path.join(target,name),options);
  }else if(stat.isSymbolicLink()){
    if(lstat(target))unlink(target);
    makeLink(source,target,options.links);
  }else{
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.copyFileSync(source,target);
  }
}

// Compares two files in chunks, so a large file is never read whole.
function sameBytes(a,b){
  if(fs.statSync(a).size!==fs.statSync(b).size)return false;
  const fa=fs.openSync(a,'r'),fb=fs.openSync(b,'r'),ba=Buffer.alloc(65536),bb=Buffer.alloc(65536);
  try{
    for(;;){
      const na=fs.readSync(fa,ba,0,ba.length,null),nb=fs.readSync(fb,bb,0,bb.length,null);
      if(na!==nb||!ba.subarray(0,na).equals(bb.subarray(0,nb)))return false;
      if(na===0)return true;
    }
  }finally{fs.closeSync(fa);fs.closeSync(fb);}
}

const sameLink=(file,expected)=>{
  const resolve=link=>path.resolve(path.dirname(file),link.replace(/^\\\\\?\\/,'')).replace(/[\\/]$/,'');
  return resolve(fs.readlinkSync(file))===resolve(expected);
};

// exact: the target holds exactly the wanted entries of source. merge: it holds at least them.
function verifyCopy(source,target,options){
  const stat=lstat(source),copy=lstat(target),fail=message=>{
    throw unverified('copy-unverified',`${message} (${options.mode} copy)`,target,COPY_HINT);
  };
  if(stat.isSymbolicLink()){
    if(!copy?.isSymbolicLink()||!sameLink(target,linkTarget(source,fs.readlinkSync(source),options.links)))fail('Copied link differs');
    return;
  }
  if(stat.isFile()){if(!copy?.isFile()||!sameBytes(source,target))fail('Copy differs from its source');return;}
  if(!copy?.isDirectory())fail('Copy differs from its source');
  const names=fs.readdirSync(source).filter(name=>wanted(path.join(source,name),path.join(target,name),options));
  for(const name of names)verifyCopy(path.join(source,name),path.join(target,name),options);
  if(options.mode==='exact'){
    const extra=fs.readdirSync(target).filter(name=>!names.includes(name));
    if(extra.length)fail(`Copy target holds ${extra.length} entry(ies) the source does not have`);
  }
}

// Same contract as fs.cpSync(source,target,{recursive,filter,verbatimSymlinks}) for the uses in this product:
// files are overwritten, a directory needs recursive, links are recreated (absolute unless verbatim) or skipped
// with links:'skip'. mode 'exact' (default) also rejects entries in the target that the source lacks; 'merge'
// accepts them. Every copied file is compared byte for byte; a difference throws `copy-unverified`.
function copyPathImpl(source,target,{recursive=false,filter,verbatimSymlinks=false,
  links=verbatimSymlinks?'verbatim':'copy',mode='exact'}={}){
  const stat=fs.lstatSync(source);
  if(stat.isDirectory()&&!recursive){
    throw Object.assign(new Error(`Recursive option is required to copy a directory: ${source}`),{code:'ERR_FS_EISDIR',path:source});
  }
  const options={filter,links,mode};
  copyEntry(source,target,options);
  if(wanted(source,target,options))verifyCopy(source,target,options);
  recordWrite(null,target,'write');
}

// Tests inject failures by replacing a function on this object; product code never touches it.
export const fsSafeHooks={removePath:removePathImpl,copyPath:copyPathImpl};
export const removePath=(...args)=>fsSafeHooks.removePath(...args);
export const copyPath=(...args)=>fsSafeHooks.copyPath(...args);
