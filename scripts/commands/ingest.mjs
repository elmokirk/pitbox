import {batchError,batchItem} from '../lib/batch-receipt.mjs';
import {addCache} from '../lib/add-cache.mjs';
import {projectionPlan,refreshProjections} from './registry.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {copyPath,removePath} from '../lib/fs-safe.mjs';
import {stampManifest} from '../lib/manifest.mjs';
import {atomicWriteFile,renameWithRetry} from '../lib/concurrency.mjs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';
import {GIT_BIN,GIT_CLONE_TIMEOUT_MS,PACKAGE_DIR,actionLock,checkPlanReference,emitFailure,fail,nowIso,opsAppend,
  parseSkillLoose,planReference,previewOrConfirm,records,report,requireValidWorkspace,root,
  textPlanLines} from '../lib/cli/core.mjs';
import {countOf,isSkillName,MAX_SKILL_NAME_LENGTH} from '../lib/skill-name.mjs';
import {HARNESS_PATHS,directoryIdentity,installTargets,targetScopes,scanTargetInstallations,unknownInstallTargetIds,unsupportedTarget} from '../lib/harness-paths.mjs';
import {captureSource,relativeSourcePath,readIngestLedger,writeIngestLedger} from '../lib/ingest.mjs';
import {CATEGORIES,parseSkill,syncMirrors,validateSkillDescription,sha256,bundleHash,normalizedBundleHash,validateWorkspace}
  from '../lib/workspace.mjs';
import {readPackReferences} from '../lib/pack-export.mjs';
import {ZipExtractError,extractZipSafe,isZipMagic} from '../lib/zip.mjs';
import {extractSkillName,normalizeVersion,sanitizeFolder} from '../lib/naming.mjs';
import {normalizeInput,sanitizeOriginUrl} from '../lib/input-normalizer.mjs';
import {bundleRelativePath} from '../lib/skill-files.mjs';
import {redact} from '../lib/redact.mjs';
import {sourceIdFor} from '../lib/source-id.mjs';
import {assertUnlinkedPath} from '../lib/copy-diff.mjs';
import {loadSettings} from './settings.mjs';
import {activateCommand,activateStagedUnit,activeDestination,activationSourceDigest,readYamlSafe} from './lifecycle.mjs';
import {loadMembers,loadRecord,resolveFolderTargets,syncCommand,syncDestinationIdentities,syncSkillToHarnesses} from './sync.mjs';
import {readBoundedFile,hashFile,hashTree,skipSkillCopyEntry,walkFiles} from '../lib/hashing.mjs';
import {MAX_FILES,MAX_DEPTH} from '../lib/skill-scan.mjs';
import {assessFolderTarget} from './harness.mjs';
import {copiedSourceHash} from './adopt.mjs';
import {assertReviewedBytes,exactScanHash,findingsApprovals,inspectSkill,writeIntakeScanFingerprints,recordScans,scanBlocked,scanFields,scanReview,scanStrict} from '../lib/scan-state.mjs';

