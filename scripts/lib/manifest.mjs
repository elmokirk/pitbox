import {hashFile,sha256} from './hashing.mjs';
import YAML from 'yaml';
import {atomicWriteFile} from './concurrency.mjs';
import {resolveActor} from './actor.mjs';
import {upgradeManifest} from './legacy-manifest.mjs';

export function stampManifest(next,actor=resolveActor(),at=new Date().toISOString()){
  return {...next,provenance_meta:{...next.provenance_meta,updated_at:at,updated_by:actor}};
}
export function assertManifestCurrent(record){
  const current=hashFile(record.manifestPath||`${record.dir}/skill.yaml`);
  if(current!==sha256(record.manifestText))throw Object.assign(new Error('Skill changed meanwhile; preview again'),{
    code:'plan-stale',hint:'Reload the Skill and preview the action again.'
  });
}
// Callers hold their command lock. destination supports a prepared bundle swap;
// lifecycle-only writes deliberately preserve attribution. A rollback passes restore:true to put back the original bytes.
export function writeManifest(record,next,actor=resolveActor(),{stamp=true,destination,restore=false}={}){
  const upgraded=restore?next:upgradeManifest(next);
  const manifest=stamp?stampManifest(upgraded,actor):upgraded;
  const text=typeof manifest==='string'?manifest:YAML.stringify(manifest,{sortMapEntries:true,lineWidth:0});
  assertManifestCurrent(record);
  atomicWriteFile(destination||record.manifestPath||`${record.dir}/skill.yaml`,text);
  return manifest;
}
