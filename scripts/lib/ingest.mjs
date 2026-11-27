import {spawnSync} from 'node:child_process';
import path from 'node:path';
import YAML from 'yaml';
import {atomicWriteFile} from './concurrency.mjs';
import {hashFile,readBoundedFile,sha256,walkFiles} from './hashing.mjs';
import {parseSkill,readYaml} from './workspace.mjs';
import {normalizeInput} from './input-normalizer.mjs';
import {MAX_FILES,MAX_DEPTH} from './skill-scan.mjs';

export const relativeSourcePath=(root,dir)=>path.relative(root,dir).split(path.sep).join('/')||'.';

export function sourceBytesDigest(dir,{maxFiles=MAX_FILES+1,maxDepth=MAX_DEPTH}={}){
  const files=[];
  walkFiles(dir,(file,entry)=>{
    if(entry.isFile())files.push([relativeSourcePath(dir,file),hashFile(file)]);
  },{skip:entry=>['.git','node_modules','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc'),maxFiles,maxDepth});
  files.sort(([a],[b])=>Buffer.compare(Buffer.from(a),Buffer.from(b)));
  return sha256(JSON.stringify(files));
}

export function captureSource(dir,{upstreamPath='.',gitDir,ref,url,prefix=null}={}){
  const fm=parseSkill(readBoundedFile(path.join(dir,'SKILL.md')))?.frontmatter;
  const author=fm?.metadata?.author??fm?.author;
  const gitSource=gitDir&&ref&&normalizeInput(url);
  const log=gitSource?.kind==='github'
    ?spawnSync('git',['--literal-pathspecs','-C',gitDir,'log','-1','--format=%cI',ref,'--',upstreamPath],
      {encoding:'utf8',timeout:10000,windowsHide:true})
    :null;
  const date=log?.status===0?Date.parse(log.stdout.trim()):NaN;
  return {
    upstream_name:typeof fm?.name==='string'?fm.name.trim():null,
    upstream_path:upstreamPath,
    declared_author:typeof author==='string'?author:null,
    source_owner:gitSource?.kind==='github'?gitSource.owner:null,
    source_digest:{algorithm:'sha256',value:sourceBytesDigest(dir)},
    changed_at:Number.isFinite(date)?new Date(date).toISOString():null,
    prefix
  };
}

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
