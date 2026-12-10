import {TextDecoder} from 'node:util';
import {readProposal} from './proposal-file.mjs';

const fileHint='Use an unlinked regular JSON file up to 1 MiB.';

export function readLabelsMapFile(file){
  let bytes;
  try{
    if(file==='-')throw new Error(fileHint);
    bytes=readProposal(file,1024*1024,fileHint);
  }catch{
    throw Object.assign(new Error('Cannot read the labels map file.'),{code:'labels-map-file',hint:fileHint});
  }
  const bom=bytes.length>=2?bytes.readUInt16BE():0;
  const encoding=bom===0xfffe?'utf-16le':bom===0xfeff?'utf-16be':'utf-8';
  const bomLength=encoding!=='utf-8'?2:bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf?3:0;
  try{
    const text=new TextDecoder(encoding,{fatal:true,ignoreBOM:true}).decode(bytes.subarray(bomLength));
    if(text.includes('\0'))throw new Error('NUL in labels map');
    return {text,byteOffset:index=>bomLength+Buffer.byteLength(text.slice(0,index),encoding==='utf-8'?'utf8':'utf16le')};
  }catch{
    throw Object.assign(new Error('Unsupported labels map file encoding.'),{code:'labels-map-encoding',hint:'Save the file as UTF-8'});
  }
}

export function jsonErrorIndex(text,error){
  const position=error.message.match(/ JSON at position (\d+) \(line \d+ column \d+\)$/);
  if(position)return Number(position[1]);
  if(error.message==='Unexpected end of JSON input')return text.length;
  // V8 omits the position for some unexpected tokens. Locate the first invalid
  // token without using the input excerpt embedded in the error message.
  const token=/[\t\n\r ]+|[{}[\]:,]|"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  let index=0;
  while(token.test(text))index=token.lastIndex;
  return index;
}
