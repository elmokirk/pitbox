import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {atomicWriteFile} from './concurrency.mjs';
import {sha256} from './hashing.mjs';

const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function receiptPath(root,id){
  if(!ID.test(String(id)))throw new Error('Invalid batch ID (expected UUID).');
  return path.join(root,'private','local','sync-runs',`${id}.json`);
}
export function readBatchReceipt(root,id){
  const file=receiptPath(root,id);
  if(!fs.existsSync(file))throw new Error(`Unknown batch ID: ${id}`);
  const receipt=JSON.parse(fs.readFileSync(file,'utf8'));
  if(receipt.schema_version!==1||receipt.id!==id||!Array.isArray(receipt.plan)||!Array.isArray(receipt.outcomes))throw new Error(`Invalid batch receipt: ${id}`);
  return receipt;
}
export function saveBatchReceipt(root,receipt){
  const file=receiptPath(root,receipt.id);
  atomicWriteFile(file,JSON.stringify({...receipt,updated_at:new Date().toISOString()},null,2)+'\n');
}
export function newBatchReceipt(plan,fingerprint,requested,selection=null){
  return {schema_version:1,id:randomUUID(),fingerprint,requested,selection,plan,outcomes:Array(plan.length).fill(null),created_at:new Date().toISOString()};
}
export function batchFingerprint(plan,skills,linkKind,selection=null){
  const sources=skills.map(skill=>[skill.name,skill.version,skill.contentSha256,...(selection?[skill.manifestSha256]:[])]);
  return sha256(JSON.stringify({plan,source:sources,link_kind:linkKind,...(selection?{selection:[...selection].sort()}:{})}));
}
