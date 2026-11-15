import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {bundleRelativePath} from './skill-files.mjs';

export function isZipMagic(file){
  const fd=fs.openSync(file,'r');
  try{
    const b=Buffer.alloc(4);
    fs.readSync(fd,b,0,4,0);
    return b[0]===0x50&&b[1]===0x4b&&b[2]===0x03&&b[3]===0x04;
  }finally{fs.closeSync(fd);}
}

// decompressed-size + entry caps (hard fail, zip-bomb guard).
const ZIP_MAX_ENTRIES=2000;
const ZIP_MAX_TOTAL_BYTES=50*1024*1024;

function validEntryName(relative,original){
  try{
    return bundleRelativePath(relative);
  }catch{
    throw new ZipExtractError(`unsafe ZIP entry name: ${original}`);
  }
}

function isInside(base,target){
  return path.resolve(target).startsWith(path.resolve(base)+path.sep);
}

// Extract error that pitbox surfaces as a clean CLI fail.
export class ZipExtractError extends Error{}

// Safe ZIP extraction using node:zlib inflate for deflate/stored entries.
// Handles: backslash entry names (Windows zips create DIRECTORIES for
// "dir\\sub\\"-style entries), directory entries, __MACOSX/._ skips,
// zip-slip rejection (../ and absolute names), duplicate names.
export function extractZipSafe(zipFile,destDir,{maxEntries=ZIP_MAX_ENTRIES,maxTotalBytes=ZIP_MAX_TOTAL_BYTES}={}){
  if(fs.statSync(zipFile).size>maxTotalBytes)throw new ZipExtractError(`ZIP archive exceeds ${maxTotalBytes} byte input limit`);
  const buf=fs.readFileSync(zipFile);
  const names=new Set();
  let off=buf.length-22;
  while(off>=0&&!(buf[off]===0x50&&buf[off+1]===0x4b&&buf[off+2]===0x05&&buf[off+3]===0x06))off--;
  if(off<0)throw new ZipExtractError(`not a ZIP archive: ${zipFile}`);
  const entries=buf.readUInt16LE(off+10);
  if(entries>maxEntries)throw new ZipExtractError(`ZIP has ${entries} entries (cap ${maxEntries})`);
  let ptr=buf.readUInt32LE(off+16);
  let made=0,total=0;
  for(let i=0;i<entries&&ptr+46<=buf.length;i++){
    if(!(buf[ptr]===0x50&&buf[ptr+1]===0x4b&&buf[ptr+2]===0x01&&buf[ptr+3]===0x02))break;
    const method=buf.readUInt16LE(ptr+10);
    const csize=buf.readUInt32LE(ptr+20);
    const usize=buf.readUInt32LE(ptr+24);
    const nameLen=buf.readUInt16LE(ptr+28);
    const extraLen=buf.readUInt16LE(ptr+30);
    const commentLen=buf.readUInt16LE(ptr+32);
    const lfhOffset=buf.readUInt32LE(ptr+42);
    const name=buf.slice(ptr+46,ptr+46+nameLen).toString('utf8');
    const unixMode=buf.readUInt32LE(ptr+38)>>>16;
    if((unixMode&0o170000)===0o120000)throw new ZipExtractError(`ZIP symlink entry is not allowed: ${name}`);
    ptr+=46+nameLen+extraLen+commentLen;
    const normalized=name.replaceAll('\\','/').replace(/^\.\//,'');
    const isDir=normalized.endsWith('/');
    const relative=validEntryName(isDir?normalized.slice(0,-1):normalized,name);
    const target=path.join(destDir,...relative.split('/'));
    if(!isInside(destDir,target))throw new ZipExtractError(`unsafe ZIP entry name: ${name}`);
    if(relative==='__MACOSX'||relative.startsWith('__MACOSX/'))continue;
    if(isDir){
      // Directory entries (incl. backslash zips like "my-tools-v2\\skills\\") become real directories.
      fs.mkdirSync(target,{recursive:true});
      continue;
    }
    if(names.has(relative)||relative.split('/').pop().startsWith('._'))continue;
    if(lfhOffset+30>buf.length)continue;
    const lfNameLen=buf.readUInt16LE(lfhOffset+26);
    const lfExtraLen=buf.readUInt16LE(lfhOffset+28);
    const dataStart=lfhOffset+30+lfNameLen+lfExtraLen;
    let data;
    if(method===0){
      data=buf.subarray(dataStart,dataStart+csize);
      if(data.length<usize&&usize>0)continue;
    }else if(method===8){
      try{
        data=zlib.inflateRawSync(buf.subarray(dataStart,dataStart+csize),{maxOutputLength:Math.max(1,maxTotalBytes-total)});
      }catch(error){
        if(error.code==='ERR_BUFFER_TOO_LARGE')throw new ZipExtractError(`ZIP decompressed size exceeds cap ${maxTotalBytes} bytes`);
        continue;
      }
    }else{
      continue;
    }
    total+=data.length;
    if(total>maxTotalBytes)throw new ZipExtractError(`ZIP decompressed size exceeds cap ${maxTotalBytes} bytes`);
    names.add(relative);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,data);
    made++;
  }
  if(!made)throw new ZipExtractError(`no extractable entries found in ${zipFile}`);
  return made;
}
