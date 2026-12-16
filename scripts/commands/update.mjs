import {operationCancelConsumed,operationCancelledExit,operationErrors,operationShouldStop,operationSkipped,operationStep,trackOperation} from '../lib/operations.mjs';
import {redact} from '../lib/redact.mjs';
import {ownerConfirmationRequired} from '../lib/review-gate.mjs';
import {batchError,batchItem} from '../lib/batch-receipt.mjs';
import fs from 'node:fs';
import {removePath} from '../lib/fs-safe.mjs';
import {assertManifestCurrent,writeManifest as writeWorkspaceManifest} from '../lib/manifest.mjs';
import {resolveActor} from '../lib/actor.mjs';
import {beginOperation,actionLock} from '../lib/cli/core.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {GIT_BIN,GIT_CLONE_TIMEOUT_MS,checkPlanReference,fail,isLegacyInstallId,isUnusableInstall,nowIso,opsAppend,parseSkillLoose,planReference,previewCommand,previewOrConfirm,printV,records,report,requireValidWorkspace,root,textPlanLines,yes} from '../lib/cli/core.mjs';
import {hashFile,readBoundedFile,walkFiles} from '../lib/hashing.mjs';
import {MAX_FILES,MAX_DEPTH} from '../lib/skill-scan.mjs';
import {materialSourceDiffFromMaps} from '../lib/source-diff.mjs';
import {findNearCollisions} from '../lib/conflict.mjs';
import {extractSkillName,bumpSemVer,compareSemVer,normalizeVersion,parseFrontmatterLoose,sanitizeFolder} from '../lib/naming.mjs';
import {bundleHash,bundleManifestDigests,frontmatterText,offBundleMember,normalizedBundleHash,normalizedSkill,readYaml,recordForDir,sha256,
  syncMirrors,validateWorkspace}
  from '../lib/workspace.mjs';
import {replaceDirectoryFromCopy} from '../lib/directory-swap.mjs';
import {normalizeInput,sanitizeOriginUrl} from '../lib/input-normalizer.mjs';
import {extractZipSafe} from '../lib/zip.mjs';
import {captureSource,relativeSourcePath,sourceBytesDigest,readIngestLedger} from '../lib/ingest.mjs';
import {directoryIdentity,installTargets,scanHarnessSkills,scanHarnessInstallations,targetDestination,zoneFolderOf}
  from '../lib/harness-paths.mjs';
import {backupPlan,installRestoreStep} from '../lib/target-install.mjs';
import {saveBackup} from '../lib/safe-delete.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {projectionPlan,refreshProjections} from './registry.mjs';
import {appendLedger,buildManifest,cleanupTempDir,cloneGithubSource,copyTree,inspectUnit,listMemberDirs,listSkillDirs,manifestTemplate,nowHash,relPosix,stripBomInPlace,unitNames,validateUnitFrontmatter,writeManifest} from './ingest.mjs';
import {syncDestinationIdentities,syncSkillToHarnesses} from './sync.mjs';
import {divergentHarnessCopies} from './harness.mjs';
import {detectDrift,installedSkillProbe,probeInstalledCopy} from '../lib/drift.mjs';
import {findingsApprovals,writeIntakeScanFingerprints,recordScans,scanBlocked,scanFields,scanReview,scanStrict} from '../lib/scan-state.mjs';


function fileTreeMap(dir,localName){
  const map=new Map();
  walkFiles(dir,(file,entry)=>{
    if(!entry.isFile())return;
    const key=path.relative(dir,file).replaceAll(path.sep,'/');
    let bytes=/(^|\/)SKILL\.md$/.test(key)?readBoundedFile(file,null):Buffer.from(hashFile(file),'hex');
    if(key==='SKILL.md'&&localName){
      const parsed=parseSkillLoose(bytes.toString('utf8'));
      if(parsed&&parsed.frontmatter.name!==localName){
        parsed.frontmatter.name=localName;
        bytes=Buffer.from(frontmatterText(parsed.frontmatter)+parsed.body);
      }
    }
    map.set(key,bytes);
  },{skip:entry=>['node_modules','.git','__pycache__','.gitkeep'].includes(entry.name)||entry.name.endsWith('.pyc'),maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});
  return map;
}
function materialSourceDiff(currentDir,sourceDir,localName){
  const current=fileTreeMap(currentDir),source=fileTreeMap(sourceDir,localName);
  return {...materialSourceDiffFromMaps(current,source),sourceFiles:source.size};
}
function skillTextDiff(currentDir,sourceDir){
  const lines=dir=>readBoundedFile(path.join(dir,'SKILL.md'),'utf8').replace(/^\uFEFF/,'').replaceAll('\r\n','\n').replace(/\n$/,'').split('\n');
  const before=lines(currentDir),after=lines(sourceDir);
  let start=0,endBefore=before.length,endAfter=after.length;
  while(start<endBefore&&start<endAfter&&before[start]===after[start])start++;
  while(endBefore>start&&endAfter>start&&before[endBefore-1]===after[endAfter-1]){endBefore--;endAfter--;}
  if(start===endBefore&&start===endAfter)return [];
  const removed=endBefore-start,added=endAfter-start;
  const diff=['--- workspace/SKILL.md','+++ installed/SKILL.md',`@@ -${removed?start+1:start},${removed} +${added?start+1:start},${added} @@`,...before.slice(start,endBefore).map(line=>`-${line}`),...after.slice(start,endAfter).map(line=>`+${line}`)];
  return diff.length>40?[...diff.slice(0,40),`... ${diff.length-40} more lines`]:diff;
}
function prepareUpdatePreview(rec,unitDir,source,opts,comparison,inventory){
  const {diff,mdClass,effectiveChanged,changed}=comparison;
  const name=rec.manifest.name,oldVersion=String(rec.manifest.version);
  let cls=mdClass;
  if(diff.added.length||effectiveChanged.some(file=>file!=='SKILL.md'))cls=maxBumpClass(cls,'behavior');
  if(diff.removed.length)cls=maxBumpClass(cls,'removal');
  const mirrorOnly=cls==='mirror-only';
  const oldProv=rec.manifest.provenance_meta||{};
  const previousMembers=new Map(inventory.filter(member=>member.dir.startsWith(rec.dir+path.sep)&&member.manifest)
    .map(member=>[member.manifest.name,member]));
  // An installed copy supplies kept content, never a new upstream: the upstream record (digest, ref, path) stays,
  // and kept_edit marks that the workspace holds bytes the upstream does not have (plan 0.1.1, kept edits).
  const sourceTracking=source.harness?{}:{
    origin:source.origin,origin_url:sanitizeOriginUrl(source.originUrl),origin_ref:source.originRef||'',
    ...(source.branch||oldProv.origin_branch?{origin_branch:source.branch??null}:{}),
    ...(oldProv.origin&&oldProv.origin!==source.origin?{previous_origin:oldProv.origin}:{})
  };
  const provenanceFor=(dir,previous,dataDir=dir)=>{
    const upstream={...previous};delete upstream.kept_edit;delete upstream.taken_digest;
    if(source.harness)return {...previous,kept_edit:{from:source.keptFrom||'agent copy',digest:digestOf(dataDir)}};
    return {...upstream,...sourceTracking,...captureSource(dataDir,{
      upstreamPath:relativeSourcePath(source.sourceRoot||source.workDir,dir),
      gitDir:source.gitDir,ref:source.originRef,url:source.originUrl,prefix:previous.prefix??null
    })};
  };
  const captured=changed?provenanceFor(unitDir,oldProv):null;
  const nextManifest=version=>({...rec.manifest,version,provenance_meta:{
    ...captured,ingested_at:oldProv.ingested_at||nowIso(),
    updated_at:nowIso(),updated_by:resolveActor({upstream:source.origin})
  }});
  let scanned,newVersion=null,proposedClass=null;
  if(changed){
   const sourceVersionRaw=(()=>{
     const srcRootFm=parseSkillLoose(readBoundedFile(path.join(unitDir,'SKILL.md'),'utf8').replace(/^\uFEFF/,''))?.frontmatter||{};
     return srcRootFm.metadata?.skill_version||srcRootFm.metadata?.version||null;
   })();
   proposedClass=opts.bump&&['patch','minor','major'].includes(opts.bump)?bumpClassFor({patch:'metadata',minor:'behavior',major:'removal'}[opts.bump]):bumpClassFor(cls);
   const srcNorm=normalizeVersion(sourceVersionRaw||oldVersion);
   const oldNorm=normalizeVersion(oldVersion);
   newVersion=sourceVersionRaw&&compareSemVer(srcNorm,oldNorm)>0?srcNorm:bumpSemVer(oldVersion,proposedClass);
   if(compareSemVer(newVersion,oldNorm)<=0&&!opts.force)fail(`refusing downgrade: source ${srcNorm} <= registry ${oldNorm} (use --force to override with explicit --bump)`);
   const previewTemp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-update-scan-'));
   try{scanned=inspectUnit({dir:buildUpdateCandidate(unitDir,nextManifest(newVersion),provenanceFor,previousMembers,previewTemp),name,sourceDir:unitDir});}
   finally{cleanupTempDir(previewTemp);}
  }else scanned=inspectUnit({dir:rec.dir,name});
  return {scanned,newVersion,proposedClass,mirrorOnly,oldProv,previousMembers,nextManifest,provenanceFor};
}

