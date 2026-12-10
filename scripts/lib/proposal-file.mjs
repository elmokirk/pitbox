import fs from 'node:fs';
import {assertUnlinkedPath} from './copy-diff.mjs';

export function readProposal(file,limit,invalidFileMessage){
  assertUnlinkedPath(file);
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.nlink!==1||stat.size>limit)throw new Error(invalidFileMessage);
  const {O_RDONLY,O_NOFOLLOW=0,O_NONBLOCK=0}=fs.constants;
  const fd=fs.openSync(file,O_RDONLY|O_NOFOLLOW|O_NONBLOCK);
  try{
    const matches=current=>current.isFile()&&current.nlink===1&&current.dev===stat.dev&&
      current.ino===stat.ino&&current.size===stat.size&&current.mtimeMs===stat.mtimeMs;
    if(!matches(fs.fstatSync(fd)))throw new Error('Content file changed during read');
    const bytes=Buffer.alloc(stat.size+1);
    let size=0;
    while(size<bytes.length){
      const read=fs.readSync(fd,bytes,size,bytes.length-size,size);
      if(!read)break;
      size+=read;
    }
    assertUnlinkedPath(file);
    if(size!==stat.size||!matches(fs.fstatSync(fd))||!matches(fs.lstatSync(file))){
      throw new Error('Content file changed during read');
    }
    return bytes.subarray(0,size);
  }finally{fs.closeSync(fd);}
}
