import fs from 'node:fs';
import path from 'node:path';

// npm 11 returns an array; npm 12 keys manifests by package name.
export function parsePackManifest(json){
  const parsed=JSON.parse(json);
  const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  let packed;
  if(Array.isArray(parsed)&&parsed.length===1)packed=parsed[0];
  else if(object(parsed)&&Object.keys(parsed).length===1&&Object.hasOwn(parsed,'@pitbox/cli'))packed=parsed['@pitbox/cli'];
  const bytes=value=>Number.isSafeInteger(value)&&value>=0;
  const relative=file=>typeof file==='string'&&file.length>0&&!/[\\:\x00-\x1f\x7f]/.test(file)&&file.split('/').every(part=>part&&part!=='.'&&part!=='..');
  if(!object(packed)||packed.name!=='@pitbox/cli'||!bytes(packed.size)||!bytes(packed.unpackedSize)||
    !relative(packed.filename)||packed.filename.includes('/')||!packed.filename.endsWith('.tgz')||
    !Array.isArray(packed.files)||!packed.files.length||
    packed.files.some(file=>!object(file)||!relative(file.path)||!bytes(file.size))||
    new Set(packed.files.map(file=>file.path)).size!==packed.files.length){
    throw new Error('Invalid npm pack manifest: expected exactly one pitbox package with sizes, a tarball filename and valid files.');
  }
  return packed;
}

export function requireOwnerTerms(terms,env=process.env,warn=console.error){
  if(terms.length)return;
  if(env.npm_command==='publish'||env.PITBOX_RELEASE==='1')throw new Error('Owner deny terms are required for a release package.');
  warn('[pack-ui] Owner deny terms unavailable; generic path, secret and email checks ran.');
}
export function assertUiEntry(output){
  if(!fs.existsSync(path.join(output,'server','index.mjs')))throw new Error('Built UI entry is missing; refusing an incomplete build.');
}

// Keep private paths and excerpts out of logs, regardless of GitHub's case-sensitive masking.
export function reportLeakFindings(errors,write=console.error){
  const counts=new Map();
  for(const {code} of errors)counts.set(code,(counts.get(code)||0)+1);
  for(const [code,count] of counts)write(`${code}: ${count} finding(s)`);
}