const digestOf=dir=>({algorithm:'sha256',value:sourceBytesDigest(dir)});
const normalizedDigestOf=dir=>({algorithm:'sha256-normalized',value:normalizedBundleHash(dir)});
// The upstream bytes Pitbox last took, checked out from the recorded revision of the clone (a temporary index, so the
// clone stays as it is). Evidence only when they hash to the recorded source digest.
function recordedUpstreamChanged(rec,gitDir){
  const provenance=rec.manifest.provenance_meta,ref=provenance.origin_ref,rel=provenance.upstream_path;
  if(!gitDir||!/^[0-9a-f]{40}$/i.test(ref||'')||typeof rel!=='string'||!rel||rel.split('/').some(part=>!part||part==='..'))return null;
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-update-recorded-')),tree=path.join(temp,'tree');
  try{
    fs.mkdirSync(tree);
    const checkout=spawnSync(GIT_BIN,['--literal-pathspecs','-C',gitDir,'--work-tree',tree,'checkout',ref,'--',rel],{encoding:'utf8',
      shell:false,timeout:GIT_CLONE_TIMEOUT_MS,env:{...process.env,GIT_INDEX_FILE:path.join(temp,'index'),GIT_TERMINAL_PROMPT:'0'}});
    const dir=path.join(tree,...rel.split('/'));
    if(checkout.status!==0||!fs.existsSync(path.join(dir,'SKILL.md'))||sourceBytesDigest(dir)!==provenance.source_digest.value)return null;
    return materialSourceDiff(rec.dir,dir,rec.manifest.name).changed;
  }finally{cleanupTempDir(temp);}
}
// Which side moved since Pitbox last took the upstream, from recorded evidence only (plan 0.1.1, kept edits).
// upstream: the upstream bytes now against the recorded source digest. local: the workspace against the bytes last
// taken (with the upstream unchanged, the upstream itself; else the recorded taken digest, a kept edit, or the
// recorded revision). null means no evidence: the output says the direction is unknown and never guesses.
function updateDirection(rec,unitDir,comparison,gitDir,originRef){
  const provenance=rec.manifest.provenance_meta||{},recorded=provenance.source_digest?.value;
  const taken=provenance.taken_digest?.value;
  const sameRevision=!taken&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(originRef||'')&&
    typeof provenance.origin_ref==='string'&&provenance.origin_ref.toLowerCase()===originRef.toLowerCase();
  const upstream=sameRevision?false:recorded?sourceBytesDigest(unitDir)!==recorded:null;
  const local=upstream===false?comparison.changed:provenance.taken_digest?.value
    ?normalizedBundleHash(rec.dir)!==provenance.taken_digest.value:provenance.kept_edit?true
    :upstream&&comparison.changed?recordedUpstreamChanged(rec,gitDir):null;
  const state=!comparison.changed?'current':upstream===false?'local-changes':upstream&&local===false?'update'
    :upstream&&local?'replaces-local-changes':'unknown';
  return {state,upstream_changed:upstream,local_changes:local};
}
const changedFiles=({diff,effectiveChanged})=>[...diff.added,...effectiveChanged,...diff.removed];
const fileList=files=>files.slice(0,5).join(', ')+(files.length>5?` and ${files.length-5} more`:'');
const localChangesLine=(name,comparison)=>
  `${name}: local changes, upstream unchanged (${fileList(changedFiles(comparison))}). Nothing to update.`;
const replacesLocalLine=(name,comparison)=>`This update replaces local changes in ${name}: the workspace and the upstream `+
  `both changed since Pitbox last took the upstream (files that differ: ${fileList(changedFiles(comparison))}).`;
const unknownDirectionLine=name=>`${name}: Pitbox has no record of the bytes it last took from the upstream, so it cannot `+
  'tell whether the difference comes from the upstream or from local changes.';
function maxBumpClass(a,b){
  const rank={'none':0,'mirror-only':0,'metadata':1,'behavior':2,'removal':3};
  return rank[a]>=rank[b]?a:b;
}
function bumpClassFor(cls){
  if(cls==='removal')return 'major';
  if(cls==='behavior')return 'minor';
  return 'patch';
}
function findRecordByName(name,rs){
  return rs.find(r=>r.manifest?.name===name)||null;
}
// Exclude untracked and newly staged paths. Neither replaces a committed version.
function dirtyWorkspaceFiles(dir){
  const args=['--literal-pathspecs','status','--porcelain=v1','-z','--untracked-files=no','--no-renames','--',path.relative(root,dir)];
  const status=spawnSync(GIT_BIN,args,{
    cwd:root,encoding:'utf8',shell:false,timeout:10000,env:{...process.env,GIT_OPTIONAL_LOCKS:'0'}
  });
  if(status.error&&status.error.code!=='ENOENT')throw status.error;
  if(status.status!==0){
    if(status.error?.code!=='ENOENT'&&fs.existsSync(path.join(root,'.git'))){
      fail('Git could not check tracked changes. Run git status in the workspace, or pass --force.');
    }
    return [];
  }
  return status.stdout.split('\0').filter(entry=>entry&&entry[0]!=='A').map(entry=>entry.slice(3));
}
function dirtyRefusalLine(relDir,files){
  if(!files.length)return '';
  const shown=files.slice(0,5).join(', ');
  const more=files.length>5?` and ${files.length-5} more`:'';
  return `${relDir} has uncommitted changes (${shown}${more}). Commit or stash your changes first, or pass --force.`;
}
function findBundleRootOf(record,rs){
  if(!record)return null;
  const parts=record.relDir.split('/');
  if(!/^skills\/(active|inbox|deprecated)$/.test(parts.slice(0,2).join('/')))return null;
  if(parts.length<5)return null;
  const bundleRel=parts.slice(0,4).join('/');
  const bundleDir=path.join(root,...parts.slice(0,4));
  if(!fs.existsSync(path.join(bundleDir,'SKILL.md'))||!fs.existsSync(path.join(bundleDir,'skill.yaml')))return null;
  return rs.find(r=>r.relDir===bundleRel)||null;
}
function matchUpdateUnit(name,workDir){
  const units=listSkillDirs(workDir);
  if(!units.length)return {units};
  for(const dir of units){
    if(extractSkillName(dir)===name)return {units,unit:{dir,name,isRoot:true}};
    for(const m of listMemberDirs(dir)){
      if(extractSkillName(m)===name)return {units,unit:{dir,membersRoot:dir,name,isMember:true}};
    }
  }
  const near=findNearCollisions(name,units.flatMap(u=>unitNames(u)));
  return {units,near};
}
function updateSnapshotDir(name){return path.join(root,'private','updates',sanitizeFolder(name));}
export function snapshotUnit(rec,name,oldVersion){
  const dest=path.join(updateSnapshotDir(name),`${new Date().toISOString().replace(/[:.]/g,'-')}-v${sanitizeFolder(oldVersion)}-${randomUUID().slice(0,8)}`);
  try{copyTree(rec.dir,dest,{rejectSymlinks:true});}
  catch(error){removePath(dest,{recursive:true,force:true});throw error;}
  return dest;
}
async function restoreSnapshotCommand(name,opts={}){
  const dir=updateSnapshotDir(name);
  if(!fs.existsSync(dir))fail(`no snapshots for ${name}`);
  const snaps=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()).sort((a,b)=>b.name.localeCompare(a.name));
  if(!snaps.length)fail(`no snapshots for ${name}`);
  const which=opts._fromSnapshot||snaps[0].name;
  const snap=snaps.find(s=>s.name===which);
  if(!snap)fail(`snapshot not found: ${which}`);
  const inventory=records();
  const rec=findRecordByName(name,inventory);
  if(!rec)fail(`Unknown skill: ${name}`);
  if(!opts.force){
    const dirtyLine=dirtyRefusalLine(rec.relDir,dirtyWorkspaceFiles(rec.dir));
    if(dirtyLine)fail(dirtyLine);
  }
  const snapshotRel=`private/updates/${sanitizeFolder(name)}/${snap.name}`;
  const snapshotPath=path.join(dir,snap.name);
  const active=rec.manifest.lifecycle==='active';
  const scanned=inspectUnit({dir:snapshotPath,name}),review=updateReview(scanned,opts,{active});
  const restoreRef=rs=>planReference('update restore-snapshot',{
    skill:name,snapshot:snap.name,snapshot_tree:updateTreeHash(snapshotPath),workspace_tree:updateTreeHash(rec.dir,rs),
    allowFindings:opts.allowFindings||null
  });
  const planRef=restoreRef(inventory);
  const next=`Next: pitbox update ${name} --restore-snapshot${opts.force?' --force':''}${opts.strict?' --strict':opts.noStrict?' --no-strict':''} --yes --expect ${planRef}`;
  const preview={command:'update restore-snapshot',plan:[{type:'restore',target:name,detail:snapshotRel,...scanFields(scanned)},...projectionPlan],warnings:review.warnings,data:{snapshot:snap.name,plan_ref:planRef}};
  if(updateBlocked('update restore-snapshot',opts,review,preview.plan))return;
  checkPlanReference({...opts,yes:opts.yes||opts.expect!==undefined},planRef);
  if(opts.yes&&!opts.expect)fail(`Snapshot restore requires --expect <plan_ref>. ${next}`);
  if(await previewOrConfirm(opts,preview,`Restore snapshot?${review.question}`,[`Will restore ${rec.relDir} from snapshot ${snapshotRel}.`,...review.lines,next])!=='apply')return;
  const workspaceLock=actionLock();
  let restoreCandidate;
  try{
  assertManifestCurrent(rec);
  restoreCandidate=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-restore-'));
  copyTree(snapshotPath,restoreCandidate,{rejectSymlinks:true});
  for(const directory of [restoreCandidate,...listMemberDirs(restoreCandidate)]){
    const restored=recordForDir(root,directory);
    writeWorkspaceManifest(restored,restored.manifest);
  }
  assertManifestCurrent(rec);
  checkPlanReference({...opts,yes:true,expect:planRef},restoreRef(records()));
  const dirtyLine=opts.force?'':dirtyRefusalLine(rec.relDir,dirtyWorkspaceFiles(rec.dir));
  if(dirtyLine)fail(dirtyLine);
  const candidate=inspectUnit({dir:restoreCandidate,name});
  requireUpdateReview(updateReview(candidate,opts,{active}));
  const approvals=opts.allowFindings&&candidate.scan.summary.high?updateApprovals(candidate,opts,planRef):[];
  const currentSnapshot=snapshotUnit(rec,name,String(rec.manifest.version));
  const saved=saveWorkspaceBackup(rec,name);
  try{
    swapTree(restoreCandidate,rec.dir);
    const validation=validateWorkspace(root,records());
    if(validation.errors.length)throw new Error(validation.errors.join('; '));
    recordScans([inspectUnit({dir:rec.dir,name})]);
    if(!opts.json)printV(validation);
  }catch(error){
    if(!fs.existsSync(rec.dir))fail(`Snapshot restore stopped: ${error.message}. Recovery snapshot: ${currentSnapshot}`);
    try{swapTree(currentSnapshot,rec.dir);}
    catch(rollbackError){fail(`Snapshot restore failed (${error.message}); rollback failed (${rollbackError.message}). Recovery snapshot: ${currentSnapshot}`);}
    fail(`Snapshot restore rolled back: ${error.message}`);
  }
  const {warnings}=refreshProjections();
  opsAppend({command:'update',skill:name,harnesses:[],result:0});
  for(const approval of approvals)opsAppend(approval);
  report(opts,
    {command:'update restore-snapshot',warnings,actions:[{type:'restore',target:name,result:'restored'}],data:{snapshot:snap.name,restore:saved?[saved]:[]}},
    [`PASS restored ${name} from ${snap.name}.`,...(saved?[restoreLine(saved)]:[])]
  );
  }finally{workspaceLock.release();if(restoreCandidate)cleanupTempDir(restoreCandidate);}
}
// Before the workspace folder is replaced: a verified backup (plan 0.1.1 statement 1). Throws backup-failed, so
// nothing is replaced without it. The step names the folder in workspace terms; --replace because the folder then
// holds the new bytes.
function saveWorkspaceBackup(rec,name){
  const step=saveBackup(root,{path:rec.dir,name,label:'workspace'});
  return step&&{...step,origin:rec.relDir,command:`${step.command} --replace`};
}
const restoreLine=step=>`RESTORE ${step.origin}: ${step.command}`;
// Agent copies a re-sync replaced: each backup with the command that puts it back.
const resyncRestoreSteps=(name,backups)=>backups.filter(backup=>backup.backup_dir&&!backup.restored)
  .map(backup=>installRestoreStep(backup.origin??path.join(targetDestination(backup.target),name),backup.backup_dir,{replace:true,root}));
