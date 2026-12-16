import {operationCancelConsumed,operationShouldStop,operationSkipped,operationStageProgress,operationStep,trackOperation} from '../lib/operations.mjs';
import {batchError,batchItem} from '../lib/batch-receipt.mjs';
import {projectionPlan,refreshProjections} from './registry.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {removePath} from '../lib/fs-safe.mjs';
import {createHash} from 'node:crypto';
import {adoptionScanDirs,assertUnlinkedSource,directoryIdentity,harnessEntries} from '../lib/harness-paths.mjs';
import os from 'node:os';
import {beginOperation,SKILL_NAME_PATTERN,actionLock,checkPlanReference,emitFailure,fail,nowIso,planReference,previewOrConfirm,readPreview,records,report,root} from '../lib/cli/core.mjs';
import {extractZipSafe} from '../lib/zip.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {CATEGORIES} from '../lib/workspace.mjs';
import {scanHarnessSkills} from '../lib/harness-paths.mjs';
import {extractSkillName,sanitizeFolder} from '../lib/naming.mjs';
import {candidateUnit,copyTree,guessCategory,inspectUnit,intakeAcceptance,listSkillDirs,manifestTemplate,normalizedCandidate,registryNames,relPosix,sourceTree,stageUnits,stagingDestination,unitNames,validateUnitFrontmatter} from './ingest.mjs';
import {activeDestination} from './lifecycle.mjs';
import {hashTree,lfBytes,lfContent,hashFile,readBoundedFile,walkFiles} from '../lib/hashing.mjs';
import {exactScanHash,scanBlocked,scanFields,scanReview,scanStrict} from '../lib/scan-state.mjs';
import {MAX_FILES,MAX_DEPTH} from '../lib/skill-scan.mjs';

import {relativeSourcePath} from '../lib/ingest.mjs';
import {normalizeInput} from '../lib/input-normalizer.mjs';
import {sourceIdFor} from '../lib/source-id.mjs';
import {bundleRelativePath} from '../lib/skill-files.mjs';
import {compareSides,directorySide} from '../lib/copy-diff.mjs';
import {installerEntryDigest} from '../lib/install-source.mjs';

// Only paths created by this command reach here. Cleanup must never replace the
// staging outcome or prevent release of the action lock.
function cleanupAdoption(paths,lock){
  const warnings=[];
  try{
    for(const dir of paths.filter(Boolean)){
      try{removePath(dir,{recursive:true,force:true});}
      catch{
        const warning={type:'adoption-cleanup-failed',message:'Adoption cleanup could not remove an owned temporary copy. Check temporary-folder access; do not repeat a successful adoption.'};
        warnings.push(warning);console.warn(`WARN ${warning.message}`);
      }
    }
  }finally{lock?.release();}
  return warnings;
}

function gitObject(type,bytes){
  return createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest();
}
function installedGitTree(dir){
  const entries=fs.readdirSync(dir,{withFileTypes:true})
    .filter(entry=>entry.name!=='.git'&&entry.name!=='node_modules');
  const sortKey=entry=>Buffer.from(entry.name+(entry.isDirectory()?'/':''));
  const rows=[];
  for(const entry of entries.sort((a,b)=>Buffer.compare(sortKey(a),sortKey(b)))){
    const file=path.join(dir,entry.name);
    const tree=entry.isDirectory();
    if(!tree&&!entry.isFile())return null;
    const mode=tree?'40000':fs.statSync(file).mode&0o111&&process.platform!=='win32'?'100755':'100644';
    const hash=tree?installedGitTree(file):gitObject('blob',readBoundedFile(file,null));
    if(!hash)return null;
    rows.push(Buffer.concat([Buffer.from(`${mode} ${entry.name}\0`),hash]));
  }
  return gitObject('tree',Buffer.concat(rows));
}

