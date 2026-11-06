import fs from 'node:fs';
import path from 'node:path';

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
