// Local scan receipts contain hashes only, never Skill excerpts or timestamps.
import fs from 'node:fs';
import path from 'node:path';
import {hashTree,lfContent,readBoundedFile,sha256,walkFiles} from './hashing.mjs';
import {scanSkillBundle,scanFileName,MAX_FILES as SCAN_FILE_LIMIT,MAX_DEPTH} from './skill-scan.mjs';
import {atomicWriteFile,withProjectionLock} from './concurrency.mjs';
import {emitFailure,fail,records,root} from './cli/core.mjs';
import {loadSettings} from '../commands/settings.mjs';

export function scanStrict(opts={}){
  if(opts.strict&&opts.noStrict)fail('Choose --strict or --no-strict, not both.');
  return opts.strict===true||(!opts.noStrict&&loadSettings().preferences?.scan?.strict===true);
}
function rawScanHash(dir){
  const limits={maxFiles:SCAN_FILE_LIMIT+1,maxDepth:MAX_DEPTH};
  const links=[];
  walkFiles(dir,(file,entry)=>{if(entry.isSymbolicLink())links.push([path.relative(dir,file).replaceAll(path.sep,'/'),fs.readlinkSync(file)]);},limits);
  return sha256(JSON.stringify([hashTree(dir,{content:lfContent,...limits}),links.sort()]));
}
function sourceLocations(scan,dir,sourceDir){
  if(!sourceDir)return;
  const headers=new Map(),files=new Map();
  walkFiles(dir,(file,entry)=>{
    if(entry.isFile()&&path.basename(file)==='SKILL.md'){
      const relative=path.relative(dir,file).replaceAll(path.sep,'/');
      files.set(scanFileName(relative),relative);
    }
  },{maxFiles:SCAN_FILE_LIMIT+1,maxDepth:MAX_DEPTH});
  for(const finding of scan.findings){
    if(!/(^|\/)SKILL\.md$/.test(finding.file)||!finding.line)continue;
    if(!headers.has(finding.file)){
      const relative=files.get(finding.file);
      if(!relative)continue;
      const candidate=readBoundedFile(path.join(dir,relative)).replaceAll('\r\n','\n').replace(/^\uFEFF/,'');
      const sourceFile=path.join(sourceDir,relative);
      const source=fs.existsSync(sourceFile)?readBoundedFile(sourceFile).replaceAll('\r\n','\n').replace(/^\uFEFF/,''):'';
      const header=text=>text.match(/^---\n[\s\S]*?\n---\n/)?.[0]||'';
      const generated=header(candidate),original=header(source);
      headers.set(finding.file,{generated:generated.split('\n').length-1,original:original.split('\n').length-1,sameBody:candidate.slice(generated.length)===source.slice(original.length)});
    }
    const header=headers.get(finding.file);
    if(finding.line<=header.generated)finding.location='normalized frontmatter';
    else if(header.sameBody)finding.line+=header.original-header.generated;
  }
}
export function scanHash(dir,name=path.basename(dir)){
  try{return rawScanHash(dir);}
  catch(error){if(error.code==='scan-limit')error.message=`${name}: ${error.message}`;throw error;}
}
export function inspectSkill(dir,name,members=[],{sourceDir}={}){
  const hash=scanHash(dir,name),scan=scanSkillBundle(dir);
  if(hash!==scanHash(dir,name))fail(`${name}: content changed during scan; retry.`);
  sourceLocations(scan,dir,sourceDir);
  return {dir,name,hash,scan,members:members.map(member=>inspectSkill(member.dir,member.name,[],{sourceDir:sourceDir&&path.join(sourceDir,path.relative(dir,member.dir))}))};
}
export function scanFields(unit){
  return {scan:unit.scan,...(unit.members?.length?{members:unit.members.map(member=>({name:member.name,...scanFields(member)}))}:{})};
}
function readScanState(workspaceRoot=root){
  const file=path.join(workspaceRoot,'registry','scan-state.json');
  if(!fs.existsSync(file))return {schema_version:1,skills:{}};
  let state;
  const invalid=()=>fail('scan-state.json is invalid; restore it or remove it and run pitbox scan --all.');
  try{state=JSON.parse(fs.readFileSync(file,'utf8'));}catch{invalid();}
  if(state?.schema_version!==1||!state.skills||typeof state.skills!=='object'||Array.isArray(state.skills)||Object.entries(state.skills).some(([name,hash])=>!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)))invalid();
  return state;
}
export function recordScans(units,{pruneTo=null,workspaceRoot=root}={}){
  withProjectionLock(path.join(workspaceRoot,'registry','scan-state.lock'),()=>{
    const skills=new Map(Object.entries(readScanState(workspaceRoot).skills));
    // scan --all is the authoritative sweep: receipts for Skills that left the registry do not survive it.
    if(pruneTo)for(const name of [...skills.keys()])if(!pruneTo.has(name))skills.delete(name);
    const record=unit=>{
      if(scanHash(unit.dir,unit.name)!==unit.hash)fail(`${unit.name}: content changed since the scan; run pitbox scan ${unit.name}.`);
      skills.set(unit.name,unit.hash);
      for(const member of unit.members||[])record(member);
    };
    for(const unit of units)record(unit);
    atomicWriteFile(path.join(workspaceRoot,'registry','scan-state.json'),JSON.stringify({schema_version:1,skills:Object.fromEntries([...skills].sort(([a],[b])=>a<b?-1:a>b?1:0))},null,2)+'\n');
  });
}
// Carry reviewed receipts through Pitbox's own writes, including ancestor bundle hashes.
// Missing or stale receipts stay that way; a metadata operation cannot approve hand edits.
export function preserveScanReceipts(changed,write){
  const state=readScanState().skills;
  const affected=records().filter(record=>changed.some(unit=>unit.dir===record.dir||unit.dir.startsWith(record.dir+path.sep)));
  const limited=new Set();
  const reviewed=affected.filter(record=>{
    try{return state[record.manifest.name]===scanHash(record.dir,record.manifest.name);}
    catch(error){if(error.code!=='scan-limit')throw error;limited.add(record.manifest.name);return false;}
  });
  const result=write();
  const units=[];
  for(const record of reviewed){
    const moved=changed.find(unit=>unit.dir===record.dir);
    try{units.push(inspectSkill(moved?.afterDir||record.dir,record.manifest.name));}
    catch(error){if(error.code!=='scan-limit')throw error;limited.add(record.manifest.name);}
  }
  if(units.length||limited.size)recordScans(units,{pruneTo:limited.size?new Set(Object.keys(state).filter(name=>!limited.has(name))):null});
  return result;
}
export function scanReview(units,opts,{beforeSync=false,strictSkills=null}={}){
  const strict=scanStrict(opts),state=beforeSync?readScanState().skills:null;
  const warnings=[],errors=[],lines=[],notableLines=[],blockingLines=[];
  let high=0,medium=0,low=0;
  const blocks=[];
  for(const unit of units){
    const blockStrict=strict&&(!strictSkills||strictSkills.has(unit.name));
    // Text mode reviews high and medium findings and collapses lows to one line; JSON keeps every finding.
    const block=[`SCAN ${unit.name}: ${unit.scan.summary.high} high, ${unit.scan.summary.medium} medium, ${unit.scan.summary.low} low`];
    if(!unit.scan.summary.high)block.push(`No blocking findings. Medium and low findings are for review; see pitbox scan ${unit.name} --json.`);
    const findings=[...unit.scan.findings].sort((a,b)=>['high','medium','low'].indexOf(a.severity)-['high','medium','low'].indexOf(b.severity));
    for(const finding of findings){
      warnings.push({type:'scan-finding',skill:unit.name,message:`${unit.name}: ${finding.severity} ${finding.rule} ${finding.file}:${finding.line}${finding.location?' ('+finding.location+')':''}`,...finding});
      if(finding.severity!=='low')block.push(`FINDING ${finding.severity} ${finding.rule} ${unit.name}/${finding.file}:${finding.line}${finding.location?' ('+finding.location+')':''} ${finding.excerpt}`);
    }
    if(blockStrict)blockingLines.push(...block.filter(line=>line.startsWith('FINDING high ')));
    if(unit.scan.summary.low)block.push(`${unit.name}: ${unit.scan.summary.low} low (see --json)`);
    blocks.push({unit,block});
    high+=unit.scan.summary.high;
    medium+=unit.scan.summary.medium;
    low+=unit.scan.summary.low;
    if(blockStrict&&unit.scan.summary.high)errors.push({code:'scan-high',message:`${unit.name}: ${unit.scan.summary.high} high scan finding(s); blocked by strict scanning.`});
    if(beforeSync&&state[unit.name]!==unit.hash){
      const missing=state[unit.name]===undefined;
      const code=missing?'scan-missing':'scan-stale';
      const message=missing
        ?`${unit.name}: never scanned, run pitbox scan ${unit.name} before sync.`
        :`${unit.name}: changed since its last scan, run pitbox scan ${unit.name} before sync.`;
      warnings.push({type:code,skill:unit.name,message});
      if(blockStrict)errors.push({code,message});
    }
  }
  const staleLines=warnings.filter(w=>w.type==='scan-missing'||w.type==='scan-stale').map(w=>`WARN ${w.message}`);
  const highLine=high?`WARN ${high} high scan finding(s). Review before continuing.`:null;
  const totals=units.length?`${units.length} Skill${units.length===1?'':'s'}: ${high} high, ${medium} medium, ${low} low`:null;
  lines.push(...blocks.flatMap(entry=>entry.block),...staleLines,...(highLine?[highLine]:[]),...(totals?[totals]:[]));
  // sync-family text output stays quiet for unchanged, reviewed Skills: only high findings or missing/stale receipts print.
  const notable=blocks.filter(({unit})=>unit.scan.summary.high||beforeSync&&state[unit.name]!==unit.hash);
  if(notable.length)notableLines.push(...notable.flatMap(entry=>entry.block),...staleLines,...(highLine?[highLine]:[]),...(totals?[totals]:[]));
  return {warnings,errors,lines,notableLines,blockingLines,question:high?` WARNING: ${high} high scan finding(s). Continue after review?`:''};
}
export function scanBlocked(command,opts,review,plan=[],data=null){
  if(!review.errors.length)return false;
  if(opts.json)emitFailure(command,review.errors,{warnings:review.warnings,plan,data});
  else{
    // Keep actionable high locations visible without warning or totals noise.
    for(const line of review.blockingLines)console.error(line);
    for(const error of review.errors)console.error(`BLOCK ${error.message}`);
    process.exitCode=1;
  }
  return true;
}