export function nowHash(v=''){
  return createHash('sha1').update(String(v)).digest('hex').slice(0,16);
}
const CATEGORY_PREFIXES=[
  [/^(nuxt|gsap|threejs|pg-|postgresql|glsl|shader|view-transition)/,'engineering'],
  [/^(brand|campaign|social|voice|lead|branding)/,'business'],
  [/^(webos|design|art|visual|creative|copy|page|scrolly)/,'creative'],
  [/^(learning|writing|research)/,'knowledge']
];
export function guessCategory(name){
  const n=String(name||'').toLowerCase();
  for(const [re,cat] of CATEGORY_PREFIXES) if(re.test(n)) return cat;
  return 'knowledge';
}
export function copyTree(src,dest,{rejectSymlinks=false,skillLimits=true}={}){
  try{walkFiles(src,(file,entry)=>{
    if(rejectSymlinks&&entry.isSymbolicLink())fail(`Cannot safely copy a linked file or directory: ${file}`);
  },{skip:skipSkillCopyEntry,...(skillLimits?{maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH}:{})});}
  catch(error){if(error.code==='scan-limit')error.message=`${path.basename(src)}: ${error.message}`;throw error;}
  // Files and folders only: links are left out, as before, and the copy is verified.
  copyPath(src,dest,{recursive:true,links:'skip',filter:file=>file===src||!skipSkillCopyEntry({name:path.basename(file)})});
}
function extractZipFileSafe(zipFile,destDir){
  try{return extractZipSafe(zipFile,destDir);}
  catch(e){fail(e instanceof ZipExtractError?e.message:`zip extraction failed: ${e.message}`);}
}
export function listSkillDirs(base){
  const out=[];
  const walk=(dir)=>{
    // A dir with SKILL.md is one unit (a bundle root keeps its member tree); do not descend.
    if(fs.statSync(path.join(dir,'SKILL.md'),{throwIfNoEntry:false})?.isFile()){out.push(dir);return;}
    let children=[];
    try{children=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()&&e.name!=='node_modules'&&e.name!=='.git');}catch{}
    for(const c of children)walk(path.join(dir,c.name));
  };
  walk(base);
  return out;
}
// The Source key comes from the intake context only; a source skill.yaml never supplies it (S5).
function intakeSourceId(normalized,archiveSha256){
  if(normalized.kind==='github')return sourceIdFor(normalized);
  return normalized.kind==='zip'?sourceIdFor({kind:'archive',sha256:archiveSha256}):sourceIdFor({kind:'folder',path:normalized.path});
}
function sourceProvenance(normalized,sourceRef){
  if(normalized.kind==='github')return {origin:'github',origin_url:sanitizeOriginUrl(normalized.url),origin_ref:sourceRef||''};
  const source=normalized.path;
  const originUrl=sanitizeOriginUrl(/[?#]/.test(source)?pathToFileURL(source).href:source);
  return {origin:normalized.kind==='zip'?'zip':'directory',origin_url:originUrl,origin_ref:''};
}
export function manifestTemplate(){
  // L1-safe template chain: generic template file > inline default (never a personal L2 skill).
  const tpl=path.join(PACKAGE_DIR,'scripts','templates','skill.yaml.template');
  const doc=readYamlSafe(tpl);
  if(doc&&typeof doc==='object')return doc;
  return {schema_version:1,version:'0.1.0',publication:'private',lifecycle:'inbox',repository:null,artifact_type:'skill',runtime_scope:'portable',customization:{supported:false},dependencies:[],module:null};
}
function mirrorFrontmatter(skillDir,manifest){
  const sf=path.join(skillDir,'SKILL.md');
  if(!fs.existsSync(sf))return;
  // Normalization (SOP): strip UTF-8 BOM before parsing and in the rewritten file.
  syncMirrors({skillPath:sf,skillText:readBoundedFile(sf,'utf8'),relDir:relPosix(skillDir),manifest});
}
export function buildManifest({name,fm,cat,prov,tpl}){
  const meta=fm.metadata||{};
  if(!tpl)fail('skill.yaml template not found (webos-handoff missing?)');
  return {
    schema_version:1,
    name,
    version:normalizeVersion(meta.skill_version||meta.version),
    author:(typeof meta.author==='string'&&meta.author.trim())?meta.author.trim().toLowerCase().replaceAll(/[^a-z0-9._-]+/g,'-'):'external',
    category:cat,
    // RT1-#8 + CONTEXT.md glossary: bundle references a real Bundle root or is null, never the category.
    bundle:null,
    lifecycle:'inbox',
    publication:'private',
    repository:null,
    artifact_type:'skill',
    runtime_scope:'portable',
    privacy:{personal_context:false,personal_workflow:false,personal_dependencies:false},
    customization:{supported:false},
    dependencies:[],
    targets:[...(tpl.targets||Object.keys(HARNESS_PATHS))],
    module:null,
    provenance_meta:prov
  };
}
export function withSafeOrigin(manifest){
  const prov=manifest.provenance_meta;
  if(!prov||!Object.hasOwn(prov,'origin_url'))return manifest;
  return {...manifest,provenance_meta:{...prov,origin_url:sanitizeOriginUrl(prov.origin_url)}};
}
export function writeManifest(skillDir,manifest){
  manifest=withSafeOrigin(manifest);
  manifest=stampManifest(manifest,manifest.provenance_meta?.updated_by,manifest.provenance_meta?.updated_at||manifest.provenance_meta?.ingested_at||nowIso());
  atomicWriteFile(path.join(skillDir,'skill.yaml'),YAML.stringify(manifest,{lineWidth:0}));
  mirrorFrontmatter(skillDir,manifest);
}
export function relPosix(location){
  return path.relative(root,location).replaceAll(path.sep,'/');
}
export function stagingDestination(name,category){
  const cat=CATEGORIES.includes(category)?category:guessCategory(name);
  return {cat,dest:path.join(root,'skills','inbox',cat,sanitizeFolder(name))};
}
// Write the governed form of a unit (BOM strip, normalized manifests and mirrored
// frontmatter) into dest. Both the real stage and the disposable preview candidate use it.
function stageUnitBytes(srcDir,dest,{name,category,prov,tpl,sources}){
  validateUnitFrontmatter(srcDir);
  copyTree(srcDir,dest);
  stripBomInPlace(dest);
  const rootFm=parseSkillLoose(readBoundedFile(path.join(dest,'SKILL.md'),'utf8').replace(/^\uFEFF/,''))?.frontmatter||{};
  const sourceFor=relative=>sources?.get(relative)||captureSource(path.resolve(srcDir,relative),{
    upstreamPath:prov.upstream_path===null?null:path.posix.join(prov.upstream_path||'.',relative),prefix:prov.prefix??null
  });
  const rootManifest=buildManifest({name,fm:rootFm,cat:category,prov:{...prov,...sourceFor('.')},tpl});
  writeManifest(dest,rootManifest);
  let members=0;
  for(const m of listMemberDirs(dest)){
    const mFm=parseSkillLoose(readBoundedFile(path.join(m,'SKILL.md'),'utf8'))?.frontmatter||{};
    const memberName=extractSkillName(m);
    const memberProv={...prov,...sourceFor(relativeSourcePath(dest,m))};
    writeManifest(m,buildManifest({name:memberName,fm:mFm,cat:category,prov:memberProv,tpl}));
    members++;
  }
  // The bytes taken from the source, in workspace form: a later update tells local changes from upstream ones (plan 0.1.1).
  // Only for a source with a recorded digest; an adoption without that evidence keeps an unknown direction.
  if(!rootManifest.provenance_meta?.source_digest)return {manifest:rootManifest,members};
  const taken={...rootManifest,provenance_meta:{...rootManifest.provenance_meta,
    taken_digest:{algorithm:'sha256-normalized',value:normalizedBundleHash(dest)}}};
  writeManifest(dest,taken);
  return {manifest:taken,members};
}
function stageUnit({rootDir,name,category,prov,tpl,sources}){
  const {cat,dest}=stagingDestination(name,category);
  if(fs.existsSync(dest))fail(`target dir already exists: ${path.relative(root,dest)}`);
  try{
    const {manifest,members}=stageUnitBytes(rootDir,dest,{name,category:cat,prov,tpl,sources});
    return {dest,manifest,members};
  }catch(error){removePath(dest,{recursive:true,force:true});throw error;}
}
// The exact bytes a stage would write, built in a disposable directory, so previews and
// prompts show the findings of the normalized Skill rather than of the raw source.
export function normalizedCandidate(unit,{category,prov,tpl,ingestedAt}){
  const {cat}=stagingDestination(unit.name,category);
  prov={...prov,...unit.provenance,...(ingestedAt?{ingested_at:ingestedAt}:{})};
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-scan-candidate-'));
  try{stageUnitBytes(unit.dir,path.join(temp,sanitizeFolder(unit.name)),{name:unit.name,category:cat,prov,tpl,sources:unit.sources});}
  catch(error){removePath(temp,{recursive:true,force:true});throw error;}
  return temp;
}
export function candidateUnit(unit,temp){
  return {dir:path.join(temp,sanitizeFolder(unit.name)),name:unit.name,sourceDir:unit.dir};
}
const intakeSource={source:'Intake source'};
function intakeIdentity(dir){
  try{
    const declared=parseSkillLoose(readBoundedFile(path.join(dir,'SKILL.md')))?.frontmatter.name;
    const name=typeof declared==='string'?declared.trim():null;
    if(isSkillName(name))return {skill:name};
  }catch{}
  return intakeSource;
}
function intakeLimitMessage({skill,source},error){
  return `${skill||source}: ${error.limitReason||'scan limit exceeded'}.`;
}
export function listMemberDirs(dest){
  try{walkFiles(dest,()=>{},{skip:entry=>['node_modules','.git'].includes(entry.name),maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});}
  catch(error){
    if(error.code==='scan-limit')error.message=intakeLimitMessage(intakeIdentity(dest),error);
    throw error;
  }
  const out=[];
  const walk=(dir)=>{
    let children=[];
    try{children=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()&&e.name!=='node_modules'&&e.name!=='.git');}catch{}
    for(const c of children){
      const p=path.join(dir,c.name);
      if(fs.existsSync(path.join(p,'SKILL.md')))out.push(p);
      walk(p);
    }
  };
  walk(dest);
  return out;
}
function intakePath(file){
  if(file==='.')return file;
  try{return redact(bundleRelativePath(file).replace(/[\x80-\x9f\u202a-\u202e\u2066-\u2069]/g,'?'),{hideUrls:true});}
  catch{return '[path redacted]';}
}
export function validateUnitFrontmatter(dir,{requireDescription=true,sourcePath}={}){
  for(const member of [dir,...listMemberDirs(dir)]){
    const file=path.join(member,'SKILL.md');
    const text=readBoundedFile(file,'utf8');
    let frontmatter;
    const workspacePath=relPosix(file);
    try{
      ({frontmatter}=parseSkill(text,{file:workspacePath}));
      if(requireDescription)validateSkillDescription(frontmatter,workspacePath);
    }catch(error){
      if(sourcePath){
        const reason=frontmatter?'description must be a non-empty string':'invalid SKILL.md frontmatter';
        error.message=`${sourcePath(file)}: ${reason}`;
      }
      throw error;
    }
  }
}
export function stripBomInPlace(dest){
  const tryStrip=(p)=>{
    if(!fs.existsSync(p))return;
    const t=readBoundedFile(p,'utf8');
    if(t.charCodeAt(0)===0xFEFF)fs.writeFileSync(p,t.slice(1),'utf8');
  };
  for(const m of listMemberDirs(dest))tryStrip(path.join(m,'SKILL.md'));
  tryStrip(path.join(dest,'SKILL.md'));
}
export function unitNames(rootDir){
  const names=[extractSkillName(rootDir)];
  for(const m of listMemberDirs(rootDir))names.push(extractSkillName(m));
  return names;
}
export function appendLedger(entry){
  const ledger=readIngestLedger(root);
  if(ledger.entries.some(e=>e.ingest_id===entry.ingest_id))return false;
  ledger.entries.push(entry);
  writeIngestLedger(root,ledger);
  return true;
}
function ledgerEntryFor({ingestId,name,version,prov,targetRel,origin}){
  return {
    ingest_id:ingestId,
    ...(prov.source_id?{source_id:prov.source_id}:{}),
    source_fingerprint:sha256(`${name}\0${version}\0${prov.origin_url}\0${origin}`),
    source_path:prov.origin_url,
    status:'staged',
    candidate_name:name,
    candidate_version:version,
    suggested_category:guessCategory(name),
    created_at:nowIso(),
    updated_at:nowIso(),
    promoted_to:targetRel,
    status_reason:`ingest-from (${origin})`,
    status_at:nowIso(),
    status_by:'pitbox ingest-from'
  };
}
export function registryNames(rs){
  return new Set(rs.map(r=>r.manifest?.name).filter(Boolean));
}
// Never echo arbitrary source names or paths into the generic error/preview contract.
// Keep complete canonical identifiers for links; omit oversized names rather than aliasing them.
function conflictName(name){
  return isSkillName(name)?name:null;
}
function ingestConflicts(collisions){
  const safe=collisions.filter(c=>conflictName(c.name));
  const items=safe.slice(0,20).map(c=>({unit_name:conflictName(c.unitName),name:c.name,role:c.role,existing_name:c.name}));
  const conflicts={unit_count:new Set(collisions.map(c=>c.dir)).size,name_count:collisions.length,items,omitted:collisions.length-items.length};
  const hint=collisions.some(c=>c.role==='member')
    ?'Open the existing workspace entries or choose another Skill. --rename changes only a single Skill or Bundle root, not its members.'
    :'Open the existing workspace entry or choose another Skill. For a single Skill, preview again with --rename <new-name>.';
  const names=[...new Set(safe.map(c=>c.name))].slice(0,3);
  const label=names.length?`: ${names.map(name=>`"${name}"`).join(', ')}${collisions.length>names.length?` (+${collisions.length-names.length} more)`:''}`:' (names omitted)';
  const warnings=items.map(item=>({type:'collision',message:`${item.name} already exists in the workspace; Skill skipped`,hint}));
  return {conflicts,hint,label,warnings};
}
function collideOther(name,dest,rs){
  const dup=rs.find(r=>r.manifest?.name===name&&path.resolve(r.dir)!==path.resolve(dest));
  if(dup)fail(`Collision after staging: "${name}" already exists at ${dup.relDir}. Remove the duplicate and retry.`);
}
function removeLedgerEntries(ingestIds){
  if(!ingestIds.length)return;
  const ledger=readIngestLedger(root);
  writeIngestLedger(root,{...ledger,entries:ledger.entries.filter(entry=>!ingestIds.includes(entry.ingest_id))});
}
function stagedNames(unit){
  const rootName=extractSkillName(unit.dir);
  return unitNames(unit.dir).map(name=>(name===rootName?unit.name:name));
}
export function inspectUnit(unit){
  return inspectSkill(unit.dir,unit.name,listMemberDirs(unit.dir).map(dir=>({dir,name:extractSkillName(dir)})),{sourceDir:unit.sourceDir});
}
export function stageUnits(units,{category,tpl,rs,provenance,ledgerOrigin,idPrefix,idSource,scanOptions={},ingestedAt=nowIso(),acceptance=null,onStage,activation,sourcePath}){
  const review=scanReview(units.map(unit=>inspectUnit(unit.reviewDir?{...unit,dir:unit.reviewDir}:unit)),scanOptions);
  if(review.errors.length)throw Object.assign(new Error(review.errors.map(error=>error.message).join('; ')),{code:'scan-high'});
  const taken=registryNames(rs);
  for(const unit of units){
    for(const name of stagedNames(unit)){
      if(taken.has(name)){
        const location=sourcePath?` (${sourcePath(path.join(unit.dir,'SKILL.md'))})`:'';
        throw Object.assign(new Error(`pre-stage check: "${name}" in "${unit.name}"${location} collides with the registry or another Skill; aborting before any copy`),{intakeCollision:true});
      }
      taken.add(name);
    }
    const {dest}=stagingDestination(unit.name,category);
    if(fs.existsSync(dest))fail(`target dir already exists: ${relPosix(dest)}`);
  }
  const stagedDirs=[];
  const ledgerIds=[];
  const results=[],approvals=[];
  try{
    for(const unit of units){
      if(onStage?.(unit.name,results.length)===false)break;
      const prov={...provenance,...unit.provenance,ingested_at:ingestedAt};
      const input={rootDir:unit.dir,name:unit.name,category,prov,tpl,sources:unit.sources};
      const result=acceptance?stageAcceptedUnit(input,acceptance,approvals):stageUnit(input);
      const {dest,manifest,members,activationDigest}=result;
      stagedDirs.push(dest);
      rs.push(loadRecord(dest));
      for(const member of loadMembers(dest))rs.push(member);
      collideOther(unit.name,dest,rs);
      const targetRel=relPosix(activation?activeDestination(dest):dest);
      const ingestId=`${idPrefix}-${sanitizeFolder(unit.name)}-${nowHash(`${unit.name}\0${manifest.version}\0${idSource}`)}`;
      const entry=ledgerEntryFor({name:unit.name,version:manifest.version,prov,origin:ledgerOrigin,targetRel,ingestId});
      if(appendLedger(entry))ledgerIds.push(ingestId);
      results.push({name:unit.name,dest,manifest,members,targetRel,activationDigest});
    }
    const scanned=results.map(result=>inspectUnit({dir:result.dest,name:result.name}));
    const finalReview=scanReview(scanned,scanOptions);
    if(finalReview.errors.length)throw Object.assign(new Error(finalReview.errors.map(error=>error.message).join('; ')),{code:'scan-high'});
    if(!acceptance)for(const unit of scanned)writeIntakeScanFingerprints(unit);
    if(activation){
      const stagedRecords=records();
      const validation=validateWorkspace(root,stagedRecords,{enforceBaseline:false});
      if(validation.errors.length)throw new Error(validation.errors.join('; '));
      for(const [index,result] of results.entries()){
        result.activation=activateStagedUnit(result.name,stagedRecords,activation.destinations.get(result.name),activation.warnings);
        result.dest=stagedDirs[index]=activeDestination(result.dest);
      }
    }
    recordScans(results.map(result=>inspectUnit({dir:result.dest,name:result.name})));
    for(const approval of approvals)opsAppend(approval);
  }catch(error){
    for(const dir of stagedDirs)removePath(dir,{recursive:true,force:true});
    removeLedgerEntries(ledgerIds);
    throw error;
  }
  return results;
}

function stageAcceptedUnit({rootDir,name,category,prov,tpl,sources},acceptance,approvals){
  const {cat,dest}=stagingDestination(name,category);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  const temp=fs.mkdtempSync(path.join(path.dirname(dest),'.pitbox-intake-'));
  const candidate=path.join(temp,name);
  try{
    const result=stageUnitBytes(rootDir,candidate,{name,category:cat,prov,tpl,sources});
    const unit=inspectUnit({dir:candidate,name});
    const reviewedHash=acceptance.hashes.get(name);
    assertReviewedBytes(candidate,name,reviewedHash);
    const approved_at=unit.scan.summary.high?acceptance.approved_at:undefined;
    const preparedHash=writeIntakeScanFingerprints(unit,approved_at,{reviewedHash});
    assertReviewedBytes(candidate,name,preparedHash);
    if(approved_at)approvals.push(...findingsApprovals(unit,{...acceptance,approved_at}));
    if(fs.lstatSync(dest,{throwIfNoEntry:false})){
      const error=batchError('plan-stale','The Inbox destination changed during intake.',
        'Check the Inbox and preview intake again.',{skill:name});
      throw Object.assign(new Error(error.message),error);
    }
    assertReviewedBytes(candidate,name,preparedHash);
    const activationDigest=activationSourceDigest(candidate);
    renameWithRetry(candidate,dest);
    return {dest,activationDigest,...result};
  }finally{removePath(temp,{recursive:true,force:true});}
}

export function intakeAcceptance(opts,command,plan_ref,units){
  if(!opts.acceptFindings)return null;
  return {command,plan_ref,approved_at:nowIso(),hashes:new Map(units.map(unit=>[unit.name,unit.exactHash??exactScanHash(unit.dir)]))};
}

function cloneGithub(url,branch,quiet=false,tempRoot=path.join(os.tmpdir(),'pitbox-ingest')){
  fs.mkdirSync(tempRoot,{recursive:true});
  const dest=fs.realpathSync(fs.mkdtempSync(path.join(tempRoot,'clone-')));
  if(!quiet)console.log(`Cloning ${url}${branch?` (branch ${branch})`:''} ...`);
  const branchArgs=branch?['--branch',branch]:[];
  const r=spawnSync(GIT_BIN,['clone','--filter=blob:none','--single-branch',...branchArgs,'--',url,'.'],{
    cwd:dest,
    encoding:'utf8',
    shell:false,
    timeout:GIT_CLONE_TIMEOUT_MS,
    env:{...process.env,GIT_TERMINAL_PROMPT:'0'}
  });
  if((r.status??1)!==0){
    cleanupTempDir(dest);
    fail(`git clone failed: ${(r.stderr||r.stdout||r.error?.message||'').trim()}`);
  }
  return {dir:dest,ref:gitHead(dest)};
}
function gitHead(dir){
  const sha=spawnSync(GIT_BIN,['-C',dir,'rev-parse','HEAD'],{encoding:'utf8',shell:false});
  return (sha.stdout||'').trim();
}
// Validate before Git, then copy only the selected, unlinked clone subtree into
// our own disposable preparation directory. Bundle generation never edits the clone.
export function cloneGithubSource(normalized,quiet,{cache,expect}={}){
  let relative='';
  try{if(normalized.subPath!=null)relative=bundleRelativePath(normalized.subPath);}
  catch{throw Object.assign(new Error('Invalid GitHub subPath: expected a safe bundle-relative path'),{code:'invalid-subpath'});}
  const url=normalized.branch?`${normalized.url}.git`:normalized.url;
  const hit=cache?.take(expect);
  const clone=hit?{dir:hit.clone,ref:gitHead(hit.clone)}:cloneGithub(url,normalized.branch||undefined,quiet,cache?.tempRoot);
  const gitCleanup=hit?.claimed??clone.dir;
  let snapshot;
  try{
    const workDir=relative?path.join(clone.dir,...relative.split('/')):clone.dir;
    assertUnlinkedPath(workDir);
    if(!fs.existsSync(workDir))fail(`GitHub sub-path not found in ${normalized.url}: ${normalized.subPath}`);
    const real=fs.realpathSync(workDir),inside=path.relative(clone.dir,real);
    if(path.isAbsolute(inside)||inside==='..'||inside.startsWith('..'+path.sep))fail('GitHub sub-path is outside the clone');
    if(!fs.statSync(real).isDirectory())fail('GitHub sub-path must be a directory');
    snapshot=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-github-plan-')));
    // Preserve the clone-relative layout for provenance and later upstream updates.
    const prepared=relative?path.join(snapshot,...relative.split('/')):snapshot;
    copyTree(real,prepared,{rejectSymlinks:true,skillLimits:false});
    return {dir:snapshot,workDir:prepared,ref:clone.ref,gitDir:clone.dir,gitCleanup};
  }catch(error){
    if(snapshot)cleanupTempDir(snapshot);
    cleanupTempDir(gitCleanup);
    throw error;
  }
}
export function cleanupTempDir(dir){
  try{removePath(dir,{recursive:true,force:true});}catch{}
}
export function sourceTree(dir,options){
  return new Map([dir,...listMemberDirs(dir)].map(member=>{
    const relative=relativeSourcePath(dir,member);
    return [relative,captureSource(member,{...options,upstreamPath:path.posix.join(options.upstreamPath,relative)})];
  }));
}
function resolvePackSources(directory,pack,temp,provenance,githubSource,rejectLimit){
  const originals=listSkillDirs(directory),units=[],clones=[];
  try{
    for(const member of pack.members){
      let selected,prov,gitDir;
      if(member.copied){
        selected=originals.find(dir=>extractSkillName(dir)===member.name);
        if(!selected)fail(`${member.name}: copied Pack member is missing`);
        if(githubSource){gitDir=githubSource.gitDir;prov={...githubSource.provenance,upstream_name:member.name,upstream_path:path.relative(githubSource.dir,selected).replaceAll(path.sep,'/')||'.'};}
      }else{
        const originUrl=sanitizeOriginUrl(member.origin_url);
        const clone=cloneGithub(originUrl,undefined,true);clones.push(clone.dir);gitDir=clone.dir;
        for(const args of [['fetch','origin',member.origin_ref],['checkout','--detach','--force',member.origin_ref]]){
          const run=spawnSync(GIT_BIN,args,{cwd:clone.dir,encoding:'utf8',shell:false,timeout:GIT_CLONE_TIMEOUT_MS,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});
          if(run.status!==0)fail(`${member.name}: cannot fetch the pinned Pack reference`);
        }
        selected=listSkillDirs(clone.dir).flatMap(dir=>[dir,...listMemberDirs(dir)]).find(dir=>extractSkillName(dir)===member.name);
        if(!selected)fail(`${member.name}: Skill is missing at pinned Pack reference`);
        prov={layer:'external',origin:'github',origin_url:originUrl,origin_ref:member.origin_ref,upstream_name:member.name,upstream_path:path.relative(clone.dir,selected).replaceAll(path.sep,'/')||'.'};
      }
      // Canonical hashes include normalized workspace frontmatter. References use the immutable Git commit.
      const expected=member.bytes_sha256??member.sha256;
      if(member.copied&&expected&&expected!==(member.bytes_sha256===undefined?bundleHash(selected):hashTree(selected)))
        fail(`${member.name}: Pack member hash differs from the recorded source`);
      const dest=path.join(temp,'skills',member.name);
      try{
        const upstreamPath=prov?.upstream_path||relativeSourcePath(directory,selected);
        const sources=sourceTree(selected,{upstreamPath,gitDir,ref:prov?.origin_ref,url:prov?.origin_url});
        copyTree(selected,dest,{rejectSymlinks:true});
        provenance.set(dest,{provenance:prov,sources});
      }catch(error){rejectLimit(selected,error);continue;}
      units.push(dest);
    }
    return units;
  }finally{for(const clone of clones)cleanupTempDir(clone);}
}
const hasHigh=unit=>unit.scan.summary.high>0||(unit.members||[]).some(hasHigh);
function addInstallPlan(units,tpl,opts){
  const requested=opts.install==='default'?[]:String(opts.install).split(',').map(id=>id.trim());
  const unknown=unknownInstallTargetIds(requested);
  if(unknown.length)throw unsupportedTarget(unknown);
  const installed=scanTargetInstallations();
  const destinations=new Map(),activationDestinations=new Map();
  const steps=units.flatMap(unit=>{
    const manifest={targets:tpl.targets||Object.keys(HARNESS_PATHS)};
    const targets=resolveFolderTargets({manifest},{},requested);
    if(!targets.length||requested.some(id=>!resolveFolderTargets({manifest},{},[id]).length))fail('No compatible install targets. Review the workspace defaults and Skill targets.');
    const destination=activeDestination(stagingDestination(unit.name,opts.category).dest);
    if(fs.lstatSync(destination,{throwIfNoEntry:false}))fail('Active destination already exists: '+destination);
    activationDestinations.set(unit.name,directoryIdentity(destination));
    const scopes=targetScopes(targets);
    destinations.set(unit.name,syncDestinationIdentities(unit.name,scopes.map(scope=>scope.target)));
    return [{type:'activate',target:unit.name,destination},...scopes.map(scope=>{
      const existing=installed.get(unit.name)?.perHarness?.[scope.target];
      return {...scope,type:'install',target:unit.name+' -> '+scope.target,harness:scope.target,folder:path.join(scope.destination,unit.name),
        existing:existing?{kind:existing.kind,realpath:existing.realpath,hash:existing.realpath?bundleHash(existing.realpath,{raw:true}):null}:null};
    })];
  });
  return {steps,destinations,activationDestinations};
}
function reviewedActivation(unit,category,digest,reviewDigest){
  const {dest:source}=stagingDestination(unit.name,category);
  const destination=activeDestination(source);
  return {source,destination,destinationIdentity:directoryIdentity(destination),digest,reviewDigest};
}
async function finishAddJourney(stagedUnits,opts,installPlan=null,activations=new Map(),willSkip=new Set()){
  const interactive=!!(process.stdin.isTTY&&process.stdout.isTTY&&!opts.json&&!opts.yes);
  if(!installPlan){
    if(opts.acceptFindings||!interactive)return;
    const {createInterface}=await import('node:readline/promises');
    const rl=createInterface({input:process.stdin,output:process.stdout});
    let answer;
    try{answer=(await rl.question('Activate and install now? [Y/n] ')).trim().toLowerCase();}
    finally{rl.close();}
    if(!['','y','yes'].includes(answer)){
      for(const unit of stagedUnits){console.log('pitbox activate '+unit.name);console.log('pitbox sync '+unit.name);}
      return;
    }
  }
  const actions=[],folders=[],items=[],errors=[];
  const partial=installPlan&&stagedUnits.length>1;
  for(const unit of stagedUnits){
    const identity={skill:unit.name};
    if(willSkip.has(unit.name)){
      const diagnostic=batchError('scan-high','High findings lack approval; the Skill stays in the Inbox.',
        `Ask the owner. On yes, run pitbox activate ${unit.name} --accept-findings, then pitbox sync ${unit.name}${installPlan&&opts.install!=='default'?' --target '+opts.install:''}.`,identity);
      errors.push(diagnostic);
      items.push(batchItem(identity,'skipped',diagnostic));
      if(!opts.json)console.error(`${diagnostic.code} ${unit.name}: ${diagnostic.message}\nTIP: ${diagnostic.hint}`);
      continue;
    }
    let activated=false;
    try{
      const review=scanReview([inspectUnit({dir:unit.dest,name:unit.name})],opts);
      if(review.errors.length){
        const error=batchError('scan-high',review.errors.map(error=>error.message).join('; '),
          'Review the scan findings for the Inbox Skill before retrying activation.',identity);
        throw Object.assign(new Error(error.message),error);
      }
      const reviewed=activations.get(unit.name);
      const activation=await activateCommand(unit.name,{yes:true,json:true},reviewed);
      if(!opts.json)console.log('PLAN activate: '+unit.name);
      actions.push(...activation.actions);
      activated=true;
      if(!installPlan){
        await syncCommand(unit.name,{strict:opts.strict,noStrict:opts.noStrict});
        if(process.exitCode)return;
        const rec=records().find(record=>record.manifest?.name===unit.name),installed=scanTargetInstallations();
        const matched=installTargets().filter(target=>assessFolderTarget(rec,target.id,installed).action==='already-installed');
        if(!matched.length)return;
        folders.push(...matched.map(target=>path.join(target.destination,unit.name)));
        continue;
      }
      const expectedDestinations=installPlan.destinations.get(unit.name);
      const targets=expectedDestinations.map(entry=>entry.target);
      let workspaceLock;
      try{
        workspaceLock=actionLock();
        const fresh=records(),validation=validateWorkspace(root,fresh);
        requireValidWorkspace(validation,!!opts.json);
        const rec=fresh.find(record=>record.manifest?.name===unit.name);
        if(!opts.json)for(const target of targets)console.log('PLAN sync: '+unit.name+' -> '+target);
        const result=await syncSkillToHarnesses(rec,validation,targets,{confirmed:true,jsonMode:!!opts.json,scanOptions:opts,expectedDestinations});
        actions.push({type:'sync',target:unit.name,result:'completed',...result});
        folders.push(...targets.map(target=>path.join(installTargets().find(entry=>entry.id===target).destination,unit.name)));
      }catch(error){
        error.message=`${error.message}\n${unit.name} is staged and active; only the installation failed, so do not repeat pitbox add.`
          +`\nTIP: Resolve the cause above, then run pitbox sync ${unit.name} --target ${targets.join(',')}`;
        throw error;
      }finally{workspaceLock?.release();}
      items.push(batchItem(identity,'succeeded'));
    }catch(error){
      if((!partial&&!(installPlan&&['scan-high','plan-stale'].includes(error.code)))||error.code==='ENOSPC')throw error;
      const diagnostic=['scan-high','plan-stale'].includes(error.code)&&error.hint
        ?batchError(error.code,error.message,error.hint,identity)
        :batchError(activated?'sync-failed':error.code==='scan-high'?'scan-high':'failed',
          activated?'The Skill is active, but installation could not be verified.':'The staged Skill could not be activated.',
          activated?'Review the installed copy and preview sync again.':'Review the Skill in the Inbox and preview activation again.',identity);
      errors.push(diagnostic);
      items.push(batchItem(identity,'failed',diagnostic));
      if(!opts.json)console.error(`${diagnostic.code} ${unit.name}: ${diagnostic.message}\nTIP: ${diagnostic.hint}`);
    }
  }
  if(errors.length)process.exitCode=1;
  if(!opts.json)console.log(errors.length?`Installed ${items.length-errors.length} of ${items.length} Skills.`:'PASS installed in workspace '+root+'; agent folders: '+folders.join(', '));
  return {actions,folders,items,errors};
}

export async function ingestFromCommand(source,opts,{command='ingest-from'}={}){
  const strict=scanStrict(opts);
  const installing=command==='add'&&opts.install!==undefined;
  // add --yes without --expect: one command when the plan qualifies (oneStepRefusal), otherwise the preview and its reason.
  const oneStep=command==='add'&&opts.yes&&opts.expect===undefined;
  const src=String(source||'').trim();
  if(!src)fail(`Usage: pitbox ${command} <source> [--skill <name>] [--category X] [--rename newname] [--json]`);
  if(!oneStep&&opts.yes&&opts.requirePlan&&!opts.expect)fail('--expect missing; request a fresh JSON preview');
  if(opts.expect&&!/^[0-9a-f]{64}$/.test(String(opts.expect)))fail('--expect requires a 64-character plan_ref');
  let normalized;
  try{normalized=normalizeInput(src);}
  catch(error){
    if(opts.json&&error.hint)return emitFailure(command,[{code:error.code,message:error.message,hint:error.hint}]);
    throw error;
  }
  const sourceLabel=normalized.original||src;
  if(opts.skill!==undefined){
    if(!isSkillName(opts.skill))fail('--skill requires a valid Skill name');
    if(normalized.selectedSkill&&normalized.selectedSkill!==opts.skill)fail(`Source Skill "${normalized.selectedSkill}" conflicts with --skill "${opts.skill}"; choose the same Skill in both places`);
    normalized.selectedSkill=opts.skill;
  }
  if(['empty','invalid','url-other','not-found','unsupported-file'].includes(normalized.kind)){
    const error=batchError(normalized.kind,'Pitbox could not open the intake source.',
      'Check that the source exists and is a supported directory, archive or GitHub URL.',{source:'Intake source'});
    if(opts.json)return emitFailure(command,[error]);
    throw Object.assign(new Error(error.message),error);
  }
  let origin,sourceRef='',workDir,cleanupDir=null,gitDir,gitCleanup,cache,localSourceHash=null;
  if(normalized.kind==='github'){
    origin='github';
    let clone;
    try{
      if(command==='add'&&(!opts.yes||opts.expect))cache=addCache(root,normalized);
      clone=cloneGithubSource(normalized,Boolean(opts.json),{cache,expect:opts.yes?opts.expect:undefined});
    }
    catch(error){
      if(opts.json&&error.code==='invalid-subpath')return emitFailure(command,[{code:error.code,message:error.message}]);
      throw error;
    }
    workDir=clone.workDir;
    sourceRef=clone.ref;
    cleanupDir=clone.dir;
    gitDir=clone.gitDir;
    gitCleanup=clone.gitCleanup;
  }else if(normalized.kind==='npx-ref'){
    const message=`npx reference "${normalized.ref}" is not a GitHub repo; registry refs are planned (skills.sh slice).`;
    if(opts.json)return emitFailure(command,[{code:'npx-ref-unsupported',message}]);
    fail(message);
  }else if(normalized.kind==='zip'){
    origin='zip';
    if(!isZipMagic(normalized.path))fail(`${normalized.path} is not a ZIP archive (zip/.skill must be zip format)`);
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-plan-'));
    try{
      localSourceHash=hashFile(normalized.path);
      extractZipFileSafe(normalized.path,tmp);
    }catch(error){cleanupTempDir(tmp);throw error;}
    workDir=tmp;cleanupDir=tmp;
  }else if(normalized.kind==='path'){
    origin='directory';
    // Snapshot local input before review; zero writes to ingest/raw or the source.
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-ingest-plan-'));
    const snapshot=path.join(tmp,path.basename(path.resolve(normalized.path))||'unnamed-skill');
    try{
      const sourceDir=fs.realpathSync(normalized.path),destination=fs.realpathSync(tmp);
      if(destination.toLowerCase().startsWith(sourceDir.toLowerCase()+path.sep))fail('Refusing to ingest a source that contains the temporary staging directory.');
      copyTree(normalized.path,snapshot,{skillLimits:false});
      localSourceHash=copiedSourceHash(snapshot);
    }catch(error){cleanupTempDir(tmp);throw error;}
    workDir=snapshot;cleanupDir=tmp;
  }else{
    if(opts.json)return emitFailure(command,[{code:'unrecognized',message:'unrecognized input'}]);
    fail('unrecognized input');
  }
  let sourceRoot=gitDir?cleanupDir:workDir;
  let packTemp=null,packDigest=null;
  let refusedItems=[];
  const refuse=(identity,code,message,hint)=>{
    refusedItems.push(batchItem(identity,'failed',batchError(code,message,hint,identity)));
  };
  const rejectLimit=(dir,error)=>{
    if(error.code!=='scan-limit')throw error;
    const identity=intakeIdentity(dir);
    refuse(identity,'scan-limit',intakeLimitMessage(identity,error),
      'Reduce the file count, size or depth. To preview one Skill, use --skill <name> or a GitHub folder URL.');
  };
  let candidateTemps=null;
  const packProvenance=new Map();
  try{
    const pack=readPackReferences(workDir);
    if(pack){
      packDigest=pack.sha256;
      packTemp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-pack-ingest-'));
      const githubSource=normalized.kind==='github'?{dir:cleanupDir,gitDir,provenance:{layer:'external',origin,origin_url:normalized.url,origin_ref:sourceRef,...(normalized.branch?{origin_branch:normalized.branch}:{})}}:null;
      resolvePackSources(workDir,pack,packTemp,packProvenance,githubSource,rejectLimit);
      workDir=packTemp;sourceRoot=packTemp;
    }
    const intakeRoot=workDir;
    const sourcePath=file=>intakePath(relativeSourcePath(intakeRoot,file));
    const sourceOptions=dir=>({upstreamPath:relativeSourcePath(sourceRoot,dir),gitDir,ref:sourceRef,url:normalized.url});
    let units=listSkillDirs(workDir);
    const rootHasSkillMd=fs.existsSync(path.join(workDir,'SKILL.md'));
    if(!rootHasSkillMd){
      const subDirs=['skills','src/skills','packages/skills'];
      for(const sd of subDirs){
        const candidate=path.join(workDir,...sd.split('/'));
        if(fs.existsSync(candidate)){
          const subUnits=listSkillDirs(candidate);
          if(subUnits.length>=2){workDir=candidate;units=subUnits;if(!opts.json)console.log(`Found ${subUnits.length} Skills in ${sd}/.`);break;}
        }
      }
    }
    units=units.filter(dir=>{
      try{listMemberDirs(dir);return true;}
      catch(error){rejectLimit(dir,error);return false;}
    });
    if(!normalized.selectedSkill&&refusedItems.length&&!units.length){
      const errors=refusedItems.map(item=>item.error);
      if(opts.json)return emitFailure(command,errors,{data:{items:refusedItems}});
      fail(errors.map(error=>error.message+'\nTIP: '+error.hint).join('\n'));
    }
    if(!units.length&&!refusedItems.length){
      const error=batchError('failed','The source contains no Agent Skill (no SKILL.md found).',
        'If the Skills are in a subfolder, pass that folder path or GitHub folder URL. A GitHub Action or plugin repo without SKILL.md cannot be installed as a Skill.',intakeSource);
      if(opts.json)return emitFailure(command,[error]);
      fail(error.message+'\nTIP: '+error.hint);
    }
    if(normalized.selectedSkill){
      units=units.flatMap(u=>{
        if(extractSkillName(u)===normalized.selectedSkill)return [u];
        return listMemberDirs(u).filter(m=>extractSkillName(m)===normalized.selectedSkill);
      });
      refusedItems=refusedItems.filter(item=>item.skill===normalized.selectedSkill);
      if(refusedItems.length){
        const errors=refusedItems.map(item=>item.error);
        if(opts.json)return emitFailure(command,errors,{data:{items:refusedItems}});
        fail(errors.map(error=>error.message+'\nTIP: '+error.hint).join('\n'));
      }
      if(!units.length)fail(`Skill "${normalized.selectedSkill}" not found in source. Check the --skill name or run without --skill to see available skills.`);
      if(units.length>1){
        // Compare every copied file, not just SKILL.md or normalized frontmatter.
        // Enforce each candidate's limits before hashing duplicate source trees.
        const hashes=units.map(dir=>{listMemberDirs(dir);return copiedSourceHash(dir);});
        if(new Set(hashes).size>1){
          const folders=units.map(dir=>intakePath(relativeSourcePath(workDir,dir)));
          fail(`Skill "${normalized.selectedSkill}" has different copies in source folders: ${folders.join(', ')}. Choose one folder path or GitHub folder URL as the source, then retry with the same --skill and --rename options.`);
        }
        units=[units[0]];
      }
    }
    // A rootless multi-Skill Source always stages flat; a real root SKILL.md stays one Bundle.
    const prefs=loadSettings().preferences||{};
    let rs=records();
    let tpl=manifestTemplate();
    const prov0=sourceProvenance(normalized,sourceRef);
    const plan=[];
    const inputErrors=[];
    const collisions=[];
    const taken=registryNames(rs);
    for(const dir of units){
      try{validateUnitFrontmatter(dir,{sourcePath});}
      catch(error){
        if(error.code==='scan-limit'){rejectLimit(dir,error);continue;}
        if(error.code!=='invalid-frontmatter')throw error;
        inputErrors.push(batchError(error.code,error.message,
          'Open its SKILL.md and fix the YAML header and description, then preview intake again.',intakeSource));
        continue;
      }
      const rootName=extractSkillName(dir);
      const names=unitNames(dir).map(rawName=>(opts.rename&&units.length===1&&rawName===rootName)?sanitizeFolder(String(opts.rename)):rawName);
      if(names.some(name=>!isSkillName(name))){
        refuse(intakeSource,'invalid-name','A Skill name in this Source has an invalid format.',
          `Use at most ${MAX_SKILL_NAME_LENGTH} lowercase letters and digits separated by single hyphens. Fix source names, or use --rename <new-name> for a single root.`);
        continue;
      }
      // RT1-#2: if any name inside the unit collides, the whole unit is skipped.
      // staging it would copy the colliding member into the tree and break validate (duplicate).
      const unitCollides=names.some(name=>taken.has(name));
      if(unitCollides){
        for(const [index,name] of names.entries()){
          if(taken.has(name))collisions.push({type:'collision',name,dir,unitName:names[0],role:index===0?'root':'member'});
        }
      }
      if(unitCollides||planHas(plan,names[0]))continue;
      // Only the unit root gets a plan entry; members are governed inside the tree.
      const packEntry=packProvenance.get(dir);
      const provenance=packEntry?.provenance||{
        layer:'external',origin,origin_url:prov0.origin_url,origin_ref:prov0.origin_ref,
        ...(normalized.branch?{origin_branch:normalized.branch}:{})
      };
      let sources=packEntry?.sources;
      try{sources??=sourceTree(dir,sourceOptions(dir));}
      catch(error){rejectLimit(dir,error);continue;}
      plan.push({dir,name:names[0],provenance,sources});
    }
    const {conflicts,hint:conflictHint,label:conflictLabel,warnings:collisionWarnings}=ingestConflicts(collisions);
    if(inputErrors.length){
      if(opts.json)return emitFailure(command,inputErrors,{plan:plan.map(p=>({type:'stage',target:p.name})),warnings:collisionWarnings,data:{conflicts}});
      fail(inputErrors.map(error=>error.message+(error.hint?`\nTIP: ${error.hint}`:'')).join('\n'));
    }
    if(collisions.length&&!plan.length&&!refusedItems.length){
      const error={code:'all-collided',message:`Cannot stage ${countOf(conflicts.unit_count,'Skill')}: workspace name conflicts${conflictLabel}. ${conflictHint}`,hint:conflictHint};
      if(opts.json){
        return emitFailure(command,[error],{warnings:collisionWarnings,data:{conflicts}});
      }
      fail(error.message);
    }
    if(collisions.length&&plan.length){
      if(strict){
        const error={code:'strict-collision',message:`Cannot stage in --strict mode: ${countOf(conflicts.unit_count,'Skill')} ${conflicts.unit_count===1?'has':'have'} workspace name conflicts${conflictLabel}. ${conflictHint}`,hint:conflictHint};
        if(opts.json){
          return emitFailure(command,[error,...refusedItems.map(item=>item.error)],{warnings:collisionWarnings,
            plan:plan.map(p=>({type:'stage',target:p.name})),data:{conflicts,...(refusedItems.length?{items:refusedItems}:{})}});
        }
        fail(error.message);
      }
      if(!opts.json)console.log(`WARN ${countOf(conflicts.unit_count,'Skill')} skipped (partial staging): workspace name conflicts${conflictLabel}. ${conflictHint}`);
    }
    const collisionItems=[...new Set(collisions.map(collision=>collision.unitName))].map(skill=>
      batchItem({skill},'skipped',batchError('candidate-collision','A Skill name already exists in the workspace.',conflictHint,{skill})));
    const provenance={layer:'external',origin,origin_url:prov0.origin_url,origin_ref:prov0.origin_ref,source_id:intakeSourceId(normalized,localSourceHash)};
    const ingestedAt=nowIso();
    const activations=new Map();
    candidateTemps=[];
    const scanned=[];
    for(let index=0;index<plan.length;){
      const unit=plan[index];
      try{
        const temp=normalizedCandidate(unit,{category:opts.category,prov:provenance,tpl,ingestedAt});
        candidateTemps.push(temp);
        const candidate=candidateUnit(unit,temp);
        const scan=inspectUnit(candidate);
        if(opts.acceptFindings)scan.exactHash=exactScanHash(candidate.dir);
        if(command==='add'){
          const reviewDigest=activationSourceDigest(candidate.dir,{ingestedAt});
          writeIntakeScanFingerprints(scan);
          activations.set(unit.name,reviewedActivation(unit,opts.category,activationSourceDigest(candidate.dir),reviewDigest));
        }
        scanned.push(scan);
        index++;
      }catch(error){
        rejectLimit(unit.dir,error);
        plan.splice(index,1);
      }
    }
    const refusalErrors=refusedItems.map(item=>item.error);
    if(!plan.length&&refusalErrors.length){
      if(opts.json)return emitFailure(command,refusalErrors,{warnings:collisionWarnings,data:{conflicts,items:[...collisionItems,...refusedItems]}});
      fail(refusalErrors.map(error=>error.message+'\nTIP: '+error.hint).join('\n'));
    }
    const sourceHash=copiedSourceHash(workDir);
    const archiveHash=normalized.kind==='zip'?localSourceHash:null;
    const stagingRef=(workspaceRecords,sourceDigest,template)=>planReference('ingest-from',{
      source:normalized.url||normalized.path||src,selected_skill:normalized.selectedSkill||null,kind:normalized.kind,source_ref:sourceRef,source_sha256:sourceDigest,archive_sha256:archiveHash,local_source_sha256:localSourceHash,
      ...(packDigest?{pack_sha256:packDigest}:{}),
      category:opts.category||null,rename:opts.rename||null,strict,...(opts.acceptFindings?{accept_findings:true}:{}),
      plan:plan.map(p=>[p.name,[...p.sources]]),collisions:collisions.map(c=>[c.type,c.name]),
      ...(refusedItems.length?{refused:refusedItems.map(({skill,source,error})=>[error.code,skill||source])}:{}),
      template,ingest_preferences:loadSettings().preferences?.ingest||{},
      registry:workspaceRecords.map(r=>[r.manifest?.name,r.manifestSha256]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
    });
    const ingestRef=(workspaceRecords,sourceDigest,template,install)=>install?planReference('add install',{
      stage_ref:stagingRef(workspaceRecords,sourceDigest,template),workspace_root:root,plan:install.steps,destinations:[...install.destinations],
      activation_destinations:[...install.activationDestinations],
      activation_sources:[...activations].map(([name,reviewed])=>[name,reviewed.reviewDigest])
    }):stagingRef(workspaceRecords,sourceDigest,template);
    // Install previews name findings by rule, file and line only; excerpts stay in text mode (S6).
    const review=scanReview(scanned,installing&&opts.json?{...opts,locationsOnly:true}:opts);
    const blocked=installing?new Map(review.errors.map(error=>[error.skill,error])):new Map();
    const eligible=plan.filter(unit=>!blocked.has(unit.name));
    const blockedItems=[...blocked].map(([skill,error])=>batchItem({skill},'failed',error));
    // Without accepted findings a High Skill stages to the Inbox but is never planned for activation or install.
    const willSkip=new Set(installing&&!opts.acceptFindings?plan.filter((unit,i)=>!blocked.has(unit.name)&&hasHigh(scanned[i])).map(unit=>unit.name):[]);
    const installPlan=installing?addInstallPlan(eligible.filter(unit=>!willSkip.has(unit.name)),tpl,opts):null;
    const planRef=ingestRef(rs,sourceHash,tpl,installPlan);
    const oneStepReason=oneStep?oneStepRefusal({opts,installing,plan,scanned,collisions,refusedItems,blocked,installPlan}):null;
    if(oneStep&&!oneStepReason)opts={...opts,expect:planRef};
    if(oneStepReason)opts={...opts,yes:false};
    checkPlanReference(opts,planRef);
    const stageWarnings=[...review.warnings,...collisionWarnings];
    const preview={
      command,
      plan:[...plan.map((p,i)=>({type:blocked.has(p.name)?'skip':'stage',target:p.name,detail:blocked.get(p.name)?.message??'skills/inbox, lifecycle: inbox, publication: private',
        ...(willSkip.has(p.name)?{will_skip:'scan-high'}:{}),...scanFields(scanned[i],{acceptFindings:opts.acceptFindings,locations:installing&&opts.json||opts.acceptFindings})})),...projectionPlan,...(installPlan?.steps||[])],
      errors:refusalErrors,
      warnings:opts.json?stageWarnings:stageWarnings.filter(warning=>warning.type!=='scan-finding'),
      data:{...(refusedItems.length||blockedItems.length?{items:[...refusedItems,...blockedItems]}:{}),plan_ref:planRef,
        source_ref:sourceRef||null,conflicts,...(installing?{workspace_root:root}: {}),
        ...(oneStepReason?{reason:oneStepReason,applied:false}:{})}
    };
    const lines=[
      `Will stage ${skillCount(plan.length)} in the Inbox (skills/inbox/, private). ${installing?'Activation and the install in agents follow in this plan.':'Nothing is activated or installed in agents.'}`,
      plan.map(r=>`  - ${r.name}`).join('\n'),...review.lines,
      ...[...willSkip].map(name=>`SKIP ${name}: High findings; it stays in the Inbox and is not activated or installed. `
        +'The owner decides on High findings in a terminal.'),
      ...refusalErrors.map(error=>`${error.code}: ${error.message}\nTIP: ${error.hint}`)
    ];
    if((!installing||!eligible.length)&&scanBlocked(command,opts,{...review,errors:review.errors.length?[...review.errors,...refusalErrors]:[]},preview.plan,preview.data))return;
    if(oneStepReason){
      // --yes was given and nothing applied: an error, so scripts do not count the run as success.
      preview.errors=[...preview.errors,{code:'one-step-refused',message:`Nothing applied: ${oneStepReason}`,
        hint:'Review this plan, then apply it with --yes --expect and its plan_ref.'}];
      report(opts,preview,[...textPlanLines(preview,lines),`Nothing applied in one step: ${oneStepReason}`]);
      process.exitCode=1;
      return;
    }
    const decision=await previewOrConfirm(opts,preview,`Stage ${skillCount(plan.length)} from ${opts.acceptFindings?'the selected source':sourceLabel}?${review.question}`,lines);
    if(decision!=='apply'){
      if(decision==='preview'&&!opts.yes&&!refusalErrors.length&&eligible.length&&cache?.save(planRef,gitDir))gitCleanup=undefined;
      if(refusalErrors.length)process.exitCode=1;
      return;
    }
    const installLock=installing?actionLock('sync-runs/install.lock'):null;
    let lock,stagedUnits,stagingResult;
    try{
      lock=actionLock();
      if(lock){
        if(localSourceHash!==null){
          let currentHash;
          try{currentHash=normalized.kind==='zip'?hashFile(normalized.path):copiedSourceHash(normalized.path);}
          catch(error){if(error.code!=='ENOENT')throw error;}
          if(currentHash!==localSourceHash){
            const error=batchError('plan-stale','The reviewed intake source changed before staging.',
              'Check the source and preview intake again.',{source:'Intake source'});
            throw Object.assign(new Error(error.message),error);
          }
        }
        rs=records();tpl=manifestTemplate();
        const currentRef=ingestRef(rs,copiedSourceHash(workDir),tpl,installing?addInstallPlan(eligible.filter(unit=>!willSkip.has(unit.name)),tpl,opts):null);
        if(currentRef!==planRef)throw Object.assign(new Error('Plan changed before staging.'),{
          code:'plan-stale',hint:'Preview the add command again and review the current plan.'
        });
        checkPlanReference(opts,currentRef);
      }
    stagedUnits=stageUnits(eligible,{
      category:opts.category,
      tpl,
      rs,
      provenance,
      ingestedAt,
      ledgerOrigin:origin,
      idPrefix:'ingestfrom',
      idSource:`${prov0.origin_url}\0${origin}`,
      scanOptions:opts,
      sourcePath,
      acceptance:intakeAcceptance(opts,command,planRef,scanned)
    });
    refreshProjections(stageWarnings);
    const staged=stagedUnits.length;
    // The approval write changes skill.yaml after the preview; expect the digest of those verified bytes.
    for(const unit of stagedUnits)if(unit.activationDigest&&activations.has(unit.name))activations.set(unit.name,{...activations.get(unit.name),digest:unit.activationDigest});
    if(installing){
      lock?.release();
      const result=await finishAddJourney(stagedUnits,opts,installPlan,activations,willSkip);
      report(opts,{command,actions:[...stagedUnits.map(unit=>({type:'stage',target:unit.name,result:unit.targetRel})),...result.actions],errors:[...result.errors,...blocked.values(),...refusalErrors],warnings:stageWarnings,data:{staged,collisions:collisions.length,conflicts,workspace_root:root,harness_folders:result.folders,items:[...result.items,...blockedItems,...collisionItems,...refusedItems]}},[]);
      if(blocked.size||refusalErrors.length)process.exitCode=1;
      if(!opts.json)for(const error of blocked.values())console.error(`${error.skill}: ${error.message}\nTIP: ${error.hint} (${error.code})`);
      return;
    }
    const actions=stagedUnits.map(unit=>({type:'stage',target:unit.name,result:`${unit.targetRel}${unit.members?` (${unit.members} members)`:''}`}));
    stagingResult={command,actions,errors:refusalErrors,warnings:stageWarnings,data:{staged,collisions:collisions.length,conflicts,items:[...stagedUnits.map(unit=>batchItem({skill:unit.name},'succeeded')),...collisionItems,...refusedItems]}};
    if(opts.json){
      report(opts,stagingResult,[]);
      if(refusalErrors.length)process.exitCode=1;
      return;
    }
    for(const unit of stagedUnits){
      console.log(`PASS staged ${unit.name} -> ${unit.targetRel}${unit.members?` (${unit.members} member(s) governed)`:''}`);
      if(unit.members>0&&prefs.ingest?.prefix_with_bundle_name&&!unit.name.endsWith('-library')){
        console.log(`NOTE Bundle ${unit.name} has ${unit.members} members. Preference 'prefix_with_bundle_name' is on: consider a prefix on member names (e.g. '${(unit.name.split('-')[0]||unit.name)}-<member>') so agents can tell them apart. Registry names stay unchanged.`);
      }
    }
    console.log(`PASS staged ${skillCount(staged)} in the Inbox (skills/inbox/). Run 'pitbox inbox' to review staged Skills.`);
    const rawRoot=path.join(root,'ingest','raw');
    const sourceIsRawDrop=fs.existsSync(rawRoot)&&fs.existsSync(src)&&fs.realpathSync(src).startsWith(fs.realpathSync(rawRoot)+path.sep);
    if(staged>0&&!refusedItems.length&&(origin==='zip'||origin==='directory')&&sourceIsRawDrop){
      const processedRoot=path.join(root,'ingest','processed');
      fs.mkdirSync(processedRoot,{recursive:true});
      const destSrc=path.join(processedRoot,path.basename(src));
      try{fs.renameSync(src,destSrc);console.log(`PASS source moved: ingest/raw/${path.basename(src)} -> ingest/processed/${path.basename(src)}`);}catch(e){console.log(`WARN could not move source to processed: ${e.message}`);}
      if(workDir&&fs.existsSync(workDir)&&fs.realpathSync(workDir).startsWith(fs.realpathSync(path.join(root,'ingest','raw')))){try{removePath(workDir,{recursive:true,force:true});}catch{}}
    }
    }finally{lock?.release();installLock?.release();}
    if(command==='add'){
      const result=await finishAddJourney(stagedUnits,opts,null,activations);
      if(result){
        stagingResult.actions.push(...result.actions);
        stagingResult.errors.push(...result.errors);
      }
    }
    report(opts,stagingResult,[]);
    if(refusalErrors.length)process.exitCode=1;
  }catch(error){
    if(opts.json&&error.intakeCollision)return emitFailure(command,[{code:'failed',message:error.message}]);
    throw error;
  }finally{
    for(const temp of candidateTemps||[])cleanupTempDir(temp);
    if(packTemp)cleanupTempDir(packTemp);
    if(cleanupDir)cleanupTempDir(cleanupDir);
    if(gitCleanup)cleanupTempDir(gitCleanup);
  }
}
const hasFinding=unit=>unit.scan.summary.high>0||unit.scan.summary.medium>0||(unit.members||[]).some(hasFinding);
// Exception to preview-then-apply: add <source> --install <target> --yes applies in one command only for exactly one
// resolved Skill, an explicit target, no name conflict, no High or Medium finding (nested Skills included) and no
// --require-plan. Returns the reason it does not qualify, or null.
function oneStepRefusal({opts,installing,plan,scanned,collisions,refusedItems,blocked,installPlan}){
  if(opts.requirePlan)return '--require-plan asks for a reviewed plan; repeat with --yes --expect <plan_ref>.';
  if(!installing||opts.install==='default')
    return 'no explicit target; name the agent with --install <agent>, or review this plan and apply it with --expect.';
  if(plan.length!==1||refusedItems.length)return `the source resolves to ${plan.length} Skills; one command applies exactly one.`;
  if(collisions.length||blocked.size)return 'a name conflict or a blocked Skill needs a reviewed plan.';
  const occupied=(installPlan?.steps||[]).filter(step=>step.type==='install'&&step.existing).map(step=>step.harness);
  if(occupied.length)return `a folder of the same name already exists in ${occupied.join(', ')}; review the plan before replacing it.`;
  if(opts.acceptFindings||scanned.some(hasFinding))return 'the scan found High or Medium findings; review them before you apply.';
  return null;
}
const skillCount=count=>`${count} ${count===1?'Skill':'Skills'}`;
function planHas(plan,name){return plan.some(p=>p.name===name);}
