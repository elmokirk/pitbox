import fs from 'node:fs';
import {textSha256} from './hashing.mjs';
import YAML from 'yaml';
import {atomicWriteFile} from './concurrency.mjs';
import {resolveActor} from './actor.mjs';

export function stampManifest(next,actor=resolveActor(),at=new Date().toISOString()){
  return {...next,provenance_meta:{...next.provenance_meta,updated_at:at,updated_by:actor}};
}
export function assertManifestCurrent(record){
  const current=fs.readFileSync(record.manifestPath||`${record.dir}/skill.yaml`,'utf8');
  const expected=record.manifestSha256||textSha256(record.manifestText);
  if(textSha256(current)!==expected)throw new Error('Skill changed meanwhile; preview again');
}
// Callers hold their command lock. destination supports a prepared bundle swap;
// lifecycle-only writes deliberately preserve attribution.
export function writeManifest(record,next,actor=resolveActor(),{stamp=true,destination}={}){
  const manifest=stamp?stampManifest(next,actor):next;
  const text=typeof manifest==='string'?manifest:YAML.stringify(manifest,{sortMapEntries:true,lineWidth:0});
  assertManifestCurrent(record);
  atomicWriteFile(destination||record.manifestPath||`${record.dir}/skill.yaml`,text);
  return manifest;
}
