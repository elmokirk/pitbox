import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseSkill} from './workspace.mjs';

function fingerprint(record){
  const parsed=parseSkill(record.skillText);
  if(!parsed)throw new Error('invalid Skill frontmatter');
  const frontmatter=structuredClone(parsed.frontmatter);
  delete frontmatter.name;
  if(frontmatter.metadata){
    for(const key of ['author','version','schema_version','created_at','updated_at'])delete frontmatter.metadata[key];
  }
  const hash=createHash('sha256').update(JSON.stringify(frontmatter)).update('\0').update(parsed.body);
  function visit(directory){
    for(const entry of fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      const file=path.join(directory,entry.name);
      if(entry.isSymbolicLink())throw new Error('linked reference cannot be compared');
      if(entry.isDirectory()){visit(file);continue;}
      if(!entry.isFile())throw new Error('unreadable reference type');
      if(directory===record.dir&&['SKILL.md','skill.yaml'].includes(entry.name))continue;
      hash.update(path.relative(record.dir,file).replaceAll(path.sep,'/')).update('\0').update(fs.readFileSync(file)).update('\0');
    }
  }
  visit(record.dir);
  return hash.digest('hex');
}

export function auditDuplicates(records){
  const exactByHash=new Map(),sourceByUrl=new Map(),warnings=[];
  for(const record of records.filter(r=>r.manifest?.name)){
    try{
      const digest=fingerprint(record);
      if(!exactByHash.has(digest))exactByHash.set(digest,[]);
      exactByHash.get(digest).push(record);
    }catch(error){warnings.push({type:'unscanned',message:`${record.manifest.name}: ${error.message}`});}
    const meta=record.manifest.provenance_meta||{};
    if(meta.origin_url){
      const source=`${meta.origin_url}\0${meta.origin_ref||''}`;
      if(!sourceByUrl.has(source))sourceByUrl.set(source,[]);
      sourceByUrl.get(source).push(record.manifest.name);
    }
  }
  const exact=[...exactByHash].map(([digest,items])=>({digest,skills:items.filter(r=>!items.some(parent=>parent!==r&&r.dir.startsWith(parent.dir+path.sep))).map(r=>({name:r.manifest.name,author:r.manifest.author,layer:r.manifest.provenance_meta?.layer||null,path:r.relDir})).sort((a,b)=>a.name.localeCompare(b.name))})).filter(group=>group.skills.length>1).sort((a,b)=>a.skills[0].name.localeCompare(b.skills[0].name));
  const shared_sources=[...sourceByUrl].filter(([,names])=>names.length>1).map(([key,names])=>({origin_url:key.split('\0')[0],origin_ref:key.split('\0')[1]||null,skills:names.sort()})).sort((a,b)=>a.origin_url.localeCompare(b.origin_url));
  return {exact,shared_sources,warnings,scanned:records.filter(r=>r.manifest?.name).length-warnings.length};
}