// Mirrors skills@1.11.0 dist/_chunks/discovery.mjs: collectSkillFolderFiles and hashSkillFiles for ordinary files.
function framedInstallerHash(dir){
  const files=[];
  let linked=false;
  walkFiles(dir,(file,entry)=>{
    if(entry.isSymbolicLink())linked=true;
    if(entry.isFile())files.push([Buffer.from(relativeSourcePath(dir,file).replaceAll('\\','/')),file]);
  },{skip:entry=>!entry.isSymbolicLink()&&(entry.name==='metadata.json'||
      (entry.isDirectory()&&['.git','__pycache__','__pypackages__'].includes(entry.name))),
    maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});
  if(linked)return null;
  const hash=createHash('sha256');
  for(const [relative,file] of files.sort(([a],[b])=>Buffer.compare(a,b))){
    const bytes=lfBytes(readBoundedFile(file,null));
    hash.update(relative).update(`\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest('hex');
}

function matchingInstallerBytes(dir,expected){
  if(typeof expected!=='string')return false;
  if(/^[a-f0-9]{40}$/i.test(expected))return installedGitTree(dir)?.toString('hex')===expected.toLowerCase();
  if(!/^[a-f0-9]{64}$/i.test(expected))return false;
  const files=[];
  walkFiles(dir,(file,entry)=>{if(entry.isFile())files.push([relativeSourcePath(dir,file),file]);},
    {skip:entry=>['.git','node_modules'].includes(entry.name),maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});
  const hash=createHash('sha256');
  const wanted=expected.toLowerCase();
  try{
    for(const [relative,file] of files.sort(([a],[b])=>a.localeCompare(b)))hash.update(relative).update(readBoundedFile(file,null));
    if(hash.digest('hex')===wanted)return true;
  }catch(error){
    // The framed format can exclude a file that exceeds the legacy reader's limit.
    if(error.code!=='scan-limit')throw error;
  }
  return framedInstallerHash(dir)===wanted;
}
function installerEvidence(dir,name){
  const lock=process.env.XDG_STATE_HOME?path.join(process.env.XDG_STATE_HOME,'skills','.skill-lock.json')
    :path.join(os.homedir(),'.agents','.skill-lock.json');
  let entry;
  try{
    const state=JSON.parse(readBoundedFile(lock));
    if(state.version===3&&state.skills&&Object.hasOwn(state.skills,name))entry=state.skills[name];
  }catch{return null;}
  if(!entry)return null;
  try{
    walkFiles(dir,()=>{},{maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});
    if(!matchingInstallerBytes(dir,entry.skillFolderHash))return {matched:false};
    const digest=installerEntryDigest(entry);
    if(!entry.skillPath)return {matched:false,digest};
    const skillPath=bundleRelativePath(entry.skillPath);
    const source=normalizeInput(entry.sourceUrl||entry.source);
    if(path.posix.basename(skillPath)==='SKILL.md'){
      const ref=typeof entry.ref==='string'&&/^[a-f0-9]{40}$/i.test(entry.ref)?entry.ref:null;
      return {matched:true,digest,ref,upstreamPath:path.posix.dirname(skillPath),
        owner:entry.sourceType==='github'&&source.kind==='github'?source.owner:null};
    }
    return {matched:false,digest};
  }catch{return {matched:false};}
}
// Adopted copies group by the agent folder they came from; other folders by their own key.
const installedSourceId=harnesses=>sourceIdFor({kind:'installed',target:[...harnesses].sort()[0]});
function adoptionUnit(dir,name,{sourceRoot=dir,evidence=installerEvidence(dir,name),sourceId,harnesses=[]}={}){
  const sources=sourceTree(dir,{upstreamPath:evidence?.upstreamPath||relativeSourcePath(sourceRoot,dir)});
  if(evidence)for(const captured of sources.values()){
    captured.source_owner=evidence.owner??null;
    if(!evidence.matched)captured.source_digest=null;
  }
  const targets=['claude-code','codex'].filter(target=>harnesses.includes(target)).map(target=>target==='codex'?'agents':target);
  const installer=evidence?.digest&&targets.length?{digest:evidence.digest,targets}:null;
  return {dir,name,evidence,sources,
    ...(evidence||sourceId?{provenance:{
      ...(evidence?{origin_ref:evidence.ref??null}:{}),
      ...(sourceId?{source_id:sourceId}:{}),
      ...(installer?{adopted_installer:installer}:{})
    }}:{})};
}

function groupedAdoptionUnit(unit,snapshot){
  const harnesses=unit.sources.flatMap(source=>source.harnesses);
  return adoptionUnit(snapshot,unit.name,{sourceId:installedSourceId(harnesses),harnesses});
}

function adoptionActivations(units,opts){
  if(!opts.activate)return [];
  return units.map(({name})=>{
    const destination=activeDestination(stagingDestination(name,opts.category).dest);
    if(fs.lstatSync(destination,{throwIfNoEntry:false}))fail(`Active destination already exists for ${name}.`);
    return {step:{type:'activate',target:name,destination:relPosix(destination)},identity:directoryIdentity(destination)};
  });
}
const activationPlanFields=steps=>steps.map(({step})=>step);
const activationIntake=(opts,steps,warnings)=>opts.activate?{
  destinations:new Map(steps.map(({step,identity})=>[step.target,identity])),warnings
}:undefined;
const adoptionScanOptions=opts=>opts.activate?{...opts,strict:true,noStrict:false}:opts;

export async function adoptPathCommand(opts){
  const strict=scanStrict(opts),ingestedAt=nowIso();
  const dir=String(opts.path||'').trim();
  if(!dir)fail('Usage: pitbox adopt --path <dir> [--category X] [--json] [--yes] (Source-Adapter-Contract: docs/product/source-adapter-contract.md)');
  if(!fs.existsSync(dir)||!fs.statSync(dir).isDirectory())fail(`path is not a directory: ${dir}`);
  const abs=path.resolve(dir);
  assertUnlinkedSource(abs);
  // case-insensitive realpath checks catch junctions into the workspace.
  const realRoot=fs.realpathSync(root).toLowerCase();
  const realAbs=fs.realpathSync(abs).toLowerCase();
  if(realAbs===realRoot||realAbs.startsWith(realRoot+path.sep)||realRoot.startsWith(realAbs+path.sep)){
    fail('refusing: path is inside the workspace (use ingest-from for staging flows, or adopt an external dir).');
  }
  const sourceReal=fs.realpathSync(abs);
  const extraction=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-'));
  // Discovery, archive extraction and scans all use the same isolated source bytes.
  // The parent may contain multiple units; each unit retains its normal scan limits.
  const snapshotSource=target=>{
    if(fs.lstatSync(abs).isSymbolicLink()||fs.realpathSync(abs)!==sourceReal)fail('Adoption source changed or is linked; preview again');
    copyTree(abs,target,{rejectSymlinks:true,skillLimits:false});
  };
  const archiveWarnings=[];
  let units=[];
  let candidateTemps=[],lock;
  let receipt,receiptLines;
  const cleanupWarnings=[];
  try{
    const sourceSnapshot=path.join(extraction,'source',path.basename(abs));
    snapshotSource(sourceSnapshot);
    const sourceHash=copiedSourceHash(sourceSnapshot);
    units=listSkillDirs(sourceSnapshot);
    const archiveRoots=new Map(),archiveIds=new Map();
    const archives=[];
    walkFiles(sourceSnapshot,(file,entry)=>{if(entry.isFile()&&/\.skill$/i.test(entry.name))archives.push(file);},{skip:entry=>['node_modules','.git'].includes(entry.name)});
    for(const archive of archives){
      const dest=fs.mkdtempSync(path.join(extraction,'archive-'));
      try{
        extractZipSafe(archive,dest);
        // A Skill from an archive belongs to that archive's bytes, not to the folder that holds it.
        const sourceId=sourceIdFor({kind:'archive',path:archive});
        for(const unit of listSkillDirs(dest)){units.push(unit);archiveRoots.set(unit,dest);archiveIds.set(unit,sourceId);}
      }
      catch(e){archiveWarnings.push({code:'invalid-skill-archive',archive:relativeSourcePath(sourceSnapshot,archive),message:`${path.basename(archive)}: ${e.message}`});}
    }
    if(!units.length)throw new Error(`No valid SKILL.md or .skill archives found under ${abs}`);
  let rs=records();
  const installedDirs=new Map(scanHarnessSkills().map(copy=>[directoryIdentity(copy.dir),copy.harnesses]));
  const installedHarnesses=u=>archiveRoots.has(u)?null:installedDirs.get(directoryIdentity(path.resolve(abs,path.relative(sourceSnapshot,u))));
  const pathEvidence=(u,name)=>installedHarnesses(u)?installerEvidence(u,name):null;
  const folderSourceId=sourceIdFor({kind:'folder',path:sourceReal});
  const tpl=manifestTemplate();
  const plan=[];const collisions=[];const inputErrors=[];
  for(const u of units){
    try{validateUnitFrontmatter(u);}
    catch(error){if(error.code!=='invalid-frontmatter')throw error;inputErrors.push({code:error.code,message:error.message});continue;}
    const rootName=extractSkillName(u);
    for(const rawName of unitNames(u)){
      const n=rawName;
      if(!SKILL_NAME_PATTERN.test(n)){collisions.push({type:'invalid-name',name:n,hint:`schema-invalid name; unit '${rootName}' skipped`});continue;}
      if(registryNames(rs).has(n)){collisions.push({type:'collision',name:n,hint:`already governed; unit '${rootName}' skipped entirely`});continue;}
      if(rawName!==rootName)continue;
      const harnesses=installedHarnesses(u);
      const sourceId=archiveIds.get(u)||(harnesses?installedSourceId(harnesses):folderSourceId);
      plan.push(adoptionUnit(u,n,{
        sourceRoot:archiveRoots.get(u)||sourceSnapshot,evidence:pathEvidence(u,n),sourceId,harnesses:harnesses??[]
      }));
    }
  }
  const skippedWarnings=[...archiveWarnings.map(({code,message})=>({type:code,message})),...collisions];
  if(inputErrors.length){
    if(opts.json)return emitFailure('adopt --path',inputErrors,{plan:plan.map(p=>({type:'adopt',target:p.name})),warnings:skippedWarnings});
    fail(inputErrors.map(error=>error.message).join('\n'));
  }
  // Scan the normalized candidate: the review must cover the bytes a stage would write.
  const adoptProv={layer:'external',origin:'harness-adoption',origin_url:null,origin_ref:'',origin_note:'adopted from local path; source path withheld from manifest'};
  candidateTemps=[];
  for(const p of plan)candidateTemps.push(normalizedCandidate(p,{category:opts.category,prov:adoptProv,tpl,ingestedAt}));
  const scanOptions=adoptionScanOptions(opts);
  const scanned=candidateTemps.map((temp,i)=>inspectUnit(candidateUnit(plan[i],temp))),review=scanReview(scanned,scanOptions);
  const adoptWarnings=[...skippedWarnings,...review.warnings];
  const activations=adoptionActivations(plan,opts);
  const adoptRef=(hash,template,workspaceRecords)=>planReference('adopt-path',{source:abs,sourceHash:hash,strict,category:opts.category||null,...(opts.activate?{activate:adoptionActivations(plan,opts)}:{}),...(opts.acceptFindings?{accept_findings:true}:{}),template,units:plan.map(unit=>({name:unit.name,hash:copiedSourceHash(unit.dir),evidence:pathEvidence(unit.dir,unit.name)})),skipped:[...archiveWarnings.map(({code,archive})=>({code,archive})),...collisions.map(({type,name})=>({code:type,name}))],registry:workspaceRecords.map(record=>[record.manifest?.name,record.manifestSha256])});
  const planRef=adoptRef(sourceHash,tpl,rs);
  checkPlanReference(opts,planRef);
  const adoptPlan=[...plan.map((p,i)=>({type:'adopt',target:p.name,detail:opts.activate?'Copy for activation; source untouched':'skills/inbox (copied; source untouched)',...scanFields(scanned[i],opts)})),...activationPlanFields(activations),...projectionPlan];
  if(scanBlocked('adopt --path',opts,review,adoptPlan,{plan_ref:planRef}))return;
  if(await previewOrConfirm(opts,{command:'adopt --path',plan:adoptPlan,warnings:adoptWarnings,data:{plan_ref:planRef}},`Adopt ${opts.activate?'and activate ':''}${plan.length} unit(s)?${review.question}`,review.lines)!=='apply')return;
  if(!plan.length){
    if(opts.json){
      emitFailure('adopt --path',[{code:'nothing-to-adopt',message:'all units collided or invalid'}],{warnings:skippedWarnings});
      return;
    }
    throw new Error(`nothing to adopt. Colliding/invalid: ${collisions.map(c=>c.name).join(', ')}`);
  }
   if(skippedWarnings.length&&!opts.json)console.log(`WARN ${skippedWarnings.length} skipped (collisions/invalid): ${collisions.map(c=>c.name).join(', ')}`);
  // pre-validate root and member names before staging any unit.
  // a mid-loop collideOther failure must never leave orphaned half-staged dirs.
  const governedNames=registryNames(rs);
  for(const p of plan){
    for(const n of unitNames(p.dir)){
      if(!governedNames.has(n))continue;
      const msg=`pre-adopt check: member "${n}" of ${p.name} collides with the registry; aborting before any copy`;
      if(opts.json){
        emitFailure('adopt --path',[{code:'member-collision',message:msg}],{warnings:skippedWarnings});
        return;
      }
      throw new Error(msg);
    }
  }
   if(!opts.json)console.log(`Will adopt ${plan.length} unit(s) from ${opts.acceptFindings?'the selected source':abs} into skills/${opts.activate?'active':'inbox'}/ (copy; source untouched; private).`);
   lock=actionLock();
   rs=records();
   const verifiedSnapshot=path.join(extraction,'verified',path.basename(abs));
   snapshotSource(verifiedSnapshot);
   // Bind interactive approval too: --expect is optional, the reviewed plan is not.
   checkPlanReference({...opts,yes:true,expect:planRef},adoptRef(copiedSourceHash(verifiedSnapshot),manifestTemplate(),rs));
   // Only the retained, reviewed snapshot reaches staging, never the live source.
   const stagedUnits=stageUnits(plan,{
     category:opts.category,
     tpl,
     rs,
     provenance:adoptProv,
     ledgerOrigin:'harness-adoption',
     idPrefix:'adopt',
     idSource:abs,
     ingestedAt,scanOptions,acceptance:intakeAcceptance(opts,'adopt --path',planRef,scanned),
     activation:activationIntake(opts,activations,adoptWarnings)
   });
   refreshProjections(adoptWarnings);
   const actions=stagedUnits.map(unit=>({type:'adopt',target:unit.name,result:`${unit.targetRel}${unit.members?` (${unit.members} members)`:''}`}));
   receipt={command:'adopt --path',actions:[...actions,...stagedUnits.flatMap(unit=>unit.activation?[unit.activation]:[])],warnings:adoptWarnings,data:{adopted:actions.length,items:stagedUnits.map(unit=>batchItem({skill:unit.name},'succeeded'))}};
   receiptLines=[...stagedUnits.map(unit=>`PASS adopted ${unit.name} -> ${unit.targetRel}`),`PASS adopted ${actions.length} unit(s).`];
   }finally{
     cleanupWarnings.push(...cleanupAdoption([...candidateTemps,extraction],lock));
   }
   receipt.warnings.push(...cleanupWarnings);
   report(opts,receipt,receiptLines);
}
export function copiedSourceHash(dir){
  const rows=[];
  walkFiles(dir,(file,entry)=>{
    if(entry.isFile())rows.push([path.relative(dir,file).replaceAll(path.sep,'/'),hashFile(file)]);
  },{skip:entry=>['node_modules','.git','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc')});
  return planReference('copyable-source',rows.sort(([a],[b])=>a.localeCompare(b)));
}

const ADOPT_ALL_LIMIT=500;
const ADOPT_ALL_HINT='Compare the listed copies, then pass the chosen folder to adopt with the --path option.';
// Reuse the harness scanner's directory enumeration and physical-source identity,
// retaining errors that the legacy name-only scan cannot represent.
function discoverAdoptionSources(){
  const seen=new Map(),errors=[];
  for(const [harness,dir] of adoptionScanDirs()){
    try{
      const stat=fs.statSync(dir,{throwIfNoEntry:false});
      if(!stat)continue;
      if(!stat.isDirectory())throw Object.assign(new Error('Not a directory'),{code:'ENOTDIR'});
      for(const entry of harnessEntries([[harness,dir]])){
        const location=entry.realpath||entry.location,key=directoryIdentity(location);
        if(seen.has(key)){seen.get(key).harnesses.push(harness);continue;}
        let name=entry.name,error;
        try{
          if(!entry.realpath)throw Object.assign(new Error('Source unavailable'),{code:'unavailable-source'});
          if(!fs.statSync(path.join(location,'SKILL.md'),{throwIfNoEntry:false}))continue;
          name=extractSkillName(location);
        }catch(cause){error=cause.code||'source-unreadable';}
        seen.set(key,{name,dir:location,harnesses:[harness],error});
      }
    }catch(error){errors.push({code:error.code||'discovery-failed',harness,message:'Installed source directory could not be fully inspected.'});}
  }
  return {candidates:[...seen.values()],errors};
}
function assertAdoptionSource(dir){
  const absolute=path.resolve(dir),real=fs.realpathSync(absolute);
  // Parent aliases (such as macOS /var -> /private/var) are valid; the
  // source directory itself must still be an ordinary, unlinked directory.
  const physicalEntry=path.join(fs.realpathSync(path.dirname(absolute)),path.basename(absolute));
  if(fs.lstatSync(absolute).isSymbolicLink()||real!==physicalEntry)fail('Adoption source changed or is linked; preview again');
  const source=directoryIdentity(real),workspace=directoryIdentity(root);
  if(source===workspace||source.startsWith(workspace+path.sep)||workspace.startsWith(source+path.sep))fail('Adoption source is inside or contains the workspace; use the governed ingest flow.');
  walkFiles(real,(file,entry)=>{
    if(!entry.isFile()||fs.lstatSync(file).nlink>1)fail('Adoption source contains linked or unsupported entries; repair or exclude this unit.');
  },{skip:entry=>['node_modules','.git','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc'),maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});
}
function adoptionCatalog(rs,candidates,discoveryErrors=[]){
  discoveryErrors=[...discoveryErrors,...rs.filter(record=>record.loadError||record.manifestError||!record.manifest?.name).map(record=>({code:'registry-incomplete',existing_path:record.relDir,message:'Workspace names could not be fully inspected; repair the registry before adoption.'}))];
  const grouped=new Map(),contentHashes=new Map(),modified=new Map();
  for(const candidate of candidates){
    const source={path:candidate.dir,harnesses:[...new Set(candidate.harnesses)].sort(),names:[],sha256:null,source_id:null,errors:[],conflicts:[],scan_status:'pending'};
    try{
      if(candidate.error)throw Object.assign(new Error('Source unreadable'),{code:candidate.error});
      assertAdoptionSource(source.path);
      source.names=unitNames(source.path).map((name,index)=>({name,role:index?'member':'root'}));
      validateUnitFrontmatter(source.path);
      const names=new Set();
      for(const {name} of source.names){
        if(name.length>128||!SKILL_NAME_PATTERN.test(name))throw Object.assign(new Error('Invalid name'),{code:'invalid-name'});
        if(names.has(name))throw Object.assign(new Error('Duplicate name inside unit'),{code:'duplicate-unit-name'});
        names.add(name);
      }
      source.sha256=copiedSourceHash(source.path);
      const skip=entry=>['node_modules','.git','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc');
      contentHashes.set(source,hashTree(source.path,{content:lfContent,skip,maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH}));
      let newest=0;
      walkFiles(source.path,file=>{newest=Math.max(newest,fs.lstatSync(file).mtimeMs);},{skip,maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});
      modified.set(source,newest);
      source.source_id=planReference('adopt-source',{name:candidate.name,path:source.path,sha256:source.sha256,names:source.names});
    }catch(error){
      const detail=error.code==='invalid-frontmatter'&&error.message.endsWith('description must be a non-empty string')?'description must be a non-empty string':'source inspection failed';
      source.errors.push({code:error.code||'invalid-source',message:`${candidate.name}: ${detail}; repair or exclude this unit.`});
    }
    if(!grouped.has(candidate.name))grouped.set(candidate.name,{name:candidate.name,sources:[],divergent:false});
    grouped.get(candidate.name).sources.push(source);
  }
  const units=[...grouped.values()].sort((a,b)=>a.name.localeCompare(b.name));
  const owners=new Map();
  for(const unit of units)for(const source of unit.sources)for(const {name} of source.names){
    if(!owners.has(name))owners.set(name,new Set());owners.get(name).add(unit.name);
  }
  for(const unit of units){
    unit.sources.sort((a,b)=>a.path.localeCompare(b.path));
    const valid=unit.sources.filter(source=>!source.errors.length);
    unit.state=new Set(valid.map(source=>contentHashes.get(source))).size>1?'content-differs'
      :new Set(valid.map(source=>source.sha256)).size>1?'line-endings-only':'identical';
    unit.divergent=unit.state==='content-differs';
    unit.difference=null;unit.changed_files=[];unit.changed_files_total=0;
    const newest=unit.divergent?[...valid].sort((a,b)=>modified.get(b)-modified.get(a)||b.harnesses.length-a.harnesses.length||a.path.localeCompare(b.path))[0]:null;
    for(const source of unit.sources)source.newest=source===newest;
    if(unit.divergent){
      const base=directorySide(valid[0].path),changes=new Map(),sentences=[];
      for(const source of valid.slice(1)){
        if(contentHashes.get(source)===contentHashes.get(valid[0]))continue;
        const side=directorySide(source.path);
        for(const [dir,target] of [[valid[0].path,base],[source.path,side]])walkFiles(dir,(file,entry)=>{
          const rel=path.relative(dir,file).replaceAll(path.sep,'/');
          if(entry.isFile()&&!target.files.has(rel)){const stat=fs.lstatSync(file);target.files.set(rel,{abs:file,size:stat.size,mtimeMs:stat.mtimeMs});}
        },{skip:entry=>['node_modules','.git','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc'),maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});
        const diff=compareSides(base,side,{maxHunkLines:0,summaryOnly:true});
        const files=diff.files.filter(file=>file.status!=='same');
        for(const file of files)changes.set(`${file.path}:${file.status}`,{path:file.path,kind:file.status});
        const details=files.slice(0,3).map(file=>`${file.status==='added'?'adds':file.status==='removed'?'removes':'changes'} ${file.path}${file.lines_added===null?'':` (+${file.lines_added}/-${file.lines_removed} lines)`}`).join(', ');
        sentences.push(`Copy ${unit.sources.indexOf(source)+1} ${details||'has content changes beyond the comparison limit'}${files.length>3?` and ${files.length-3} more files`:''}`);
      }
      unit.changed_files_total=changes.size;
      unit.changed_files=[...changes.values()].slice(0,50);
      unit.difference=sentences.join('; ')+'.';
    }
    for(const source of unit.sources)for(const {name,role} of source.names){
      for(const record of rs.filter(record=>record.manifest?.name===name))source.conflicts.push({code:'registry-collision',name,role,existing_path:record.relDir});
      const other=[...(owners.get(name)||[])].filter(owner=>owner!==unit.name).sort();
      if(other.length)source.conflicts.push({code:'candidate-collision',name,role,units:other});
    }
  }
  return {catalog_version:1,complete:!discoveryErrors.length,discovery_errors:discoveryErrors,units};
}
function defaultAdoptionPlan(catalog,{limit=ADOPT_ALL_LIMIT}={}){
  const plan=[],skipped=[];let remaining=0;
  for(const unit of catalog.units){
    const paths=unit.sources.map(source=>source.path),sources=unit.sources;
    const reason=unselectedReason(unit,{includeDivergence:true});
    if(reason){skipped.push({name:unit.name,reason,paths,...(reason==='divergent-copies'?{hint:ADOPT_ALL_HINT}:{})});continue;}
    if(plan.length>=limit){remaining++;continue;}
    plan.push({name:unit.name,dir:sources[0].path,hash:sources[0].sha256,source_id:sources[0].source_id,names:sources[0].names,sources:sources.map(source=>({dir:source.path,harnesses:source.harnesses}))});
  }
  return {plan,skipped,remaining,discovered:catalog.units.length};
}
function unselectedReason(unit,{includeDivergence=false}={}){
  const {sources}=unit;
  if(sources.some(source=>source.conflicts.some(conflict=>conflict.code==='registry-collision'&&conflict.role==='root')))return 'already-governed';
  if(sources.some(source=>source.errors.length))return 'invalid-source';
  if(includeDivergence&&unit.divergent)return 'divergent-copies';
  return sources.some(source=>source.conflicts.length)?'name-conflict':null;
}
export function planAdoptAll(rs,candidates,opts={}){
  return defaultAdoptionPlan(adoptionCatalog(rs,candidates),opts);
}
function selectedAdoptionPlan(catalog,value){
  const ids=String(value).split(',');
  if(!ids.length||ids.length>ADOPT_ALL_LIMIT||ids.some(id=>! /^[a-f0-9]{64}$/.test(id))||new Set(ids).size!==ids.length)fail('--sources requires 1 to 500 distinct source IDs from a fresh adoption catalog.');
  const plan=[],taken=new Set(),errors=[];
  for(const id of ids){
    const unit=catalog.units.find(unit=>unit.sources.some(source=>source.source_id===id));
    if(!unit){
      const error=batchError('plan-stale','Plan changed because a selected source changed or is unavailable.',
        'Reload the installed Skills and review the new selection.');
      throw Object.assign(new Error(error.message),error);
    }
    const source=unit.sources.find(source=>source.source_id===id);
    if(taken.has(unit.name))fail('Choose exactly one reviewed source per root name.');
    taken.add(unit.name);
    errors.push(...source.errors,...source.conflicts.filter(conflict=>conflict.code==='registry-collision').map(conflict=>({...conflict,message:`${unit.name}: ${conflict.name} collides with the workspace registry.`})));
    plan.push({name:unit.name,dir:source.path,hash:source.sha256,source_id:id,names:source.names,sources:[{dir:source.path,harnesses:source.harnesses}]});
  }
  const names=new Set();
  for(const unit of plan)for(const {name,role} of unit.names){
    if(names.has(name))errors.push({code:'candidate-collision',name,role,message:`${unit.name}: ${name} collides with another selected unit.`});
    names.add(name);
  }
  plan.sort((a,b)=>a.name.localeCompare(b.name));
  return {plan,errors,skipped:catalog.units.filter(unit=>!taken.has(unit.name)).map(unit=>({name:unit.name,reason:unselectedReason(unit)||'not-selected',paths:unit.sources.map(source=>source.path)})),remaining:0,discovered:catalog.units.length};
}

async function adoptAllCommand(opts){
  const strict=scanStrict(opts),ingestedAt=nowIso();
  let rs=records();
  const discover=()=>{const {candidates,errors}=discoverAdoptionSources();return adoptionCatalog(rs,candidates,errors);};
  const catalog=discover();
  if(opts.catalog||!catalog.complete){
    if(!catalog.complete){
      if(opts.json)emitFailure('adopt --all',[batchError('discovery-incomplete','Installed source discovery is incomplete; nothing can be applied.', 'Check the agent source folders and refresh the adoption catalog.')],{data:catalog});
      else fail('Installed source discovery is incomplete; request the JSON catalog for errors.');
    }else report(opts,{command:'adopt --all',data:catalog},catalog.units.map(unit=>`${unit.name}: ${unit.sources.length} source(s); review names, errors and conflicts with --json before selecting.`));
    return;
  }
  const makePlan=current=>opts.sources!==undefined?selectedAdoptionPlan(current,opts.sources):defaultAdoptionPlan(current);
  const found=makePlan(catalog);
  if(found.errors?.length){
    if(opts.acceptFindings&&opts.yes){
      const error=batchError('plan-stale','The adoption plan changed after findings review.',
        'Reload the installed Skills and review the new selection.');
      throw Object.assign(new Error(error.message),error);
    }
    const errors=[{code:'selection-conflict',message:'Selected units have unresolved name conflicts; exclude conflicting units and preview again.'},...found.errors];
    if(opts.json)emitFailure('adopt --all',errors,{data:{...catalog,selected:found.plan.length}});
    else fail(errors.map(error=>error.message).join('\n'));
    return;
  }
  if(!found.plan.length&&!found.skipped.length){
    report(opts,{command:'adopt --all',data:{adoptable:0,skipped:[],remaining:0}},'No installed ungoverned Skills found in your agents.');
    return;
  }
  const tpl=manifestTemplate();
  const adoptProv={layer:'external',origin:'harness-adoption',origin_url:null,origin_ref:'',origin_note:'adopted from local harness dirs (adopt --all); paths withheld from manifest'};
  const scanned=[],valid=[];
  const reviewCleanupWarnings=[];
  for(const unit of found.plan){
    let temp,snapshot;
    try{
      // Fingerprint both sides of normalization so review and approval bind the same bytes.
      assertAdoptionSource(unit.dir);
      if(copiedSourceHash(unit.dir)!==unit.hash)fail('Adoption source changed; preview again');
      snapshot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-review-'));
      copyTree(unit.dir,snapshot,{rejectSymlinks:true});
      if(copiedSourceHash(snapshot)!==unit.hash)fail('Adoption source changed; preview again');
      const candidate=groupedAdoptionUnit(unit,snapshot);
      temp=normalizedCandidate(candidate,{prov:adoptProv,tpl,ingestedAt});
      const scan=inspectUnit(candidateUnit({dir:snapshot,name:unit.name},temp));
      if(copiedSourceHash(unit.dir)!==unit.hash)fail('Adoption source changed; preview again');
      if(opts.acceptFindings)scan.exactHash=exactScanHash(scan.dir);
      scanned.push(scan);valid.push(unit);
    }catch(error){
      if(opts.sources!==undefined)throw error;
      const source=catalog.units.find(candidate=>candidate.name===unit.name).sources.find(source=>source.source_id===unit.source_id);
      source.errors.push({code:error.code||'candidate-review-failed',message:`${unit.name}: normalized review failed; repair or exclude this unit.`});
      found.skipped.push({name:unit.name,reason:'candidate-review-failed',paths:[unit.dir]});
    }finally{
      reviewCleanupWarnings.push(...cleanupAdoption([temp,snapshot]));
    }
  }
  found.plan=valid;
  const review=scanReview(scanned,opts);
  // Reporting labels for unsupported roots are never usable Skill identities.
  // Keep the original names in catalog/plan binding, not in repeated UI warnings.
  const displaySkipped=found.skipped.map((skip,index)=>({...skip,name:skip.name.length>128?`[Unsupported root name ${index+1}: over 128 characters]`:skip.name}));
  const skippedItems=displaySkipped.map((skip,index)=>{
    const identity=SKILL_NAME_PATTERN.test(skip.name)&&skip.name.length<=128?{skill:skip.name}:{source:`Installed source ${index+1}`};
    const code=skip.reason==='invalid-source'||skip.reason==='candidate-review-failed'?skip.reason:'selection-conflict';
    const message=skip.reason==='already-governed'?'This Skill already exists in the workspace.':
      skip.reason==='divergent-copies'?'The installed copies differ.':
        skip.reason==='not-selected'?'This Skill was left out of the selection.':'The installed source needs review before adoption.';
    return batchItem(identity,'skipped',batchError(code,message,skip.hint||'Review the adoption catalog and select an eligible source.',identity));
  });
  const skipWarning=skip=>({type:skip.reason,name:skip.name,message:`${skip.name}: ${skip.reason}; excluded from this batch`,...(skip.hint?{hint:skip.hint}:{})});
  const warnings=[...displaySkipped.map(skipWarning),...review.warnings,...reviewCleanupWarnings];
  const adoptRef=(discoveryResult,template,workspaceRecords)=>planReference('adopt-all',{
    strict,template,...(opts.acceptFindings?{accept_findings:true}:{}),
    selection:opts.sources===undefined?null:String(opts.sources).split(',').sort(),
    units:discoveryResult.plan.map(unit=>({name:unit.name,sha256:unit.hash,source_id:unit.source_id,names:unit.names,evidence:installerEvidence(unit.dir,unit.name),sources:unit.sources.map(source=>source.dir).sort()})),
    skipped:discoveryResult.skipped.map(skip=>[skip.name,skip.reason,skip.paths]),
    remaining:discoveryResult.remaining,
    registry:opts.sources===undefined?workspaceRecords.map(record=>record.manifest?.name).filter(Boolean).sort()
      :workspaceRecords.map(record=>[record.manifest?.name,record.manifestSha256]).sort(([a],[b])=>String(a).localeCompare(String(b)))
  });
  const planRef=adoptRef(found,tpl,rs);
  if(opts.sources!==undefined&&opts.yes&&!opts.expect)fail('Selected adoption requires --expect from the reviewed selection preview.');
  checkPlanReference(opts,planRef);
  const data={...catalog,plan_ref:planRef,selected:found.plan.length,adoptable:found.plan.length,deferred:found.skipped.length,skipped:displaySkipped,remaining:found.remaining,items:skippedItems};
  const showExcerpts=opts.sources!==undefined&&!opts.yes;
  const adoptPlan=[...found.plan.map((unit,i)=>({type:'adopt',target:unit.name,detail:'skills/inbox (copied; source untouched)',source_sha256:unit.hash,source_harnesses:[...new Set(unit.sources.flatMap(source=>source.harnesses))].sort(),source_path:unit.dir,...scanFields(scanned[i],{...opts,locations:opts.acceptFindings&&!showExcerpts})})),...projectionPlan];
  if(scanBlocked('adopt --all',opts,review,adoptPlan,data))return;
  const lines=[
    `Will stage ${found.plan.length} installed Skill(s) into skills/inbox/ (copy; installed files stay untouched).`,
    ...found.plan.map(unit=>`PLAN adopt: ${unit.name} from ${unit.dir}`),
    ...projectionPlan.map(item=>`PLAN projection: ${item.target}`),
    ...displaySkipped.map(skip=>`SKIP ${skip.name}: ${skip.reason}${skip.paths?` (${skip.paths.join(' | ')})`:''}${skip.hint?` ${skip.hint}`:''}`),
    ...(found.remaining?[`${found.remaining} more adoptable Skill(s) remain; run pitbox adopt --all again after this batch.`]:[]),
    ...review.lines
  ];
  if(!found.plan.length){
    const inputErrors=catalog.units.flatMap(unit=>unit.sources.flatMap(source=>source.errors));
    if(inputErrors.length){
      if(opts.json)emitFailure('adopt --all',inputErrors,{warnings,data});
      else fail(inputErrors.map(error=>error.message).join('\n'));
    }
    else if(opts.yes&&found.skipped.length){
      if(opts.json)emitFailure('adopt --all',[{code:'nothing-to-adopt',message:'No units selected for adoption; review the catalog and resolve or exclude conflicts.'}],{warnings,data});
      else fail('Nothing to adopt; review the catalog and resolve or exclude conflicts.');
    }
    else if(opts.json)emit(envelope({command:'adopt --all',plan:[],warnings,data}));
    else{for(const line of lines)console.log(line);console.log('Nothing to adopt.');}
    return;
  }
  const next=`Next: pitbox adopt --all${opts.sources!==undefined?` --sources ${opts.sources}`:''}${opts.strict?' --strict':opts.noStrict?' --no-strict':''}${opts.acceptFindings?' --accept-findings':''} --yes --expect ${planRef}`;
  if(await previewOrConfirm(opts,{command:'adopt --all',plan:adoptPlan,warnings,data},`Adopt ${found.plan.length} Skill(s)?${review.question}`,[...lines,next])!=='apply')return;
  const lock=actionLock();
  let stagedUnits=null;
  const snapshots=[];
  try{
    if(scanStrict(opts)!==strict)fail('Scan mode changed; request a fresh preview.');
    rs=records();
    const refreshed=discover();
    if(!refreshed.complete)fail('Installed source discovery changed or is incomplete; preview again');
    const stagePlan=makePlan(refreshed);
    if(stagePlan.errors?.length)fail('Selected source or registry changed; preview again');
    const deferred=found.skipped.filter(skip=>skip.reason==='candidate-review-failed');
    stagePlan.plan=stagePlan.plan.filter(unit=>!deferred.some(skip=>skip.name===unit.name));
    stagePlan.skipped.push(...deferred);
    // Interactive confirmation is bound too, even when --expect was omitted.
    checkPlanReference({...opts,yes:true,expect:planRef},adoptRef(stagePlan,manifestTemplate(),rs));
    // Apply only isolated bytes that still match the reviewed source hashes.
    beginOperation('adopt --all','Bring installed Skills',stagePlan.plan.length,{...opts,operationItems:stagePlan.plan.map(unit=>unit.name)},lock);
    const units=stagePlan.plan.map(unit=>{
      assertAdoptionSource(unit.dir);
      const snapshot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-all-'));snapshots.push(snapshot);
      copyTree(unit.dir,snapshot,{rejectSymlinks:true});
      if(copiedSourceHash(snapshot)!==unit.hash)fail('Adoption source changed; preview again');
      return groupedAdoptionUnit(unit,snapshot);
    });
    stagedUnits=stageUnits(units,{
      tpl,
      rs,
      provenance:adoptProv,
      ledgerOrigin:'harness-adoption',
      idPrefix:'adopt',
      idSource:'adopt-all',onStage:(name,processed)=>{
        if(operationShouldStop())return false;
        operationStageProgress(name,processed);
      },
      ingestedAt,scanOptions:opts,acceptance:intakeAcceptance(opts,'adopt --all',planRef,scanned)
    });
    operationSkipped(displaySkipped.map(item=>item.name));
    for(const {name} of stagedUnits)operationStep(name,1,[name]);
    refreshProjections(warnings);
  }finally{warnings.push(...cleanupAdoption(snapshots,lock));}
  const actions=stagedUnits.map((unit,index)=>({type:'adopt',target:unit.name,result:unit.targetRel,
    ...(opts.acceptFindings&&adoptPlan[index].scan?.summary?.high?{accepted_high:true}:{})}));
  const cancelled=operationCancelConsumed();
  const notRun=found.plan.slice(stagedUnits.length).map(unit=>{
    const identity={skill:unit.name};
    return batchItem(identity,'skipped',batchError('not-run','Import stopped before this Skill was added.',
      'Review the remaining installed Skills before importing them.',identity));
  });
  const result={command:'adopt --all',actions,warnings,data:{selected:found.plan.length,adopted:actions.length,deferred:found.skipped.length,
    skipped:displaySkipped,remaining:found.remaining,cancelled,items:[...stagedUnits.map(unit=>batchItem({skill:unit.name},'succeeded')),...notRun,...skippedItems]}};
  report(opts,result,[
    ...stagedUnits.map(unit=>`PASS adopted ${unit.name} -> ${unit.targetRel}`),
    `PASS adopted ${actions.length} unit(s).`,
    ...(cancelled?[`Import cancelled. ${notRun.length} selected Skill(s) were not added.`]:[]),
    ...(found.remaining?[`NOTE ${found.remaining} adoptable Skill(s) remain; run pitbox adopt --all again for the next batch.`]:[])
  ]);
}
export async function adoptCommand(name,opts){
  const strict=scanStrict(opts),ingestedAt=nowIso();
  let rs=records();
  if(!name){
    listAdoptCandidates(rs,opts);
    return;
  }
  const cands=scanHarnessSkills();
  const match=cands.filter(c=>c.name===name);
  if(!match.length)fail(`No harness-installed skill named "${name}" found. Run pitbox adopt to list candidates.`);
  if(registryNames(rs).has(name))fail(`Skill "${name}" is already governed in the workspace registry; adopt only covers ungoverned skills.`);
  for(const source of match){
    validateUnitFrontmatter(source.dir);
    for(const member of unitNames(source.dir))if(registryNames(rs).has(member))fail(`Member "${member}" of ${name} collides with the workspace registry. Exclude the bundle or choose a non-conflicting source.`);
  }
  const grouped=planAdoptAll(rs,match);
  if(!grouped.plan.length&&grouped.skipped[0]?.reason!=='divergent-copies')fail(`Cannot adopt "${name}": ${grouped.skipped[0]?.reason||'source inspection failed'}. Review pitbox adopt --all --catalog --json.`);
  if(!grouped.plan.length){
    const folders=match.map(candidate=>candidate.dir).join(', ');
    fail(`Multiple independent installations named "${name}" differ: ${folders}. Compare the folders before choosing a path.`
      +'\nRead the available adoption options:\npitbox help adopt');
  }
  const first={...grouped.plan[0],harnesses:[...new Set(match.flatMap(copy=>copy.harnesses))].sort()};
  const comparePath=value=>process.platform==='win32'?value.toLowerCase():value;
  if(comparePath(first.dir).startsWith(comparePath(fs.realpathSync(root)+path.sep)))fail('An adoption source inside the workspace must use the governed ingest flow.');
  const cat=CATEGORIES.includes(opts.category)?opts.category:guessCategory(name);
  const names=unitNames(first.dir);
  const target=`skills/inbox/${cat}/${sanitizeFolder(name)}`;
  // no absolute local paths in publishable manifests; harness adoption has no origin_url.
  const provenance={
    layer:'external',
    origin:'harness-adoption',
    origin_url:null,
    origin_ref:'',
    source_id:installedSourceId(first.harnesses),
    origin_note:`adopted from local harness dir (${first.harness||'harness'}); path withheld from manifest`
  };
  // Scan the normalized candidate: the preview covers the bytes a stage would write.
  const candidateTemp=normalizedCandidate(adoptionUnit(first.dir,name,{harnesses:first.harnesses}),
    {category:cat,prov:provenance,tpl:manifestTemplate(),ingestedAt});
  let scanned;
  const cleanupWarnings=[];
  try{scanned=inspectUnit(candidateUnit({dir:first.dir,name},candidateTemp));if(opts.acceptFindings)scanned.exactHash=exactScanHash(scanned.dir);}
  finally{cleanupWarnings.push(...cleanupAdoption([candidateTemp]));}
  const scanOptions=adoptionScanOptions(opts);
  const review=scanReview([scanned],scanOptions);
  review.warnings.push(...cleanupWarnings);
  const activations=adoptionActivations([{name}],opts);
  const plan=[{type:'adopt',target,source_harnesses:first.harnesses,source_path:first.dir,...scanFields(scanned,opts)},...activationPlanFields(activations),...projectionPlan];
  const adoptRef=(sourceHash,workspaceRecords,harnesses,sources=match)=>planReference('adopt',{name,strict,...(opts.activate?{activate:adoptionActivations([{name}],opts)}:{}),...(opts.acceptFindings?{accept_findings:true}:{}),category:cat,target,source:first.dir,sources:sources.map(copy=>[copy.dir,copiedSourceHash(copy.dir)]).sort(),source_sha256:sourceHash,evidence:installerEvidence(first.dir,name),harnesses,member_names:names,template:manifestTemplate(),registry:workspaceRecords.map(r=>[r.manifest?.name,r.manifestSha256]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))});
  const planRef=adoptRef(copiedSourceHash(first.dir),rs,first.harnesses);
  checkPlanReference(opts,planRef);
  const intro=`Will copy "${name}" from ${first.dir} into ${activations[0]?.step.destination||target}. Harness copies stay untouched.`;
  if(scanBlocked('adopt',opts,review,plan,{plan_ref:planRef}))return;
  if(await previewOrConfirm(opts,{command:'adopt',plan,warnings:review.warnings,data:{plan_ref:planRef}},`Adopt ${opts.activate?'and activate ':''}${name}?${review.question}`,[intro,...review.lines])!=='apply')return;
  const lock=actionLock();
  let snapshot=null;
  let staged;
  try{
    if(lock){
      rs=records();
      const candidates=scanHarnessSkills().filter(c=>c.name===name);
      const refreshed=planAdoptAll(rs,candidates);
      if(refreshed.plan.length!==1||refreshed.plan[0].dir!==first.dir)fail('Adoption source or registry changed; preview again');
      snapshot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-plan-'));
      copyTree(first.dir,snapshot);
      checkPlanReference({...opts,yes:true,expect:planRef},
        adoptRef(copiedSourceHash(snapshot),rs,[...new Set(candidates.flatMap(copy=>copy.harnesses))].sort(),candidates));
    }
    [staged]=stageUnits([adoptionUnit(snapshot||first.dir,name,{harnesses:first.harnesses})],{
      category:cat,
      tpl:manifestTemplate(),
      rs,
      provenance,
      ledgerOrigin:'harness-adoption',
      idPrefix:'adopt',
      idSource:first.dir,
      ingestedAt,scanOptions,acceptance:intakeAcceptance(opts,'adopt',planRef,[scanned]),
      activation:activationIntake(opts,activations,review.warnings)
    });
    refreshProjections(review.warnings);
  }finally{
    review.warnings.push(...cleanupAdoption([snapshot],lock));
  }
  report(opts,
    {command:'adopt',actions:[{type:'adopt',target:name,result:staged.targetRel},...(staged.activation?[staged.activation]:[])],warnings:review.warnings,data:{members:staged.members,items:[batchItem({skill:name},'succeeded')]}},
    `PASS adopted ${name} -> ${staged.targetRel}.`
  );
}
function listAdoptCandidates(rs,opts={}){
  const governed=registryNames(rs);
  const cands=scanHarnessSkills();
  if(!cands.length){if(opts.json)emit(envelope({command:'adopt',data:{candidates:[]}}));else console.log('No harness skill dirs with SKILL.md found.');return;}
  const byName=new Map();
  for(const c of cands){
    if(!byName.has(c.name))byName.set(c.name,[]);
    byName.get(c.name).push(c);
  }
  const rows=[];
  for(const [name,list] of byName){
    const harnesses=[...new Set(list.flatMap(c=>c.harnesses))].sort().join(',');
    const dirs=[...new Set(list.map(c=>c.dir))].join(' | ');
    rows.push({name,harnesses,dirs,governed:governed.has(name)?'yes':'no'});
  }
  rows.sort((a,b)=>a.name.localeCompare(b.name));
  const candidates=readPreview(rows,opts.verbose),remaining=rows.length-candidates.length;
  if(opts.json){emit(envelope({command:'adopt',data:{candidates,...(remaining?{omitted:{candidates:remaining}}:{})}}));return;}
  console.log(`${'NAME'.padEnd(40)} ${'HARNESS DIR(S)'.padEnd(50)} GOVERNED`);
  for(const r of candidates)console.log(`${r.name.padEnd(40)} ${r.harnesses.padEnd(50)} ${r.governed}`);
  if(remaining)console.log(`${remaining} more installed Skills. Run pitbox adopt --verbose.`);
  const ung=rows.filter(r=>r.governed==='no').length;
  console.log(`\n${rows.length} skill dir(s) across harnesses. ${ung} ungoverned.`);
  const example=rows.find(row=>row.governed==='no'&&SKILL_NAME_PATTERN.test(row.name));
  if(example){
    console.log('Adopt one Skill:');
    console.log(`  pitbox adopt ${example.name} --yes`);
  }else if(!ung)console.log('All listed Skills are already governed.');
}

const trackedAdoptAllCommand=trackOperation(adoptAllCommand);
export {trackedAdoptAllCommand as adoptAllCommand};