export function swapTree(srcDir,liveDir){
  if(!srcDir)fail('swapTree: missing source');
  const result=replaceDirectoryFromCopy({readRoot:root,source:srcDir,destination:liveDir,stagingRoot:path.join(root,'private','local','swaps'),copy:(source,destination)=>copyTree(source,destination,{rejectSymlinks:true})});
  if(result.cleanupWarning)console.error(`WARN ${result.cleanupWarning}`);
}
function buildUpdateCandidate(srcUnitDir,manifest,provenanceFor,previousMembers,destBase){
  validateUnitFrontmatter(srcUnitDir,{requireDescription:false});
  const candidate=path.join(destBase||path.join(root,'ingest','raw'),`.update-candidate-${sanitizeFolder(manifest.name)}-${randomUUID()}`);
  try{
    copyTree(srcUnitDir,candidate,{rejectSymlinks:true});
    const newProv=manifest.provenance_meta,taken=newProv.kept_edit?.digest??newProv.source_digest;
    if(sourceBytesDigest(candidate)!==taken.value){
      throw Object.assign(new Error('The source changed while preparing the update.'),{
        code:'stale-bundle',hint:'Preview the update again to review the current source.'
      });
    }
    const members=listMemberDirs(candidate).map(dir=>{
      const name=extractSkillName(dir);
      const previous=previousMembers.get(name);
      const upstream=path.join(srcUnitDir,path.relative(candidate,dir));
      const provenance=provenanceFor(upstream,previous?.manifest.provenance_meta??newProv,dir);
      provenance.ingested_at??=newProv.ingested_at;
      provenance.updated_at=newProv.updated_at;
      provenance.updated_by=newProv.updated_by;
      return {dir,name,previous,provenance};
    });
    stripBomInPlace(candidate);
    writeManifest(candidate,manifest);
    for(const {dir:m,name:memberName,previous,provenance} of members){
      const mFm=parseSkillLoose(readBoundedFile(path.join(m,'SKILL.md'),'utf8').replace(/^\uFEFF/,''))?.frontmatter||{};
      const mManifest=buildManifest({name:memberName,fm:mFm,cat:manifest.category,prov:provenance,tpl:manifestTemplate()});
      const before=previous?.manifest,state=before?.enabled===undefined?{}:{lifecycle:before.lifecycle,enabled:before.enabled};
      // A member whose content changed without a higher version gets one, as the bundle root does.
      if(before&&compareSemVer(normalizeVersion(mManifest.version),normalizeVersion(before.version))<=0
        &&normalizedBundleHash(m)!==normalizedBundleHash(previous.dir))mManifest.version=bumpSemVer(String(before.version),'minor');
      writeManifest(m,{...mManifest,...state});
    }
    // The bytes as taken from the upstream, in workspace form: later updates tell local changes from upstream ones.
    if(!newProv.kept_edit)writeManifest(candidate,{...manifest,provenance_meta:{...newProv,taken_digest:normalizedDigestOf(candidate)}});
    return candidate;
  }catch(error){cleanupTempDir(candidate);throw error;}
}
const GITHUB_REPO_URL=/^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/i;
const ARCHIVE_FILE=/\.(zip|skill)$/i;
function githubUpdateSource(src,opts,branch){
  const normalized=normalizeInput(src);
  if(normalized.kind!=='github')fail('Unsupported GitHub source URL');
  if(branch)normalized.branch=branch;
  const clone=cloneGithubSource(normalized,!!opts.json);
  return {workDir:clone.workDir,origin:'github',originUrl:normalized.original,originRef:clone.ref,cleanupDir:clone.dir,sourceRoot:clone.dir,gitDir:clone.gitDir,branch:normalized.branch,src:normalized.original};
}
function archiveUpdateSource(file){
  const dest=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-update-source-'));
  try{extractZipSafe(file,dest);}catch(e){cleanupTempDir(dest);throw e;}
  return {workDir:dest,origin:'zip',originUrl:null,originRef:'',cleanupDir:dest,src:file};
}
function directoryUpdateSource(dir){
  return {workDir:path.resolve(dir),origin:'directory',originUrl:null,originRef:'',src:dir};
}
function invalidManualUpdateSource(message){
  return Object.assign(new Error(message),{
    code:'invalid-source',
    hint:'Pass a GitHub repository URL, a .zip or .skill file, or a local Skill folder with --from.'
  });
}
function explicitUpdateSource(src,opts){
  src=sanitizeOriginUrl(src,{allowLocalPath:true});
  if(GITHUB_REPO_URL.test(src))return githubUpdateSource(src,opts);
  if(/^https?:\/\//.test(src))throw invalidManualUpdateSource('The --from URL must point to a GitHub repository.');
  if(!fs.existsSync(src))throw invalidManualUpdateSource('The --from source could not be found.');
  const st=fs.statSync(src);
  if(st.isFile()){
    if(!ARCHIVE_FILE.test(src))throw invalidManualUpdateSource('The --from file must have a .zip or .skill extension.');
    return archiveUpdateSource(src);
  }
  if(st.isDirectory())return directoryUpdateSource(src);
  throw invalidManualUpdateSource('The --from source must be a supported file or a directory.');
}
function newestLedgerEntry(name,accept=()=>true){
  const stamp=entry=>Date.parse(entry.status_at||entry.updated_at||entry.created_at||'')||0;
  const entries=readIngestLedger(root).entries.filter(entry=>entry.candidate_name===name&&accept(entry));
  return entries.reduce((newest,entry)=>(!newest||stamp(entry)>stamp(newest)?entry:newest),null);
}
function ledgerSourcePath(entry){
  const origin=sanitizeOriginUrl(entry?.source_path,{allowLocalPath:true});
  return origin?.startsWith('file:')?fileURLToPath(origin):origin;
}
// `--from <target id>` names the installed copy of that agent folder; `codex` reads the shared folder.
function targetCopySource(name,id){
  const target=installTargets().find(entry=>entry.id===(id==='codex'?'agents':id));
  if(!target)return null;
  const dir=path.join(target.destination,name);
  if(!fs.existsSync(path.join(dir,'SKILL.md')))throw invalidManualUpdateSource(`"${name}" is not installed in ${id} (expected ${dir}).`);
  return {...directoryUpdateSource(dir),origin:'harness-copy',harness:true,keptFrom:target.id};
}
// The target id whose folder holds this copy, or null for a copy outside the install targets.
function copyTargetId(name,dir){
  const identity=directoryIdentity(dir);
  return installTargets().find(target=>!target.linked_to&&directoryIdentity(path.join(target.destination,name))===identity)?.id||null;
}
const keepCopyCommand=(name,copy)=>{
  const id=copyTargetId(name,copy.dir);
  return `pitbox update ${name} --from ${id||`"${copy.dir}"`}`;
};
// An agent folder's copy of this Skill: a kept edit, never the upstream (also for ledger entries written before
// entries recorded their origin).
const isAgentCopy=(name,location)=>installTargets().some(target=>
  directoryIdentity(path.join(target.destination,name))===directoryIdentity(location));
// The same local folder or archive, written another way (case, separators, a link).
function sameLocalOrigin(prov,source){
  if(prov.origin!==source.origin||!['directory','zip'].includes(source.origin)||!prov.origin_url||!source.originUrl)return false;
  const local=value=>String(value).startsWith('file:')?fileURLToPath(String(value)):String(value);
  try{return directoryIdentity(local(prov.origin_url))===directoryIdentity(local(source.originUrl));}catch{return false;}
}
function detectUpdateSource(name,opts,rec){
  if(opts.from){
    const target=targetCopySource(name,String(opts.from).trim());
    if(target)return target;
    const source=explicitUpdateSource(String(opts.from).trim(),opts);
    if(source.origin!=='directory')return source;
    const installed=scanHarnessSkills().some(copy=>copy.name===name&&directoryIdentity(copy.dir)===directoryIdentity(source.workDir));
    return installed?{...source,origin:'harness-copy',harness:true,keptFrom:copyTargetId(name,source.workDir)||'agent copy'}:source;
  }
  // Without --from the update always compares against the recorded upstream; an agent copy is taken only by name.
  const srcPath=ledgerSourcePath(newestLedgerEntry(name,entry=>{
    const location=ledgerSourcePath(entry);
    return entry.origin!=='harness-copy'&&location&&(GITHUB_REPO_URL.test(location)||!isAgentCopy(name,location));
  }));
  if(!srcPath)return null;
  if(GITHUB_REPO_URL.test(srcPath)){
    const provenance=rec?.manifest.provenance_meta,recorded=normalizeInput(provenance?.origin_url);
    const url=recorded.kind==='github'&&recorded.url===normalizeInput(srcPath).url?provenance.origin_url:srcPath;
    return githubUpdateSource(url,opts,provenance?.origin_branch);
  }
  if(!fs.existsSync(srcPath))return null;
  const st=fs.statSync(srcPath);
  // The recorded folder or archive stays the tracked origin, written as intake writes it (a file URL when the path
  // holds ? or #, which would otherwise read as a URL query or fragment).
  const originUrl=/[?#]/.test(srcPath)?pathToFileURL(srcPath).href:srcPath;
  if(st.isFile()&&ARCHIVE_FILE.test(srcPath))return {...archiveUpdateSource(srcPath),originUrl,ledger:true};
  if(st.isDirectory())return {...directoryUpdateSource(srcPath),originUrl,ledger:true};
  return null;
}
// Normalized digests of bytes Pitbox wrote into an agent folder or holds: the workspace, the bytes last taken and the
// versions earlier updates replaced (update snapshots). A copy equal to one of them holds no edit.
function knownDigests(rec){
  const known=new Set([normalizedBundleHash(rec.dir)]),taken=rec.manifest.provenance_meta?.taken_digest?.value;
  if(taken)known.add(taken);
  const snapshots=updateSnapshotDir(rec.manifest.name);
  const entries=fs.existsSync(snapshots)?fs.readdirSync(snapshots,{withFileTypes:true}).filter(entry=>entry.isDirectory()):[];
  for(const entry of entries.sort((a,b)=>b.name.localeCompare(a.name)).slice(0,20)){
    try{known.add(normalizedBundleHash(path.join(snapshots,entry.name)));}catch{/* An unreadable snapshot proves nothing. */}
  }
  return known;
}
// Agent copies that differ from the workspace, with the audit's comparison (version order, recorded workspace state)
// plus the known digests: edited (bytes Pitbox never wrote or holds) or older. Each carries the command that keeps it.
const restOfSkill=dir=>normalizedBundleHash(dir,{skip:entry=>entry.name==='SKILL.md'&&
  path.resolve(entry.parentPath??entry.path)===path.resolve(dir)});
function agentCopies(rec){
  let copies=[];
  try{copies=divergentHarnessCopies(rec);}catch{/* An unreadable copy is no source. */}
  if(!copies.length)return [];
  const known=knownDigests(rec);
  const previous=readYaml(path.join(root,'registry','skills.yaml')).skills?.find(skill=>skill.name===rec.manifest.name);
  return copies.map(copy=>{
    const sha=probeInstalledCopy({realpath:copy.dir},{withHash:true}).sha;
    // A lower version alone proves no absence of an edit; the bytes must match a state Pitbox wrote or holds.
    const evidence=workspaceUpdateEvidence(rec,copy.dir,previous);
    // The commit evidence compares SKILL.md only: it counts when the rest of the copy equals the workspace.
    const older=known.has(sha)||Boolean(evidence.message&&evidence.versionOrder!=='behind'&&
      (evidence.scope!=='skill-md'||restOfSkill(copy.dir)===restOfSkill(rec.dir)));
    return {dir:copy.dir,id:copyTargetId(rec.manifest.name,copy.dir),command:keepCopyCommand(rec.manifest.name,copy),sha,edited:!older};
  });
}
// The refusal prints its Next line on stdout as the preview does (typed values printed back), so it runs as printed; the
// error text names no argument value, which the router would redact.
function requireExpect(opts,preview,what){
  if(!opts.json)console.log(textPlanLines(preview).at(-1));
  fail(`${what} requires --expect <plan_ref>: run the Next line printed above.`);
}
// Batch items left out so that local changes or an edited agent copy stay.
const LEFT_OUT=['local-changes','replaces-local-changes','edited-copy'];
// The sync command is printed only when it can run: with local changes in the workspace, sync refuses the Skill.
const olderCopyWarning=(name,copy,refreshed,runnable=true)=>({type:'older-copy',message:`${copy.id||'An agent folder'} holds an older or `+
  `untouched version (${copy.dir}); ${refreshed?'the re-sync after this update refreshes it'
    :runnable&&copy.id?`refresh it: pitbox sync ${name} --target ${copy.id}`:'the next sync or update of this Skill refreshes it'}.`});
const syncRuns=direction=>!['local-changes','replaces-local-changes','unknown'].includes(direction?.state);
function updateTreeHash(dir,inventory=[]){
  const files=[...fileTreeMap(dir)].map(([file,bytes])=>[file,sha256(bytes)]).sort(([a],[b])=>a.localeCompare(b));
  return sha256(JSON.stringify([files,bundleManifestDigests(dir,inventory)]));
}
function updatePlanReference(workspaceHash,source,unitDir,plan,opts,resyncRef=null){
  const sourceRoot=source.sourceRoot||source.workDir;
  return planReference('update',{
    workspace:workspaceHash,
    source:{
      origin:source.origin,
      origin_url:sanitizeOriginUrl(source.originUrl),
      ref:source.originRef||null,
      branch:source.branch||null,
      upstream_path:relativeSourcePath(sourceRoot,unitDir),
      local_path:source.origin==='github'?null:path.resolve(source.src),
      digest:sourceBytesDigest(unitDir)
    },
    plan,resyncRef,force:!!opts.force,strict:scanStrict(opts),allowFindings:opts.allowFindings||null
  });
}
function workspaceUpdateEvidence(rec,dir,previous){
  const installed=readBoundedFile(path.join(dir,'SKILL.md'));
  const {version}=installedSkillProbe(installed);
  const drift=detectDrift({installedVersion:version,registryVersion:String(rec.manifest.version)});
  if(drift?.direction==='behind')return {versionOrder:'behind',message:'The workspace version is higher than the installed version.'};
  if(drift?.direction==='ahead')return {versionOrder:'ahead'};
  if(previous?.content_sha256&&previous.content_sha256!==rec.contentSha256&&bundleHash(dir)===previous.content_sha256){
    return {message:'The workspace bundle changed since the last recorded workspace state; the installed bundle matches that state.'};
  }
  const rel=rec.relDir+'/SKILL.md';
  const committed=spawnSync(GIT_BIN,['show','HEAD:'+rel],{cwd:root,encoding:'utf8',shell:false,timeout:10000});
  if(committed.status===0){
    const recorded=normalizedSkill(committed.stdout);
    if(recorded===normalizedSkill(installed)&&recorded!==normalizedSkill(rec.skillText)){
      return {scope:'skill-md',message:'The workspace instructions changed since the last commit; the installed instructions match that commit.'};
    }
  }
  return {};
}
function harnessUpdateWarning(rec,source){
  if(!source.harness)return null;
  const previous=readYaml(path.join(root,'registry','skills.yaml')).skills?.find(skill=>skill.name===rec.manifest.name);
  const {versionOrder,message}=workspaceUpdateEvidence(rec,source.workDir,previous);
  if(versionOrder==='ahead')return null;
  const review=`Review ${rec.dir} against ${source.workDir}. Applying replaces the workspace content with the installed copy.`;
  const divergence=versionOrder==='behind'?'':'The installed copy and the workspace copy have diverged. ';
  return {type:message?'workspace-newer':'content-diverged',message:divergence+(message?message+' ':'')+review};
}
async function askUpdateQuestion(question,choices,recommended,silent=false){
  if(yes){
    if(!silent)console.log(`DECISION ${question.replace(/\s+/g,' ').trim()} -> ${recommended} (--yes)`);
    return recommended;
  }
  if(!process.stdin.isTTY||!process.stdout.isTTY)fail(`Update decision required: ${question}. Run in a terminal or pass --yes to accept the documented recommendation: ${recommended}.`);
  const prompts=await import('@clack/prompts');
  const selected=await prompts.select({message:question,options:choices,initialValue:recommended});
  if(prompts.isCancel(selected))fail('Update cancelled before applying changes.');
  return selected;
}
function updateReview(scanned,opts,{active=false}={}){
  const review=scanReview([scanned],opts);
  if(opts.allowFindings)review.errors=review.errors.filter(error=>error.code!=='scan-high');
  else if((active||opts.batch)&&scanned.scan.summary.high){
    const owner=ownerConfirmationRequired([...process.argv.slice(2),'--allow-findings','review reason']);
    const error=batchError('scan-high','High findings block the update before any Skill bytes are replaced.',
      owner.hint,{skill:scanned.name});
    review.errors=[...review.errors.filter(error=>error.code!=='scan-high'),error];
  }
  return review;
}
function updateBlocked(command,opts,review,plan){
  // The full scan report already collapses the display for the selected severity.
  const display=opts.json?review:{...review,blockingLines:review.lines};
  if(!scanBlocked(command,{...opts,severity:opts.severity??'high'},display,plan))return false;
  if(!opts.json)for(const error of review.errors)console.error(`TIP: ${error.hint}`);
  return true;
}
function requireUpdateReview({errors:[error]}){
  if(error)throw Object.assign(new Error(error.message),error);
}
function updateApprovals(scanned,opts,planRef){
  const approvedAt=opts.allowFindings!==undefined&&scanned.scan.summary.high?nowIso():null;
  writeIntakeScanFingerprints(scanned,approvedAt);
  return approvedAt?findingsApprovals(scanned,{command:'update',approved_at:approvedAt,plan_ref:planRef}):[];
}
function resyncReference(name,destinations){
  return planReference('update re-sync',{name,destinations});
}
function resyncBackupPlans(rec,installations,noSync){
  if(noSync||rec.manifest.lifecycle!=='active')return [];
  const plans=new Map();
  for(const [harness,entry] of Object.entries(installations))if(rec.manifest.targets?.includes(harness)&&!isUnusableInstall(entry.kind)){
    const target=zoneFolderOf(harness);
    plans.set(target,{target,backup_dir:entry.kind==='copy'?backupPlan(rec.manifest.name,target):null,backup_note:'Installed copies are preserved; links are not backed up.'});
  }
  return [...plans.values()];
}
function validateFindingsException(opts){
  if(opts.allowFindings===undefined)return;
  if(!String(opts.allowFindings).trim()||String(opts.allowFindings).length>1000){
    const error=batchError('invalid-arguments','A findings exception needs a review reason of 1 to 1000 characters.',
      'Supply a reason with --allow-findings and preview the update again.');
    throw Object.assign(new Error(error.message),error);
  }
}
async function updateAllCommand(opts){
  validateFindingsException(opts);
  if(opts.yes&&!opts.check&&!opts.expect)fail('Batch update requires --expect <plan_ref> from pitbox update --all --check --json');
  if(opts.yes&&!opts.check)actionLock('ui-actions.lock',{structured:true}).release();
  const rs=records();
  const v0=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(v0,opts.json);
  const withOrigin=[];
  let inboxExcluded=0;
  const fromGithub=url=>['github.com','www.github.com'].includes(URL.parse(String(url).trim())?.hostname);
  for(const r of rs){
    if(!r.manifest||!r.manifest.name)continue;
    if(!['active','inbox'].includes(r.manifest.lifecycle))continue;
    const provenance=r.manifest.provenance_meta,storedUrl=provenance?.origin_url;
    if(!storedUrl||!fromGithub(storedUrl))continue;
    if(r.manifest.lifecycle==='inbox'){inboxExcluded++;continue;}
    const url=sanitizeOriginUrl(storedUrl);
    const normalized=normalizeInput(url);
    if(normalized.kind!=='github')continue;
    const repo=`${normalized.owner}/${normalized.repo}`,branch=r.manifest.provenance_meta?.origin_branch||normalized.branch||null;
    withOrigin.push({name:r.manifest.name,relDir:r.relDir,dir:r.dir,version:String(r.manifest.version),origin_url:url,repo,branch,provenance:{...provenance,origin_url:url},layer:provenance.layer||'external'});
  }
  const scopeData={total:withOrigin.length,inbox_excluded:inboxExcluded};
  const inboxLines=inboxExcluded?[`${inboxExcluded} Inbox Skill${inboxExcluded===1?'':'s'} not included. Activate clean ones: pitbox activate --clean-inbox (to update one, run pitbox update with its name)`]:[];
  const noRefresh='Installed copies: not refreshed (--no-sync)';
  if(!withOrigin.length){
    const note='No GitHub-sourced Active or Off Skills to update.';
    report(opts,{command:'update --all',data:{...scopeData,note}},
      [note,...(opts.noSync?[noRefresh]:['Refresh: 0 installed copies.']),...inboxLines]);
    return;
  }
  const repos=new Map();
  for(const s of withOrigin){
    const key=s.repo+(s.branch?'#'+s.branch:'');
    if(!repos.has(key))repos.set(key,[]);
    repos.get(key).push(s);
  }
  const plan=[];
  for(const [repo,skills] of repos){
    for(const s of skills){
      plan.push({type:'check-update',target:s.name,detail:'version '+s.version+' from '+repo});
    }
  }
  if(opts.json&&!opts.yes&&!opts.check){
    emit(envelope({command:'update --all',plan,data:scopeData,warnings:[{type:'info',message:repos.size+' repo(s), '+withOrigin.length+' skill(s)'}]}));
    return;
  }
  if(!opts.json)console.log('update --all: '+repos.size+' repo(s), '+withOrigin.length+' skill(s)');
  const actions=[];const errors=[];const allWarnings=[];const backups=[];
  const checkedPlan=[],prepared=[],clones=[],identities=[];
  const items=new Map();
  const setItem=(skill,status,error)=>items.set(skill,batchItem({skill},status,error));
  const failItem=(skill,code,message,hint)=>{
    const error=batchError(code,message,hint,{skill});
    errors.push(error);
    setItem(skill,'failed',error);
  };
  const skipItem=(skill,code,message,hint)=>setItem(skill,'skipped',batchError(code,message,hint,{skill}));
  const itemResults=()=>withOrigin.map(({name})=>items.get(name));
  const installationsBySkill=opts.noSync?new Map():scanHarnessInstallations();
  const tempRoot=path.join(os.tmpdir(),'pitbox-update-all');
  fs.mkdirSync(tempRoot,{recursive:true});
  let updated=0,skipped=0;
  try{
    for(const [index,[repositoryName,repositorySkills]] of [...repos.entries()].entries()){
      const repositoryUrl=`https://github.com/${repositorySkills[0].repo}`;
      const cloneDirectory=fs.mkdtempSync(path.join(tempRoot,'u-'));
      clones.push(cloneDirectory);
      if(!opts.json)console.log(`[${index+1}/${repos.size}] Checking ${repositoryName} (${repositorySkills.length} skills)`);
      const branch=repositorySkills[0].branch;
      const cloneResult=spawnSync(GIT_BIN,['clone','--filter=blob:none','--single-branch',...(branch?['--branch',branch]:[]),'--',repositoryUrl,'.'],{cwd:cloneDirectory,encoding:'utf8',shell:false,timeout:GIT_CLONE_TIMEOUT_MS});
      if((cloneResult.status??1)!==0){
        for(const {name} of repositorySkills)failItem(name,'clone-failed','Pitbox could not read the upstream repository.',
          'Check repository access and the stored revision, then check for updates again.');
        allWarnings.push({type:'clone-failed',message:repositoryUrl});
        continue;
      }
      const ref=spawnSync(GIT_BIN,['rev-parse','HEAD'],{cwd:cloneDirectory,encoding:'utf8',shell:false,timeout:10000}).stdout?.trim()||'';
      for(const upstreamSkill of repositorySkills){
        try{
          const governedSkill=findRecordByName(upstreamSkill.name,rs);
          const resolved=resolveGithubUnit(cloneDirectory,governedSkill);
          const sourceDirectory=resolved.dir;
          if(!sourceDirectory){
            allWarnings.push(resolved.warning);
            skipItem(upstreamSkill.name,'not-found','This Skill could not be located upstream.',
              'Review the stored upstream Skill path and check for updates again.');
            if(!opts.check)skipped++;
            continue;
          }
          const comparison=materialSourceDiff(governedSkill.dir,sourceDirectory,upstreamSkill.name);
          const direction=updateDirection(governedSkill,sourceDirectory,comparison,cloneDirectory,ref);
          const left=['local-changes','replaces-local-changes'].includes(direction.state);
          const source={origin:'github',originUrl:upstreamSkill.origin_url,originRef:ref,gitDir:cloneDirectory,sourceRoot:cloneDirectory,branch};
          const {scanned}=prepareUpdatePreview(governedSkill,sourceDirectory,source,opts,comparison,rs),review=updateReview(scanned,{...opts,batch:true});
          allWarnings.push(...review.warnings);
          if(!opts.json)for(const line of review.lines)console.log(line);
          const installed=installationsBySkill.get(upstreamSkill.name)?.perHarness||{};
          const planned=comparison.changed&&!left
            ?resyncBackupPlans(governedSkill,installed,opts.noSync||!!offBundleMember(governedSkill,rs)):[];
          // An agent copy holding an edit is never replaced by a batch refresh (plan 0.1.1, same rule as local changes).
          const editedCopies=planned.length
            ?agentCopies(governedSkill).filter(copy=>copy.edited&&planned.some(plan=>plan.target===copy.id)):[];
          const resyncBackups=editedCopies.length?[]:planned;
          const resyncRef=resyncReference(upstreamSkill.name,syncDestinationIdentities(upstreamSkill.name,resyncBackups.map(backup=>backup.target)));
          checkedPlan.push({type:'check-update',target:upstreamSkill.name,...scanFields(scanned),source:repositoryUrl,
            from_version:upstreamSkill.version,changed:comparison.changed&&!left&&!editedCopies.length,
            direction:direction.state,upstream_changed:direction.upstream_changed,local_changes:direction.local_changes,
            added_files:comparison.diff.added.length,changed_files:comparison.effectiveChanged.length,
            removed_files:comparison.diff.removed.length,resync_backups:resyncBackups});
          const identity={name:upstreamSkill.name,workspace:updateTreeHash(governedSkill.dir,rs),source:sourceBytesDigest(sourceDirectory),ref,branch:branch??null,resyncRef};
          identities.push(identity);
          // Same dirty-state guard as the apply path, so the check never offers a plan that cannot run.
          const dirty=comparison.changed&&direction.state!=='local-changes'&&!opts.force?dirtyWorkspaceFiles(governedSkill.dir):[];
          // Never an update: local changes stay; a Skill whose upstream also changed is named with its own command.
          const leaveOut=(message,hint,code=direction.state)=>{
            skipItem(upstreamSkill.name,code,message,hint);
            allWarnings.push({type:code,skill:upstreamSkill.name,message});
            if(!opts.check)skipped++;
          };
          if(direction.state==='local-changes')leaveOut(localChangesLine(upstreamSkill.name,comparison),'No action is needed.');
          else if(review.errors.length){
            failItem(upstreamSkill.name,'scan-high','High findings blocked the upstream update.',
              review.errors[0].hint);
          }else if(dirty.length){
            failItem(upstreamSkill.name,'uncommitted-changes','This Skill has uncommitted changes in the workspace.',
              dirtyRefusalLine(governedSkill.relDir,dirty));
          }else if(left){
            leaveOut('The upstream changed and the workspace has local changes; left out so this batch does not replace them.',
              `Look at it: pitbox update ${upstreamSkill.name}`);
          }else if(editedCopies.length){
            leaveOut(`The installed copy in ${editedCopies.map(copy=>copy.id).join(', ')} holds an edit that this refresh would `+
              'replace; left out.',`Keep it: ${editedCopies.map(copy=>copy.command).join(' or ')}; or replace it: `+
              `pitbox update ${upstreamSkill.name}`,'edited-copy');
          }else{
            setItem(upstreamSkill.name,'succeeded');
            prepared.push({name:upstreamSkill.name,sourceDirectory,source,resyncRef,identity,changed:comparison.changed,scanned,resyncBackups});
          }
          if(direction.state==='unknown')allWarnings.push({type:'local-changes-unknown',
            message:`${unknownDirectionLine(upstreamSkill.name)} `+
            'Applying replaces the workspace content; the backup and its restore step are printed.'});
          if(!opts.json&&comparison.changed&&!left&&!editedCopies.length){
            const {diff:files,effectiveChanged}=comparison;
            console.log(`  CHANGE ${upstreamSkill.name} (+${files.added.length} ~${effectiveChanged.length} -${files.removed.length})`);
          }
        }catch(error){
          if(error.code==='scan-limit'){
            skipItem(upstreamSkill.name,'scan-limit','The upstream Skill exceeds a scan limit.',
              'Reduce the upstream source size or depth and check for updates again.');
          }else failItem(upstreamSkill.name,'update-failed','Pitbox could not check this Skill for an update.',
            'Review the workspace Skill and its upstream source, then check for updates again.');
          if(!opts.check)skipped++;
        }
      }
    }
    if(checkedPlan.some(item=>item.changed))checkedPlan.push(...projectionPlan);
    const planRef=planReference('update --all',{scope:withOrigin,identities,plan:checkedPlan,items:itemResults().map(item=>[item.skill,item.status,item.error?.code]),options:{force:!!opts.force,noSync:!!opts.noSync,bump:opts.bump||null,strict:scanStrict(opts),allowFindings:opts.allowFindings||null}});
    if(opts.check||!opts.yes){
      const preview={command:'update --all',plan:checkedPlan,errors,warnings:allWarnings,data:{repos:[...repos.keys()],...scopeData,checked:identities.length,plan_ref:planRef,items:itemResults()}};
      const local=itemResults().filter(item=>item.error?.code==='local-changes');
      const eligible=prepared.filter(item=>item.changed).length,unchanged=prepared.length-eligible+local.length;
      const blocked=itemResults().filter(item=>item.error&&!['empty','local-changes'].includes(item.error.code));
      const refreshes=prepared.flatMap(item=>item.resyncBackups);
      const agents=[...new Set(refreshes.map(copy=>copy.target))].sort();
      const refreshLine=opts.noSync?noRefresh:
        `Refresh: ${refreshes.length} installed ${refreshes.length===1?'copy':'copies'}${agents.length?' across '+agents.join(', '):'.'}`;
      const apply=eligible&&previewCommand({apply:true});
      report(opts,preview,[
        `PLAN update --all: Checked ${identities.length} of ${withOrigin.length} Skills. ${eligible} updates ready, ${unchanged} unchanged, ${blocked.length} need attention.`,
        ...local.map(item=>item.error.message),
        ...blocked.map(item=>`${item.skill}: ${item.error.message}${LEFT_OUT.includes(item.error.code)?` ${item.error.hint}`:''}`),
        ...new Set(allWarnings.filter(warning=>!['scan-finding',...LEFT_OUT].includes(warning.type))
          .map(warning=>`WARN ${warning.message}`)),
        refreshLine,
        ...inboxLines,
        ...(apply?[`Next: ${apply} --yes --expect ${planRef}`]:[])
      ]);
      if(errors.length)process.exitCode=1;
      return;
    }
    checkPlanReference({...opts,yes:true},planRef);
    const resyncItems=[],restoreBy=new Map();
    const planned=prepared.filter(item=>item.changed).map(item=>item.name);
    beginOperation('update --all','Update Skills',planned.length,{...opts,operationItems:planned,operationInstallations:[]});
    // Record unchanged scans before any update can replace files in an overlapping bundle.
    const applyOrder=prepared.toSorted((a,b)=>Number(a.changed)-Number(b.changed));
    let processed=0;
    for(const {name,sourceDirectory,source,resyncRef,identity,changed,scanned} of applyOrder){
      if(operationShouldStop()){
        for(const item of planned.slice(processed))setItem(item,'not-run');
        break;
      }
      if(changed)operationStep(name);
      const previouslyUpdated=updated;
      const previousResyncCount=resyncItems.length;
      const restoreSink=[];restoreBy.set(name,restoreSink);
      try{
        if(!changed){
          recordScans([scanned]);
          skipItem(name,'empty','This Skill already matches the reviewed source.','No action is needed. Check again when the upstream Skill changes.');
          allWarnings.push({type:'unchanged',message:`${name} already up to date`});
          skipped++;
          continue;
        }
        const outcome=await updateCommand(name,{...opts,expect:undefined,sourceOverride:{...source,workDir:sourceDirectory,src:source.originUrl,resolved:true},yes:true,silent:!!opts.json,batch:true,expectedResyncRef:resyncRef,expectedBatchIdentity:identity,warningSink:allWarnings,backupSink:backups,resyncSink:resyncItems,restoreSink});
        if(outcome==='updated'){updated++;actions.push({type:'update',target:name,result:'updated'});}
        else{
          skipped++;
          skipItem(name,'empty','This Skill already matches the reviewed source.','No action is needed. Check again when the upstream Skill changes.');
          if(outcome==='unchanged')allWarnings.push({type:'unchanged',message:`${name} already up to date`});
        }
      }catch(error){
        const stale=error.code==='plan-stale';
        failItem(name,stale?'plan-stale':'update-failed',stale?'The reviewed Skill changed before the update.':'Pitbox could not finish updating this Skill.',
          'Check the current state and preview the update again.');
        skipped++;
      }
      if(changed){
        processed++;
        const completed=resyncItems.slice(previousResyncCount).filter(item=>item.status==='succeeded').map(({skill,target})=>({skill,target}));
        operationStep(name,1,updated>previouslyUpdated?[name]:[],undefined,{completed,remaining:[]});
      }
    }
    errors.push(...resyncItems.filter(item=>item.error).map(item=>item.error));
    operationErrors(errors);
    const cancelled=operationCancelConsumed();
    // Each item names the backups taken before its folder and its agent copies were replaced (plan 0.1.1 statement 1).
    const results=itemResults().map(item=>item&&restoreBy.get(item.skill)?.length?{...item,restore:restoreBy.get(item.skill)}:item);
    operationSkipped(results.filter(item=>item?.status==='skipped').map(item=>item.skill));
    const result=envelope({command:'update --all',actions,errors,warnings:allWarnings,ok:!cancelled,data:{repos:[...repos.keys()],...scopeData,updated,skipped,backups,plan_ref:planRef,items:[...results,...resyncItems],...(cancelled&&{cancelled:true})}});
    if(cancelled&&!errors.length)operationCancelledExit();
    else if(errors.length)process.exitCode=1;
    if(opts.json){emit(result);return;}
    console.log((cancelled?'\nCANCELLED':'\nPASS')+' update --all: '+updated+' updated, '+skipped+' skipped/unchanged, '+errors.length+' error(s)');
    if(errors.length){for(const e of errors)console.log('  ERROR '+e.code+': '+e.message);}
    for(const item of results.filter(item=>LEFT_OUT.includes(item?.error?.code))){
      console.log(item.error.code==='local-changes'?item.error.message:`${item.skill}: ${item.error.message} ${item.error.hint}`);
    }
    for(const line of inboxLines)console.log(line);
    for(const step of [...restoreBy.values()].flat())console.log(restoreLine(step));
  }finally{
    for(const cloneDirectory of clones){
      try{removePath(cloneDirectory,{recursive:true,force:true});}
      catch(error){if(!opts.json)console.error(`WARN temporary clone cleanup failed: ${error.message}`);}
    }
    try{fs.rmdirSync(tempRoot);}catch(error){if(!['ENOENT','ENOTEMPTY','EEXIST'].includes(error.code)&&!opts.json)console.error(`WARN temporary root cleanup failed: ${error.message}`);}
  }
}
function findSkillInClone(cloneDir,name){
  if(fs.existsSync(path.join(cloneDir,'SKILL.md'))&&extractSkillName(cloneDir)===name)return cloneDir;
  const patterns=[path.join(cloneDir,'skills',name),path.join(cloneDir,name),path.join(cloneDir,'src','skills',name)];
  for(const p of patterns){if(fs.existsSync(path.join(p,'SKILL.md')))return p;}
  try{
    for(const e of fs.readdirSync(cloneDir,{withFileTypes:true})){
      if(!e.isDirectory())continue;
      const sub=path.join(cloneDir,e.name);
      const t1=path.join(sub,name,'SKILL.md');
      if(fs.existsSync(t1))return path.join(sub,name);
      try{for(const e2 of fs.readdirSync(sub,{withFileTypes:true})){if(!e2.isDirectory())continue;const t2=path.join(sub,e2.name,name,'SKILL.md');if(fs.existsSync(t2))return path.join(sub,e2.name,name);}}catch{}
    }
  }catch{}
  return null;
}
function resolveGithubUnit(cloneDir,record){
  const name=record.manifest.name,prov=record.manifest.provenance_meta||{};
  const repair={type:'source-mapping-required',message:`${name}: upstream identity cannot be resolved safely. Set the exact source folder with pitbox provenance set ${name} --url "https://github.com/<owner>/<repo>/tree/<branch>/<skill-folder>" --yes, then run pitbox update --all --check again.`};
  const normalized=normalizeInput(prov.origin_url);
  let relative=prov.upstream_path;
  if(relative===undefined&&normalized.kind==='github')relative=normalized.subPath||undefined;
  if(relative===undefined){
    const ledger=normalizeInput(newestLedgerEntry(name)?.source_path);
    if(ledger.kind==='github'&&ledger.url===normalized.url&&ledger.subPath)relative=ledger.subPath;
  }
  if(relative!==undefined){
    if(typeof relative!=='string'||!relative||relative!=='.'&&relative.split('/').some(part=>!part||part==='.'||part==='..'||/[\\:\0]/.test(part)))return {warning:repair};
    const dir=path.resolve(cloneDir,relative);
    if(!fs.statSync(path.join(dir,'SKILL.md'),{throwIfNoEntry:false})?.isFile())return {warning:{type:'skill-not-in-source',message:`${name}: recorded upstream folder ${relative} is missing. ${repair.message}`}};
    const realRoot=fs.realpathSync(cloneDir),realDir=fs.realpathSync(dir);
    if(realDir!==realRoot&&!realDir.startsWith(realRoot+path.sep))return {warning:repair};
    if(prov.upstream_name&&extractSkillName(dir)!==prov.upstream_name)return {warning:repair};
    return {dir};
  }
  const dir=findSkillInClone(cloneDir,prov.upstream_name||name);
  if(dir&&extractSkillName(dir)===(prov.upstream_name||name))return {dir};
  return {warning:repair};
}
export async function updateCommand(name,opts){
  scanStrict(opts);
  validateFindingsException(opts);
  if(opts.allowFindings!==undefined&&!opts.batch&&!opts.check&&(opts.yes||yes)&&!opts.expect){
    const error=batchError('plan-stale','A findings exception requires a reviewed plan.',
      'Run the update with --check --json and the same reason, then apply with --yes --expect.');
    throw Object.assign(new Error(error.message),error);
  }
  const log=opts.silent||opts.json?()=>{}:console.log;
  if(!name)fail('Usage: pitbox update <name> [--from <target id|zip|dir|github-url>] [--check] [--force] '
    +'[--bump patch|minor|major] [--no-sync]');
  if(opts.restoreSnapshot||opts['restore-snapshot']){
    await restoreSnapshotCommand(name,{...opts,yes:opts.yes||yes,force:opts.force});
    return;
  }
  const rs=records();
  const rec=findRecordByName(name,rs);
  if(!rec){
    const all=rs.map(r=>r.manifest?.name).filter(Boolean);
    const close=findNearCollisions(name,all);
    fail(`skill not found: ${name}${close.length?`. Did you mean: ${close.join(', ')}?`:'.'} For a new Skill, the usage is: pitbox ingest-from <source>`);
  }
  const v0=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(v0,opts.json);
  const oldVersion=String(rec.manifest.version);
  const copies=opts.from||opts.batch?[]:agentCopies(rec),kept=copies.filter(copy=>copy.edited);
  // Two agent copies with different edits: the owner picks one first; no update guesses between them.
  if(new Set(kept.map(hint=>hint.sha)).size>1){
    throw Object.assign(new Error(`Agent copies of ${name} hold different edits: `+
      kept.map(hint=>`${hint.id||'other folder'}: ${hint.dir}`).join('; ')+'.'),{code:'divergent-copies',exitCode:1,
    hint:`Compare each (${kept.map(hint=>`pitbox diff ${name} ${hint.id?`--target ${hint.id}`:`--path "${hint.dir}"`}`).join(', ')}), `+
      'then keep one (each command previews first): '+
      `${kept.map(hint=>hint.command).join(' or ')}.`});
  }
  const source=opts.sourceOverride||detectUpdateSource(name,opts,rec);
  if(!source){
    const copies=kept.map(hint=>`${hint.dir} holds a different edit`).join('; ');
    throw Object.assign(new Error(`no update source found for ${name}: no recorded upstream is available.${copies?` ${copies}.`:''}`),{
      code:'no-update-source',exitCode:1,
      hint:kept.length?`Keep one copy (each command previews first): ${kept.map(hint=>hint.command).join(' or ')}.`
        :'Pass --from <target id|zip|dir|github-url>.'
    });
  }
  try{
    let matched;
    if(source.origin==='github'&&!opts.from&&!source.resolved){
      const normalized=normalizeInput(source.originUrl);
      const cloneRoot=normalized.subPath?source.cleanupDir:source.workDir;
      const resolved=resolveGithubUnit(cloneRoot,rec);
      if(!resolved.dir)fail(resolved.warning.message);
      matched={unit:{dir:resolved.dir,name,isRoot:true}};
    }else matched=source.resolved?{unit:{dir:source.workDir,name,isRoot:true}}:matchUpdateUnit(name,source.workDir);
    if(!matched.unit){
      const names=matched.units.flatMap(u=>unitNames(u));
      if(matched.near?.length&&opts.check){
        log(`NOTE: source contains near-collision names: ${matched.near.join(', ')}`);
      }
      fail(`no unit matching "${name}" in source. Source contains: ${[...new Set(names)].join(', ')||'(none)'}. Check whether this is a new skill; use ingest-from instead.`);
    }
    let unit=matched.unit;
    let unitDir=unit.dir;
    let isMemberOnly=false;
    if(unit.isMember){
      const bundleRoot=findBundleRootOf(rec,rs);
      const srcHasRoot=fs.existsSync(path.join(source.workDir,'SKILL.md'))&&fs.existsSync(path.join(source.workDir,'skill.yaml'));
      if(srcHasRoot&&bundleRoot&&extractSkillName(source.workDir)===bundleRoot.manifest.name){
        unit={...unit,dir:source.workDir,isMember:false};
        unitDir=source.workDir;
       log('NOTE: whole-bundle update (member escalated to bundle root)');
      }else{
        isMemberOnly=true;
         log(`NOTE: member-only update of ${name} (source has no bundle root)`);
      }
    }
    const comparison=materialSourceDiff(rec.dir,unitDir,source.origin==='github'?name:undefined);
    const {diff,effectiveChanged,changed}=comparison;
    const direction=opts.from||source.harness?null:updateDirection(rec,unitDir,comparison,source.gitDir,source.originRef);
    if(opts.batch&&['local-changes','replaces-local-changes'].includes(direction?.state)){
      throw Object.assign(new Error('The reviewed Skill changed before the update.'),{code:'plan-stale'});
    }
    const olderWarnings=copies.filter(copy=>!copy.edited).map(copy=>olderCopyWarning(name,copy,false,syncRuns(direction)));
    const keptWarnings=kept.map(hint=>({type:'kept-edit-available',message:`${hint.dir} holds a different edit. `+
      `This update compares against the upstream; to keep that edit instead: ${hint.command}.`}));
    if(direction?.state==='local-changes'){
      const message=localChangesLine(name,comparison);
      report(opts,{command:'update',warnings:[{type:'local-changes',message},...keptWarnings,...olderWarnings],
        data:{skill:name,changed:false,version:oldVersion,...direction,files:changedFiles(comparison)}},
      [`PASS update ${message}`,...[...keptWarnings,...olderWarnings].map(warning=>`NOTE ${warning.message}`)]);
      return 'local-changes';
    }
    const dirtyLine=changed&&!opts.force?dirtyRefusalLine(rec.relDir,dirtyWorkspaceFiles(rec.dir)):'';
    if(dirtyLine&&!opts.check&&(opts.yes||yes||opts.batch))fail(dirtyLine);
    const {scanned,newVersion,proposedClass,mirrorOnly,oldProv,previousMembers,nextManifest,provenanceFor}=prepareUpdatePreview(rec,unitDir,source,opts,comparison,rs);
    const active=rec.manifest.lifecycle==='active';
    const review=updateReview(scanned,opts,{active});
    if(opts.warningSink)opts.warningSink.push(...review.warnings);
    const scanPlan={type:'update',target:name,...scanFields(scanned)};
    if(opts.batch)requireUpdateReview(review);
    if(updateBlocked('update',opts,review,[scanPlan]))return 'blocked';
    const workspaceHash=updateTreeHash(rec.dir,rs);
     if(!changed){
       const planRef=updatePlanReference(workspaceHash,source,unitDir,[scanPlan],opts);
       checkPlanReference({...opts,yes:opts.yes||yes||opts.expect!==undefined},planRef);
       if(source.harness&&(opts.yes||yes)&&!opts.check&&!opts.expect)fail('Harness-copy replacement requires --expect <plan_ref>; preview again.');
       if((opts.yes||yes)&&!opts.check){
         if(review.errors.length)throw Object.assign(new Error(review.errors.map(error=>error.message).join('; ')),{code:'scan-high'});
         recordScans([scanned]);
       }
       const message=`PASS update ${name}: no changes (source identical up to mirror fields, ${comparison.sourceFiles} file(s)). Version unchanged (${oldVersion}).${mirrorOnly?' (SKILL.md differs only in registry-managed mirror fields)':''}`;
       const preview={command:'update',plan:[scanPlan],warnings:[...review.warnings,...keptWarnings,...olderWarnings],
         data:{skill:name,changed:false,version:oldVersion,plan_ref:planRef,...direction}};
       if(opts.batch)log(message);
       else report(opts,preview,textPlanLines(preview,[...review.lines,message],{applied:opts.yes||yes}));
       return 'unchanged';
     }
     const installations=scanHarnessInstallations().get(name)?.perHarness||{};
     const off=offBundleMember(rec,rs);
     const syncedTargets=Object.entries(off?{}:installations).filter(([target,entry])=>rec.manifest.targets?.includes(target)&&!isUnusableInstall(entry.kind)).map(([target])=>target);
     const legacyTargets=Object.keys(installations).filter(isLegacyInstallId);
     const workspaceWarning=harnessUpdateWarning(rec,source);
     const directionLine=direction?.state==='replaces-local-changes'?replacesLocalLine(name,comparison)
       :direction?.state==='unknown'?unknownDirectionLine(name):null;
     // An edited agent copy that the re-sync would replace is said first, like replaced local changes.
     const refreshed=new Set(resyncBackupPlans(rec,installations,opts.noSync||!!off).map(backup=>backup.target));
     const replacedEdits=kept.filter(copy=>refreshed.has(copy.id));
     const directionWarnings=[...replacedEdits.map(copy=>({type:'replaces-edited-copy',message:'This update replaces an edited '+
       `installed copy: ${copy.id} (${copy.dir}). Keep it first: ${copy.command}; otherwise its backup and restore step are printed.`,
       ...(copy.id?{review_command:`pitbox diff ${name} --target ${copy.id}`}:{})})),
     ...directionLine?[{type:direction.state==='unknown'?'local-changes-unknown':'replaces-local-changes',
       message:`${directionLine} Applying replaces the workspace content; the backup and its restore step are printed.`}]:[]];
     const otherCopies=[...keptWarnings.filter((_,index)=>!refreshed.has(kept[index].id)),
       ...copies.filter(copy=>!copy.edited).map(copy=>olderCopyWarning(name,copy,refreshed.has(copy.id),syncRuns(direction)))];
     const updateWarnings=[...directionWarnings,...review.warnings,...(workspaceWarning?[workspaceWarning]:[]),...otherCopies];
     if(dirtyLine)updateWarnings.push({type:'dirty-workspace',message:dirtyLine});
     if(workspaceWarning){
       if(opts.warningSink)opts.warningSink.push(workspaceWarning);
     }
     const warn=(type,message,details)=>{
       const warning={type,message,...details};updateWarnings.push(warning);
       if(opts.warningSink)opts.warningSink.push(warning);
       if(!opts.json)console.error('WARN '+(warning.code?warning.code+': ':'')+message+(warning.hint?' '+warning.hint:''));
     };
     if(!source.harness&&(oldProv.origin!==source.origin||String(oldProv.origin_url||'')!==String(source.originUrl||''))&&
       !sameLocalOrigin(oldProv,source)){
       const previousUrl=sanitizeOriginUrl(oldProv.origin_url);
       warn('source-tracking-change',`Source tracking changes from ${previousUrl||oldProv.origin||'unknown'} to ${source.originUrl||source.origin}.`);
     }
     if(off)warn('off-skill','This update for '+name+' stays local because '+off.manifest.name+' is Off.',{
       code:'off-skill',skill:name,hint:'To roll out the update, review pitbox activate '+off.manifest.name+', then preview pitbox sync '+name+'.'
     });
     // Another agent's different edit is replaced by the kept one after its backup; say so before the apply.
     if(source.harness&&!opts.noSync&&!off){
       const kept=probeInstalledCopy({realpath:source.workDir},{withHash:true}).sha;
       // Only an edited copy is offered to keep instead; an older or untouched one is just refreshed.
       for(const copy of agentCopies(rec)){
         if(directoryIdentity(copy.dir)===directoryIdentity(source.workDir)||copy.sha===kept)continue;
         if(!copy.edited){const older=olderCopyWarning(name,copy,true);warn(older.type,older.message);continue;}
         const id=copy.id;
         const replaced=`the re-sync replaces it with the kept version after a backup.`;
         warn('other-copy-replaced',`${id||'Another agent folder'} holds a different edit (${copy.dir}); ${replaced}`,
           {hint:`To keep that edit instead, preview pitbox update ${name} --from ${id||`"${copy.dir}"`}.`,
             ...(id?{review_command:`pitbox diff ${name} --target ${id}`}:{})});
       }
     }
     const updatePlan={...scanPlan,from_version:oldVersion,to_version:newVersion,source:source.src||source.originUrl,
       files:{added:diff.added,changed:effectiveChanged,removed:diff.removed},
       added_files:diff.added.length,changed_files:effectiveChanged.length,removed_files:diff.removed.length,
       skill_md_diff:redact(skillTextDiff(rec.dir,unitDir)),
       resync_targets:opts.noSync?[]:syncedTargets,
       resync_backups:resyncBackupPlans(rec,installations,opts.noSync||!!off),legacy_targets:legacyTargets,
       ...(direction?{direction:direction.state}:{})};
     const plannedWrites=[{...updatePlan,diff:updatePlan.files},...projectionPlan];
     const currentResyncRef=()=>{
       const current=scanHarnessInstallations().get(name)?.perHarness||{};
       const targets=resyncBackupPlans(rec,current,opts.noSync||!!off).map(backup=>backup.target);
       return resyncReference(name,syncDestinationIdentities(name,targets));
     };
     const expectedDestinations=syncDestinationIdentities(name,updatePlan.resync_backups.map(backup=>backup.target));
     const resyncRef=resyncReference(name,expectedDestinations);
     const planRef=updatePlanReference(workspaceHash,source,unitDir,plannedWrites,opts,resyncRef);
     checkPlanReference({...opts,yes:opts.yes||yes||opts.expect!==undefined},planRef);
     const preview={command:'update',plan:plannedWrites,warnings:updateWarnings,
       data:{skill:name,changed:true,plan_ref:planRef,...direction}};
     // A replacement of local changes or of an edited copy, or an unknown direction, is the first thing the preview says.
     const lines=[...directionWarnings.map(warning=>`WARN ${warning.message}`),...directionWarnings.length?[`PLAN update: ${name}`]:[],
       ...[...new Set(updateWarnings.map(warning=>warning.review_command).filter(Boolean))].map(command=>`Compare with ${command}`),
       ...review.lines,
       `Version: ${oldVersion} -> ${newVersion} (class: ${proposedClass})`,
       `source: ${source.origin} ${source.src||source.originUrl}`,...updatePlan.skill_md_diff,
       ...updatePlan.resync_backups.map(backup=>'Backup: '+(backup.backup_dir||backup.backup_note)),
       `Re-sync after update: ${updatePlan.resync_targets.join(', ')||'(none)'}${legacyTargets.length?`; legacy copies require review: ${legacyTargets.join(', ')}`:''}`];
     if(opts.check){
       if(!opts.batch)report(opts,preview,textPlanLines(preview,lines));
       return 'checked';
     }
     if(!opts.batch&&await previewOrConfirm(opts,preview,`Apply update ${name} ${oldVersion} -> ${newVersion}?${review.question}`,lines)!=='apply')return 'checked';
     if(dirtyLine)fail(dirtyLine);
     if(source.harness&&!opts.expect&&!opts.batch)requireExpect(opts,preview,'Harness-copy replacement');
     if((direction?.state==='replaces-local-changes'||replacedEdits.length)&&!opts.expect&&!opts.batch){
       requireExpect(opts,preview,'Replacing local changes');
     }
    // Conflict questions (Q1-Q7; non-TTY/--yes => recommended + logged)
      let shouldSync=!opts.noSync;
     if(legacyTargets.length)warn('legacy-copy',`${name} has legacy copies in ${legacyTargets.join(', ')}; review them manually after updating`);
     const invalidTargets=Object.entries(installations).filter(([,entry])=>isUnusableInstall(entry.kind)).map(([target])=>target);
     if(invalidTargets.length)warn('invalid-install',`${name} has broken or incomplete copies in ${invalidTargets.join(', ')}; they will not be refreshed`);
    const originMatch=String(rec.manifest.provenance_meta?.origin_url||'')===String(source.originUrl||'')||rec.manifest.provenance_meta?.origin===source.origin;
    if(!originMatch&&!isMemberOnly){
       const rec1=await askUpdateQuestion('Update source differs from recorded provenance. How should this skill be handled?', [{value:'update anyway',label:`Update ${name} in place (keep history)`},{value:'stage as new',label:'Stop and ingest as a new skill'}],'update anyway',opts.silent||opts.json);
      if(rec1!=='update anyway')fail('aborted: use ingest-from to stage as NEW');
    }
    if(syncedTargets&&syncedTargets.length&&diff.removed.length){
       const decision=await askUpdateQuestion(`Removed files affect copies in ${syncedTargets.join(', ')}. Refresh these copies?`,[{value:'re-sync after update',label:'Refresh installed copies after update'},{value:'leave copies',label:'Leave installed copies for manual review'}],'re-sync after update',opts.silent||opts.json);
       if(decision==='leave copies')shouldSync=false;
    }
    if(isMemberOnly){
       const decision=await askUpdateQuestion('Only a bundle member changed. Continue?', [{value:'update member only',label:'Update member and bump its bundle root'},{value:'abort',label:'Stop without changing the bundle'}],'update member only',opts.silent||opts.json);
       if(decision==='abort')fail('Member update cancelled before snapshot.');
    }
     const confirmedResyncRef=currentResyncRef();
     checkPlanReference({...opts,yes:true,expect:planRef},updatePlanReference(updateTreeHash(rec.dir,rs),source,unitDir,plannedWrites,opts,confirmedResyncRef));
     checkPlanReference({...opts,yes:true,expect:opts.expectedResyncRef??resyncRef},confirmedResyncRef);
     // Build candidate (the preview scanned these exact normalized bytes)
     const candidate=buildUpdateCandidate(unitDir,nextManifest(newVersion),provenanceFor,previousMembers);
    const workspaceLock=actionLock();
    try{
      validateUnitFrontmatter(candidate,{requireDescription:false});
      const candRec=recordForDir(path.dirname(candidate),candidate);
      if(!candRec.manifest)fail('candidate manifest invalid');
      if(String(candRec.manifest.name)!==name)fail(`candidate name mismatch: ${candRec.manifest.name} != ${name}`);
      const fmName=parseFrontmatterLoose(readBoundedFile(path.join(candidate,'SKILL.md'),'utf8')).name;
      if(fmName!==name)fail(`candidate SKILL.md name mirror mismatch: ${fmName}`);
      if(!/^\d+\.\d+\.\d+/.test(String(candRec.manifest.version)))fail(`candidate SemVer invalid: ${candRec.manifest.version}`);
      const scannedCandidate=inspectUnit({dir:candidate,name});
      requireUpdateReview(updateReview(scannedCandidate,opts,{active}));
      // SWAP (in place, junction-safe)
      assertManifestCurrent(rec);
      const currentWorkspaceHash=updateTreeHash(rec.dir,records()),currentDestinationsRef=currentResyncRef();
      checkPlanReference({...opts,yes:true,expect:opts.expectedResyncRef??resyncRef},currentDestinationsRef);
      checkPlanReference({...opts,yes:true,expect:planRef},updatePlanReference(currentWorkspaceHash,source,unitDir,plannedWrites,opts,currentDestinationsRef));
      const reviewed=opts.expectedBatchIdentity;
      if(reviewed&&(reviewed.workspace!==currentWorkspaceHash||reviewed.source!==sourceBytesDigest(unitDir)||reviewed.ref!==source.originRef)){
        throw Object.assign(new Error('The reviewed Skill changed before the update.'),{
          code:'plan-stale',hint:'Check the current state and preview the update again.'
        });
      }
      const currentDirtyLine=opts.force?'':dirtyRefusalLine(rec.relDir,dirtyWorkspaceFiles(rec.dir));
      if(currentDirtyLine)fail(currentDirtyLine);
      const snapPath=snapshotUnit(rec,name,oldVersion);
      log(`PASS snapshot: ${relPosix(snapPath)}`);
      const saved=saveWorkspaceBackup(rec,name);
      // An outer confirmation of High findings (--allow-findings, checked at the router) covers these bytes: it is
      // recorded like an approved proposal, so the re-sync of the same run installs exactly them (plan 0.1.1 D1).
      const approvals=updateApprovals(scannedCandidate,opts,planRef);
      swapTree(candidate,rec.dir);
      const v=validateWorkspace(root,records());
      if(v.errors.length){
        console.error('UPDATE FAILED validate; rolling back...');
        swapTree(snapPath,rec.dir);
        if(!opts.json)printV(v);
        fail('update rolled back from snapshot (validate errors)',1);
      }
      opsAppend({command:'update',skill:name,harnesses:syncedTargets||[],result:0,actor:resolveActor({upstream:source.origin}),...(opts.allowFindings?{allow_findings:opts.allowFindings}:{})});
      for(const approval of approvals)opsAppend(approval);
      const ingestId=`update-${sanitizeFolder(name)}-${nowHash(`${name}\0${newVersion}\0${source.originUrl}`)}`;
      appendLedger({
        ingest_id:ingestId,
        source_fingerprint:sha256(`${name}\0${newVersion}\0${source.originUrl}\0${source.origin}`),
         source_path:source.src||source.originUrl,
        origin:source.origin,
        status:'updated',
        candidate_name:name,
        candidate_version:newVersion,
        old_version:oldVersion,
        suggested_category:rec.manifest.category,
        created_at:nowIso(),
        updated_at:nowIso(),
        promoted_to:rec.relDir,
        status_reason:`superseded-by:${ingestId}`,
        status_at:nowIso(),
        status_by:'pitbox update',
        snapshot:relPosix(snapPath)
      });
       log(`PASS updated ${name}: ${oldVersion} -> ${newVersion} (${proposedClass}); ledger ${ingestId}`);
      const updatedRec=findRecordByName(name,records());
      syncMirrors(updatedRec);
      recordScans([inspectUnit({dir:updatedRec.dir,name})]);
       log(`PASS metadata synced: ${name}`);
       const resyncBackups=[],resyncItems=[],resyncErrors=[];
       let staleResync;
       if(shouldSync&&rec.manifest.lifecycle==='active'&&syncedTargets.length){
        const vS=validateWorkspace(root,records(),{enforceBaseline:false});
         log(`Re-syncing ${name} to previously-installed harnesses: ${syncedTargets.join(', ')}`);
         try{
           const result=await syncSkillToHarnesses(updatedRec,vS,syncedTargets,{command:'update re-sync',exactTargets:true,jsonMode:!!opts.json,printRestore:false,
             scanOptions:opts,expectedDestinations});
           resyncBackups.push(...(result?.backups||[]).map(backup=>({skill:name,...backup})));
           if(opts.backupSink)opts.backupSink.push(...resyncBackups);
           for(const target of result?.targets||[])resyncItems.push(batchItem({skill:name,target},'succeeded'));
         }
         catch(error){
           if(error.code==='plan-stale')staleResync=error;
           else{
             const diagnostic=batchError(error.code==='scan-high'?'scan-high':'sync-failed',
               error.code==='scan-high'?'The workspace update succeeded. High findings blocked installation for the new bytes.':'The workspace update succeeded. Pitbox could not verify installation.',
               error.hint||'Review the Agent copy and preview sync again.',{skill:name});
             resyncErrors.push(diagnostic);
             for(const {target} of expectedDestinations)resyncItems.push(batchItem({skill:name,target},'failed',diagnostic));
             if(!opts.json)console.error(`${diagnostic.code}: ${diagnostic.message}\nTIP: ${diagnostic.hint}`);
           }
         }
      }else if(rec.manifest.lifecycle!=='active'){
         log(`NOTE lifecycle ${rec.manifest.lifecycle}: harness re-sync skipped (deliberate re-sync via 'pitbox sync ${name}').`);
      }
       log('Building registry baseline...');
      const vR=validateWorkspace(root,records());
       if(vR.errors.length){if(!opts.json)printV(vR);fail(`Workspace invalid after updating ${name}: ${vR.errors.join('; ')}`);}
      const projections=refreshProjections(updateWarnings);
      if(opts.warningSink)opts.warningSink.push(...projections.warnings.filter(warning=>warning.type==='projection-refresh'));
      if(!projections.warnings.some(warning=>warning.type==='projection-refresh'))log('PASS registry built (baseline refreshed)');
       const restore=[...(saved?[saved]:[]),...resyncRestoreSteps(name,resyncBackups)];
       opts.restoreSink?.push(...restore);
       if(!opts.json&&!opts.batch)for(const step of restore)log(restoreLine(step));
       if(staleResync)throw Object.assign(staleResync,{restore});
       opts.resyncSink?.push(...resyncItems);
       if(resyncErrors.length)process.exitCode=1;
       if(!opts.batch)report(opts,{
         command:'update',actions:[{type:'update',target:name,result:'updated'}],errors:resyncErrors,warnings:updateWarnings,
         data:{skill:name,from_version:oldVersion,to_version:newVersion,source:source.originUrl,
           backups:resyncBackups,restore,...(resyncItems.length?{items:resyncItems}:{})}
       },[]);
       return 'updated';
    }finally{
      workspaceLock.release();
      cleanupTempDir(candidate);
    }
  }finally{
    if(source.cleanupDir){cleanupTempDir(source.cleanupDir);if(source.gitDir)cleanupTempDir(source.gitDir);}
  }
}

const trackedUpdateAllCommand=trackOperation(updateAllCommand);
export {trackedUpdateAllCommand as updateAllCommand};
