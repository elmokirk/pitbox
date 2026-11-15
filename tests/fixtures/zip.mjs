import zlib from 'node:zlib';

// Minimal ZIP writer for regression fixtures (stored + deflate entries, dir entries).
export function buildZip(entries,{useBackslashes=false}={}){
  const chunks=[];
  const central=[];
  let offset=0;
  for(const e of entries){
    const nameBuf=Buffer.from(useBackslashes?e.name.replaceAll('/','\\'):e.name,'utf8');
    const crcTable=(()=>{let c,t=[];for(let n=0;n<256;n++){c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c;}return t;})();
    const crc32=(buf)=>{let c=0xFFFFFFFF;for(const b of buf)c=crcTable[(c^b)&0xFF]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};
    const data=e.data===undefined?Buffer.alloc(0):(Buffer.isBuffer(e.data)?e.data:Buffer.from(e.data,'utf8'));
    let stored=data;
    let method=0;
    if(e.deflate){stored=zlib.deflateRawSync(data);method=8;}
    const lfh=Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50,0);
    lfh.writeUInt16LE(20,4);
    lfh.writeUInt16LE(method,8);
    lfh.writeUInt32LE(crc32(data),14);
    lfh.writeUInt32LE(stored.length,18);
    lfh.writeUInt32LE(data.length,22);
    lfh.writeUInt16LE(nameBuf.length,26);
    const local=Buffer.concat([lfh,nameBuf,stored]);
    chunks.push(local);
    const cdh=Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50,0);
    cdh.writeUInt16LE(20,4);
    if(e.symlink)cdh.writeUInt32LE((0o120777 * 65536) >>> 0,38);
    cdh.writeUInt16LE(method,10);
    cdh.writeUInt32LE(crc32(data),16);
    cdh.writeUInt32LE(stored.length,20);
    cdh.writeUInt32LE(data.length,24);
    cdh.writeUInt16LE(nameBuf.length,28);
    cdh.writeUInt32LE(offset,42);
    central.push(Buffer.concat([cdh,nameBuf]));
    offset+=local.length;
  }
  const centralBuf=Buffer.concat(central);
  const eocd=Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50,0);
  eocd.writeUInt16LE(entries.length,8);
  eocd.writeUInt16LE(entries.length,10);
  eocd.writeUInt32LE(centralBuf.length,12);
  eocd.writeUInt32LE(offset,16);
  return Buffer.concat([...chunks,centralBuf,eocd]);
}
