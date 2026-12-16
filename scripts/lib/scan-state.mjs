import {scanReport} from './scan-report.mjs';
// Local scan receipts contain hashes only, never Skill excerpts or timestamps.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {upgradeManifest} from './legacy-manifest.mjs';
import {writeManifest} from './manifest.mjs';
import {hashTree,readBoundedFile,sha256,walkFiles} from './hashing.mjs';
import {scanSkillBundle,scanFileName,MAX_FILES as SCAN_FILE_LIMIT,MAX_DEPTH} from './skill-scan.mjs';
import {atomicWriteFile,withProjectionLock} from './concurrency.mjs';
import {emitFailure,fail,opsLogFile,records,root} from './cli/core.mjs';
import {countOf} from './skill-name.mjs';
import {redact} from './redact.mjs';
import {loadSettings} from '../commands/settings.mjs';
import {confirmationChannel,resolveVia} from './actor.mjs';

// Identifies the scanner's rules: any change to the scanner module changes it, so a stored High count from older
// rules is never reused.
export const SCAN_RULES_VERSION=sha256(fs.readFileSync(new URL('./skill-scan.mjs',import.meta.url))).slice(0,16);
const scanDiagnostic=(code,message,hint,identity={})=>redact({code,message,hint,...identity},{hideUrls:true});

