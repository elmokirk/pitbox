// Ingest ledger (ingest/ledger.yaml): ingest-from records each staged Skill, update reads the recorded source.
import path from 'node:path';
import YAML from 'yaml';
import {atomicWriteFile} from './concurrency.mjs';
import {readYaml} from './workspace.mjs';

const LEDGER='ingest/ledger.yaml';

function readYamlSafe(file){
  try{return readYaml(file);}catch{return null;}
}

function serializeLedger(doc){
  return YAML.stringify(doc,{sortMapEntries:true,lineWidth:0});
}

export function readIngestLedger(root=process.cwd()){
  const parsed=readYamlSafe(path.join(path.resolve(root),LEDGER));
  if(!parsed||typeof parsed!=='object') return {schema_version:1,entries:[]};
  return {
    schema_version:parsed.schema_version||1,
    entries:Array.isArray(parsed.entries)?parsed.entries:[]
  };
}

export function writeIngestLedger(root=process.cwd(),doc){
  const normalized={schema_version:1,entries:Array.isArray(doc?.entries)?doc.entries:[]};
  normalized.entries.sort((a,b)=>{
    const at=Date.parse(a.status_at||'');
    const bt=Date.parse(b.status_at||'');
    if(at!==bt) return bt-at;
    return String(a.ingest_id||'').localeCompare(String(b.ingest_id||''));
  });
  atomicWriteFile(path.join(path.resolve(root),LEDGER),serializeLedger(normalized));
  return normalized;
}
