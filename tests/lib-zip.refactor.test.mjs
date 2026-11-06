import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {extractZipSafe,ZipExtractError} from '../scripts/lib/zip.mjs';

// Minimal ZIP writer; CRC is left zero because the extractor does not verify it.
function buildZip(entries){
  const chunks=[];
  const central=[];
  let offset=0;
  for(const entry of entries){
    const name=Buffer.from(entry.name,'utf8');
    const data=Buffer.from(entry.data??'');
    const stored=entry.deflate?zlib.deflateRawSync(data):data;
    const method=entry.deflate?8:0;
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50,0);
    local.writeUInt16LE(method,8);
    local.writeUInt32LE(stored.length,18);
    local.writeUInt32LE(data.length,22);
    local.writeUInt16LE(name.length,26);
    const header=Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50,0);
    header.writeUInt16LE(method,10);
    header.writeUInt32LE(stored.length,20);
    header.writeUInt32LE(data.length,24);
    header.writeUInt16LE(name.length,28);
    header.writeUInt32LE(offset,42);
    chunks.push(local,name,stored);
    central.push(header,name);
    offset+=30+name.length+stored.length;
  }
  const directory=Buffer.concat(central);
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);
  end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(directory.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...chunks,directory,end]);
}

let tmp;
beforeEach(()=>{tmp=fs.mkdtempSync(path.join(os.tmpdir(),'zip-refactor-'));});
afterEach(()=>{fs.rmSync(tmp,{recursive:true,force:true});});

function extract(entries,options){
  const zip=path.join(tmp,'in.zip');
  fs.writeFileSync(zip,buildZip(entries));
  return extractZipSafe(zip,path.join(tmp,'out'),options);
}

describe('extractZipSafe hardening',()=>{
  it('caps inflate output instead of materialising a zip bomb',()=>{
    const bomb={name:'big.bin',data:Buffer.alloc(8*1024*1024),deflate:true};
    expect(()=>extract([bomb],{maxTotalBytes:1024*1024})).toThrow(/exceeds cap/);
  });

  it.each(['a/b:c.txt','docs/CON','a/b./c.txt','a//b.txt','../x.txt','a/../../x.txt','C:/x.txt'])(
    'throws ZipExtractError for unsafe file name %s',name=>{
      expect(()=>extract([{name:'ok.txt',data:'1'},{name,data:'x'}])).toThrow(ZipExtractError);
    });

  it.each(['../escape/','a/../../escape/','a/b:c/'])('throws for unsafe directory entry %s',name=>{
    expect(()=>extract([{name},{name:'ok.txt',data:'1'}])).toThrow(ZipExtractError);
    expect(fs.existsSync(path.join(tmp,'escape'))).toBe(false);
  });

  it('still extracts plain nested files and directories',()=>{
    expect(extract([{name:'d/'},{name:'d/f.txt',data:'x'}])).toBe(1);
    expect(fs.readFileSync(path.join(tmp,'out','d','f.txt'),'utf8')).toBe('x');
  });
});