export function scanStrict(opts={}){
  if(opts.strict&&opts.noStrict)fail('Choose --strict or --no-strict, not both.');
  return opts.strict===true||(!opts.noStrict&&loadSettings().preferences?.scan?.strict===true);
}
function rawScanHash(dir,options={}){
  const limits={skip:options.skip,maxFiles:SCAN_FILE_LIMIT+1,maxDepth:MAX_DEPTH};
  const links=[];
  walkFiles(dir,(file,entry)=>{if(entry.isSymbolicLink())links.push([path.relative(dir,file).replaceAll(path.sep,'/'),fs.readlinkSync(file)]);},limits);
  return sha256(JSON.stringify([hashTree(dir,{...options,...limits}),links.sort()]));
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
export function withScanFingerprint(provenance,unit){
  return {...provenance,reviewed:{...provenance?.reviewed,scan_fingerprint:unit.hash}};
}
export function writeIntakeScanFingerprints(unit,approvedAt,{reviewedHash}={}){
  const writes=[];
  const prepare=current=>{
    const manifestPath=path.join(current.dir,'skill.yaml');
    const manifestText=readBoundedFile(manifestPath);
    const manifest=upgradeManifest(YAML.parse(manifestText));
    manifest.provenance_meta=withScanFingerprint(manifest.provenance_meta,current);
    delete manifest.provenance_meta.reviewed.approved_at;
    delete manifest.provenance_meta.reviewed.via;
    // via is recorded only with a review that happened: the owner's acceptance of High findings.
    if(approvedAt)Object.assign(manifest.provenance_meta.reviewed,{approved_at:approvedAt,via:confirmationChannel()||resolveVia()});
    writes.push([{manifestPath,manifestText},YAML.stringify(manifest,{lineWidth:0})]);
    for(const member of current.members||[])prepare(member);
  };
  prepare(unit);
  let preparedHash;
  if(reviewedHash){
    const contents=new Map(writes.map(([record,text])=>[record.manifestPath,Buffer.from(text)]));
    preparedHash=exactScanHash(unit.dir,file=>contents.get(file)??fs.readFileSync(file));
    assertReviewedBytes(unit.dir,unit.name,reviewedHash);
  }
  for(const [record,text] of writes)writeManifest(record,text,undefined,{stamp:false});
  return preparedHash;
}
export function exactScanHash(dir,readFile,skip){
  try{return rawScanHash(dir,{readFile,skip});}
  catch(error){
    if(error.code==='scan-limit'){
      const diagnostic=scanDiagnostic('scan-limit','The Skill exceeds the scan limits for activation or installation.',
        'Reduce the file count, depth or size, then preview the action again.');
      throw Object.assign(new Error(diagnostic.message,{cause:error}),diagnostic);
    }
    if(['stale-bundle','ENOENT','ENOTDIR'].includes(error.code)){
      const diagnostic=scanDiagnostic('plan-stale','The reviewed Skill changed before writing.',
        'Check the current Skill and preview the action again.');
      throw Object.assign(new Error(diagnostic.message,{cause:error}),diagnostic);
    }
    throw error;
  }
}

export function findingsApprovals(unit,{command,approved_at,plan_ref}){
  const own=unit.scan.summary.high?[{
    command,skill:unit.name,result:0,reviewed:{approved_at,plan_ref,
      scan_fingerprint:unit.hash,bytes_digest:exactScanHash(unit.dir),findings_digest:findingsDigest(scanSkillBundle(unit.dir))}
  }]:[];
  return [...own,...(unit.members||[]).flatMap(member=>findingsApprovals(member,{command,approved_at,plan_ref}))];
}

function findingsDigest(scan){
  const high=scan.findings.filter(f=>f.severity==='high').map(({file,line,rule})=>JSON.stringify([file,line,rule]));
  return sha256(JSON.stringify(high.sort()));
}

export function recordedApproval(dir,name,hash,scan,workspaceRoot){
  const log=opsLogFile(workspaceRoot);
  const provenance=YAML.parse(readBoundedFile(path.join(dir,'skill.yaml')))?.provenance_meta;
  const {approved_at,scan_fingerprint}=provenance?.reviewed||{};
  if(typeof approved_at!=='string'||typeof scan_fingerprint!=='string'||!fs.existsSync(log))return;
  const findings=findingsDigest(scan);
  return fs.readFileSync(log,'utf8').split('\n').filter(Boolean).some(line=>{
    try{
      const row=JSON.parse(line),review=row.reviewed;
      return row.result===0&&row.skill===name&&typeof review?.plan_ref==='string'&&review.approved_at===approved_at&&review.scan_fingerprint===scan_fingerprint&&
        review.bytes_digest===hash&&review.findings_digest===findings;
    }catch{return false;}
  })?{approved_at,scan_fingerprint}:undefined;
}

function staleBytes(name){
  const error=scanDiagnostic('plan-stale','The reviewed Skill bytes changed before writing.',
    'Preview the action again and review the current Skill.',{skill:name});
  return Object.assign(new Error(error.message),error);
}

export function assertReviewedBytes(dir,name,expectedHash){
  let current;
  try{current=exactScanHash(dir);}
  catch(error){
    if(!['scan-limit','plan-stale'].includes(error.code))throw error;
    throw staleBytes(name);
  }
  if(expectedHash!==current)throw staleBytes(name);
}

// acceptAt records the owner's reviewed acceptance into the pending manifest write.
export function assertAcceptedFindings(dir,name,{expectedHash,manifestWrites,manifestPath,approvalPlan,workspaceRoot,acceptAt}={}){
  const before=exactScanHash(dir);
  if(expectedHash&&before!==expectedHash)throw staleBytes(name);
  const scan=scanSkillBundle(dir);
  assertReviewedBytes(dir,name,before);
  if(!scan.summary.high)return;
  let reviewed=recordedApproval(dir,name,before,scan,workspaceRoot);
  if(!reviewed&&acceptAt&&manifestWrites&&manifestPath){
    const manifest=upgradeManifest(YAML.parseDocument(manifestWrites.get(manifestPath)??readBoundedFile(manifestPath)));
    reviewed={approved_at:acceptAt,scan_fingerprint:scanHash(dir,name)};
    manifest.setIn(['provenance_meta','reviewed','scan_fingerprint'],reviewed.scan_fingerprint);
    manifest.setIn(['provenance_meta','reviewed','approved_at'],acceptAt);
    manifest.setIn(['provenance_meta','reviewed','via'],confirmationChannel()||resolveVia());
    manifestWrites.set(manifestPath,String(manifest));
  }
  if(!reviewed){
    const error=scanDiagnostic('scan-high','The Skill has High findings without approval for these bytes.',
      /[\\/]skills[\\/]inbox[\\/]/.test(dir)?`Ask the owner. On yes, accept them with pitbox activate ${name} --accept-findings and preview again.`
        :`Ask the owner to review with pitbox scan ${name}. To keep the findings, turn the Skill Off, then the owner runs `+
          `pitbox activate ${name} --accept-findings in a terminal and confirms. Preview the action again after that.`,{skill:name});
    throw Object.assign(new Error(error.message),error,{findings:scan.findings});
  }
  if(manifestWrites){
    return {...reviewed,plan_ref:approvalPlan,findings_digest:findingsDigest(scan),
      bytes_digest:exactScanHash(dir,file=>manifestWrites.has(file)?Buffer.from(manifestWrites.get(file)):fs.readFileSync(file))};
  }
}

const locationsOnly=({rule,severity,file,line,location,withheld})=>({
  rule,severity,file,line,...(location?{location}:{}),...(withheld&&{withheld})
});

export function scanFields(unit,{acceptFindings=false,locations=acceptFindings}={}){
  const scan=locations?{...unit.scan,findings:unit.scan.findings.map(locationsOnly)}:unit.scan;
  return {scan,...(unit.members?.length?{members:unit.members.map(member=>({name:member.name,...scanFields(member,{locations})}))}:{})};
}
function readScanState(workspaceRoot=root){
  const file=path.join(workspaceRoot,'registry','scan-state.json');
  if(!fs.existsSync(file))return {schema_version:1,skills:{},summaries:{}};
  let state;
  const invalid=()=>fail('scan-state.json is invalid; restore it or remove it and run pitbox scan --all.');
  try{state=JSON.parse(fs.readFileSync(file,'utf8'));}catch{invalid();}
  if(state?.schema_version!==1||!state.skills||typeof state.skills!=='object'||Array.isArray(state.skills)||Object.entries(state.skills).some(([name,hash])=>!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)))invalid();
  if(state.summaries===null||typeof state.summaries!=='object'||Array.isArray(state.summaries))state.summaries={};
  return state;
}
// The scan state for read-only callers (the review gate): null instead of an error when it is missing or invalid.
// The parsed file is reused while its size, modification time and inode stay the same (it holds receipts, not Skill
// bytes; the gate still hashes every Skill it serves).
let quietCache=null;
export function readScanStateQuiet(workspaceRoot=root){
  try{
    const stat=fs.statSync(path.join(workspaceRoot,'registry','scan-state.json'),{throwIfNoEntry:false,bigint:true});
    const key=stat?[workspaceRoot,stat.size,stat.mtimeNs,stat.ino].join(':'):null;
    if(key&&quietCache?.key===key)return quietCache.state;
    const state=readScanState(workspaceRoot);
    quietCache=key?{key,state}:null;
    return state;
  }catch{return null;}
}
// A cheap fingerprint of a Skill folder: relative path, size, modification time and link target of every entry.
// It reads no file content, so a same-size edit with a restored timestamp passes it: use it only where no Skill text
// leaves Pitbox (the session reminder's count), never to decide whether text may be served.
export function statFingerprint(dir){
  const rows=[];
  walkFiles(dir,(file,entry)=>{
    const stat=fs.lstatSync(file);
    rows.push([path.relative(dir,file).replaceAll(path.sep,'/'),stat.size,stat.mtimeMs,entry.isSymbolicLink()?fs.readlinkSync(file):null]);
  },{maxFiles:SCAN_FILE_LIMIT+1,maxDepth:MAX_DEPTH});
  return sha256(JSON.stringify(rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)));
}
// The hash recorded by the last scan of this Skill, or undefined when it was never scanned.
export function scanReceipt(name,workspaceRoot=root){return readScanState(workspaceRoot).skills[name];}
export function recordScans(units,{pruneTo=null,workspaceRoot=root}={}){
  withProjectionLock(path.join(workspaceRoot,'registry','scan-state.lock'),()=>{
    const state=readScanState(workspaceRoot);
    const skills=new Map(Object.entries(state.skills));
    const summaries=new Map(Object.entries(state.summaries));
    // scan --all is the authoritative sweep: receipts for Skills that left the registry do not survive it.
    if(pruneTo)for(const name of [...skills.keys()])if(!pruneTo.has(name))skills.delete(name);
    const record=unit=>{
      if(scanHash(unit.dir,unit.name)!==unit.hash)fail(`${unit.name}: content changed since the scan; run pitbox scan ${unit.name}.`);
      skills.set(unit.name,unit.hash);
      // The High count of exactly these bytes under these scanner rules, and the folder's stat fingerprint.
      summaries.set(unit.name,{hash:unit.hash,rules:SCAN_RULES_VERSION,high:unit.scan.summary.high,files:statFingerprint(unit.dir)});
      for(const member of unit.members||[])record(member);
    };
    for(const unit of units)record(unit);
    for(const name of [...summaries.keys()])if(!skills.has(name))summaries.delete(name);
    const sorted=map=>Object.fromEntries([...map].sort(([a],[b])=>a<b?-1:a>b?1:0));
    atomicWriteFile(path.join(workspaceRoot,'registry','scan-state.json'),
      JSON.stringify({schema_version:1,skills:sorted(skills),summaries:sorted(summaries)},null,2)+'\n');
  });
}
// Carry reviewed receipts through Pitbox's own writes, including ancestor bundle hashes.
// Missing or stale receipts stay that way; a metadata operation cannot approve hand edits.
export function preserveScanReceipts(changed,write,workspaceRecords){
  const state=readScanState().skills;
  const affected=(workspaceRecords||records()).filter(record=>changed.some(unit=>unit.dir===record.dir||unit.dir.startsWith(record.dir+path.sep)));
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
  const warnings=[],errors=[],blockingLines=[];
  let high=0;
  for(const unit of units){
    const blockStrict=strict&&(!strictSkills||strictSkills.has(unit.name));
    const findings=(opts.acceptFindings||opts.locationsOnly?unit.scan.findings.map(locationsOnly):unit.scan.findings).map(finding=>({type:'scan-finding',skill:unit.name,message:`${unit.name}: ${finding.severity} ${finding.rule} ${finding.file}:${finding.line}${finding.location?' ('+finding.location+')':''}`,...finding}));
    warnings.push(...findings);
    if(blockStrict)blockingLines.push(...scanReport(findings,{...opts,severity:'high'}).lines.filter(line=>line.startsWith('FINDING ')||line.includes('FINDING high ')));
    high+=unit.scan.summary.high;
    if(blockStrict&&unit.scan.summary.high&&!opts.acceptFindings&&
      !(beforeSync&&recordedApproval(unit.dir,unit.name,exactScanHash(unit.dir),unit.scan)))
      errors.push(scanDiagnostic('scan-high','Strict scanning found a Skill with unaccepted High findings.',
        'Review the findings and resolve them before retrying.',{skill:unit.name}));
    if(beforeSync&&state[unit.name]!==unit.hash){
      const missing=state[unit.name]===undefined;
      const code=missing?'scan-missing':'scan-stale';
      const message=missing
        ?`${unit.name}: never scanned, run pitbox scan ${unit.name} before sync.`
        :`${unit.name}: changed since its last scan, run pitbox scan ${unit.name} before sync.`;
      warnings.push({type:code,skill:unit.name,message});
      if(blockStrict)errors.push(scanDiagnostic(code,message,`Run pitbox scan ${unit.name} and preview sync again.`,{skill:unit.name}));
    }
  }
  const staleLines=warnings.filter(w=>w.type==='scan-missing'||w.type==='scan-stale').map(w=>`WARN ${w.message}`);
  const display=scanReport(warnings.filter(w=>w.type==='scan-finding'),opts).lines;
  return {warnings,errors,lines:[...display,...staleLines],notableLines:beforeSync&&!warnings.length?[]:[...display,...staleLines],blockingLines,question:high?(opts.acceptFindings?` Explicitly accept ${countOf(high,'High finding')} for these bytes?`:` WARNING: ${countOf(high,'High finding')}. Continue after review?`):''};
}
export function scanBlocked(command,opts,review,plan=[],data=null){
  if(!review.errors.length)return false;
  if(opts.json)emitFailure(command,review.errors,{warnings:review.warnings,plan,data});
  else{
    const collapsed=review.blockingLines.length>3&&opts.severity===undefined&&opts.sort===undefined;
    for(const line of collapsed?review.blockingLines.slice(0,2):review.blockingLines)console.error(line);
    if(collapsed)console.error(`${countOf(review.blockingLines.length-2,'more High finding')}. Repeat with --severity high or --verbose for details.`);
    for(const error of review.errors)console.error(`BLOCK ${error.message}`);
    process.exitCode=1;
  }
  return true;
}
