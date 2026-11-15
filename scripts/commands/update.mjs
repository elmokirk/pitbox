// pitbox update | update --all: refresh governed Skills from their recorded source.
import fs from 'node:fs';
import {assertManifestCurrent,writeManifest as writeWorkspaceManifest} from '../lib/manifest.mjs';
import {resolveActor} from '../lib/actor.mjs';
import {actionLock} from '../lib/cli/core.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import YAML from 'yaml';
import {GIT_BIN,GIT_CLONE_TIMEOUT_MS,checkPlanReference,extractSkillName,fail,isLegacyInstallId,isUnusableInstall,nowIso,opsAppend,parseSkillLoose,planReference,previewOrConfirm,printV,records,report,requireValidWorkspace,root,textPlanLines,yes} from '../lib/cli/core.mjs';
import {hashFile,readBoundedFile,walkFiles} from '../lib/hashing.mjs';
import {MAX_FILES,MAX_DEPTH} from '../lib/skill-scan.mjs';
import {materialSourceDiffFromMaps} from '../lib/source-diff.mjs';
import {findNearCollisions} from '../lib/conflict.mjs';
import {bumpSemVer,compareSemVer,normalizeVersion,parseFrontmatterLoose,sanitizeFolder} from '../lib/naming.mjs';
import {bundleHash,normalizedSkill,readYaml,recordForDir,sha256,syncMirrors,validateWorkspace} from '../lib/workspace.mjs';
import {replaceDirectoryFromCopy} from '../lib/directory-swap.mjs';
import {normalizeInput} from '../lib/input-normalizer.mjs';
import {extractZipSafe} from '../lib/zip.mjs';
import {readIngestLedger} from '../lib/ingest.mjs';
import {directoryIdentity,scanHarnessSkills,scanHarnessInstallations,zoneFolderOf} from '../lib/harness-paths.mjs';
import {backupPlan} from '../lib/target-install.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {projectionPlan,refreshProjections} from './registry.mjs';
import {appendLedger,buildManifest,cleanupTempDir,cloneGithubSource,copyTree,inspectUnit,listMemberDirs,listSkillDirs,manifestTemplate,nowHash,relPosix,stripBomInPlace,unitNames,validateUnitFrontmatter,writeManifest} from './ingest.mjs';
import {syncSkillToHarnesses} from './sync.mjs';
import {divergentHarnessCopies} from './harness.mjs';
import {detectDrift,installedSkillProbe} from '../lib/drift.mjs';
import {recordScans,scanBlocked,scanFields,scanReview,scanStrict} from '../lib/scan-state.mjs';


function fileTreeMap(dir,localName){
  const map=new Map();
  walkFiles(dir,(file,entry)=>{
    if(!entry.isFile())return;
    const key=path.relative(dir,file).replaceAll(path.sep,'/');
    let bytes=key==='SKILL.md'?readBoundedFile(file,null):Buffer.from(hashFile(file),'hex');
    if(key==='SKILL.md'&&localName){
      const parsed=parseSkillLoose(bytes.toString('utf8'));
      if(parsed&&parsed.frontmatter.name!==localName){
        parsed.frontmatter.name=localName;
        bytes=Buffer.from(`---\n${YAML.stringify(parsed.frontmatter,{lineWidth:0})}---\n${parsed.body}`);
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
function prepareUpdatePreview(rec,unitDir,source,opts,comparison){
  const {diff,mdClass,effectiveChanged,changed}=comparison;
  const name=rec.manifest.name,oldVersion=String(rec.manifest.version);
  let cls=mdClass;
  if(diff.added.length||effectiveChanged.some(file=>file!=='SKILL.md'))cls=maxBumpClass(cls,'behavior');
  if(diff.removed.length)cls=maxBumpClass(cls,'removal');
  const mirrorOnly=cls==='mirror-only';
  const oldProv=rec.manifest.provenance_meta||{};
  // An audited copy of this Skill supplies recovered content, not a new upstream.
  const sourceProvenance=source.harness?{}:{
    origin:source.origin,origin_url:source.originUrl,origin_ref:source.originRef||oldProv.origin_ref,
    ...(oldProv.origin&&oldProv.origin!==source.origin?{previous_origin:oldProv.origin}:{})
  };
  const nextManifest=version=>({...rec.manifest,version,provenance_meta:{
    ...oldProv,...sourceProvenance,ingested_at:oldProv.ingested_at||nowIso(),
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
   try{scanned=inspectUnit({dir:buildUpdateCandidate(unitDir,nextManifest(newVersion),oldProv,previewTemp),name,sourceDir:unitDir});}
   finally{cleanupTempDir(previewTemp);}
  }else scanned=inspectUnit({dir:rec.dir,name});
  return {scanned,newVersion,proposedClass,mirrorOnly,oldProv,nextManifest};
}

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
function findBundleRootOf(record,rs){
  if(!record)return null;
  const parts=record.relDir.split('/');
  if(!/^skills\/(active|in-progress|deprecated)$/.test(parts.slice(0,2).join('/')))return null;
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
  catch(error){fs.rmSync(dest,{recursive:true,force:true});throw error;}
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
  const rec=findRecordByName(name,records());
  if(!rec)fail(`Unknown skill: ${name}`);
  if(!opts.force){
    const st=spawnSync(GIT_BIN,['status','--porcelain','--',rec.dir],{cwd:root,encoding:'utf8',shell:false,timeout:10000});
    if((st.stdout||'').trim())fail(`${rec.relDir} has uncommitted changes. Commit or stash your changes first, or pass --force.`);
  }
  const snapshotRel=`private/updates/${sanitizeFolder(name)}/${snap.name}`;
  const snapshotPath=path.join(dir,snap.name);
  const scanned=inspectUnit({dir:snapshotPath,name}),review=scanReview([scanned],opts);
  const restoreRef=()=>planReference('update restore-snapshot',{skill:name,snapshot:snap.name,snapshot_tree:updateTreeHash(snapshotPath),workspace_tree:updateTreeHash(rec.dir)});
  const planRef=restoreRef();
  const next=`Next: pitbox update ${name} --restore-snapshot${opts.force?' --force':''}${opts.strict?' --strict':opts.noStrict?' --no-strict':''} --yes --expect ${planRef}`;
  const preview={command:'update restore-snapshot',plan:[{type:'restore',target:name,detail:snapshotRel,...scanFields(scanned)},...projectionPlan],warnings:review.warnings,data:{snapshot:snap.name,plan_ref:planRef}};
  checkPlanReference({...opts,yes:opts.yes||opts.expect!==undefined},planRef);
  if(scanBlocked('update restore-snapshot',opts,review,preview.plan))return;
  if(opts.yes&&!opts.expect)fail(`Snapshot restore requires --expect <plan_ref>. ${next}`);
  if(await previewOrConfirm(opts,preview,`Restore snapshot?${review.question}`,[`Will restore ${rec.relDir} from snapshot ${snapshotRel}.`,...review.lines,next])!=='apply')return;
  checkPlanReference({yes:true,expect:planRef},restoreRef());
  const workspaceLock=actionLock();
  let restoreCandidate;
  try{
  assertManifestCurrent(rec);
  const currentSnapshot=snapshotUnit(rec,name,String(rec.manifest.version));
  restoreCandidate=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-restore-'));
  copyTree(snapshotPath,restoreCandidate,{rejectSymlinks:true});
  for(const directory of [restoreCandidate,...listMemberDirs(restoreCandidate)]){
    const restored=recordForDir(root,directory);
    writeWorkspaceManifest(restored,restored.manifest);
  }
  assertManifestCurrent(rec);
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
  report(opts,
    {command:'update restore-snapshot',warnings,actions:[{type:'restore',target:name,result:'restored'}],data:{snapshot:snap.name}},
    `PASS restored ${name} from ${snap.name}.`
  );
  }finally{workspaceLock.release();if(restoreCandidate)cleanupTempDir(restoreCandidate);}
}
export function swapTree(srcDir,liveDir){
  if(!srcDir)fail('swapTree: missing source');
  const result=replaceDirectoryFromCopy({source:srcDir,destination:liveDir,stagingRoot:path.join(root,'private','local','swaps'),copy:(source,destination)=>copyTree(source,destination,{rejectSymlinks:true})});
  if(result.cleanupWarning)console.error(`WARN ${result.cleanupWarning}`);
}
function buildUpdateCandidate(srcUnitDir,manifest,oldProv,destBase){
  validateUnitFrontmatter(srcUnitDir,{requireDescription:false});
  const candidate=path.join(destBase||path.join(root,'ingest','raw'),`.update-candidate-${sanitizeFolder(manifest.name)}-${randomUUID()}`);
  try{copyTree(srcUnitDir,candidate,{rejectSymlinks:true});}
  catch(error){fs.rmSync(candidate,{recursive:true,force:true});throw error;}
  stripBomInPlace(candidate);
  const newProv={
    ...oldProv,
    layer:oldProv.layer||'external',
    ingested_at:oldProv.ingested_at,
    updated_at:nowIso(),
    updated_by:manifest.provenance_meta?.updated_by
  };
  writeManifest(candidate,manifest);
  for(const m of listMemberDirs(candidate)){
    const mFm=parseSkillLoose(readBoundedFile(path.join(m,'SKILL.md'),'utf8').replace(/^\uFEFF/,''))?.frontmatter||{};
    const memberName=extractSkillName(m);
    const oldM=oldProv.__memberManifests?.[memberName];
    const memberProv={...newProv,layer:oldM?.layer||newProv.layer,...(newProv.upstream_path?{upstream_name:memberName,upstream_path:path.posix.join(newProv.upstream_path,path.relative(candidate,m).replaceAll(path.sep,'/'))}:{})};
    const mManifest=buildManifest({name:memberName,fm:mFm,cat:manifest.category,prov:memberProv,tpl:manifestTemplate()});
    if(oldM)mManifest.version=oldM.version;
    writeManifest(m,mManifest);
  }
  return candidate;
}
const GITHUB_REPO_URL=/^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/;
const ARCHIVE_FILE=/\.(zip|skill)$/i;
function githubUpdateSource(src,opts,branch){
  const normalized=normalizeInput(src);
  if(normalized.kind!=='github')fail(`Unsupported GitHub URL: ${src}`);
  if(branch)normalized.branch=branch;
  const clone=cloneGithubSource(normalized,!!opts.json);
  return {workDir:clone.workDir,origin:'github',originUrl:src,originRef:clone.ref,cleanupDir:clone.dir,src};
}
function archiveUpdateSource(file){
  const dest=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-update-source-'));
  try{extractZipSafe(file,dest);}catch(e){cleanupTempDir(dest);throw e;}
  return {workDir:dest,origin:'zip',originUrl:null,originRef:'',cleanupDir:dest,src:file};
}
function directoryUpdateSource(dir){
  return {workDir:path.resolve(dir),origin:'directory',originUrl:null,originRef:'',src:dir};
}
// explicit --from
function explicitUpdateSource(src,opts){
  if(GITHUB_REPO_URL.test(src))return githubUpdateSource(src,opts);
  if(/^https?:\/\//.test(src))fail(`Unsupported URL: ${src}. Supported: https://github.com/<owner>/<repo>, zip/.skill file, or local directory.`);
  if(!fs.existsSync(src))fail(`Source not found: ${src}`);
  const st=fs.statSync(src);
  if(st.isFile()){
    if(!ARCHIVE_FILE.test(src))fail(`Unsupported file type: ${src} (expected .zip or .skill)`);
    return archiveUpdateSource(src);
  }
  if(st.isDirectory())return directoryUpdateSource(src);
  fail(`Source is neither a zip/.skill file nor a directory: ${src}`);
}
function newestLedgerEntry(name){
  const stamp=entry=>Date.parse(entry.status_at||entry.updated_at||entry.created_at||'')||0;
  const entries=readIngestLedger(root).entries.filter(entry=>entry.candidate_name===name);
  return entries.reduce((newest,entry)=>(!newest||stamp(entry)>stamp(newest)?entry:newest),null);
}
function detectUpdateSource(name,opts){
  if(opts.from){
    const source=explicitUpdateSource(String(opts.from).trim(),opts);
    if(source.origin!=='directory')return source;
    const rec=findRecordByName(name,records());
    const installed=rec&&scanHarnessSkills().some(copy=>copy.name===name&&directoryIdentity(copy.dir)===directoryIdentity(source.workDir));
    return installed?{...source,origin:'harness-copy',harness:true}:source;
  }
  const rec=findRecordByName(name,records());
  const differing=rec?divergentHarnessCopies(rec):[];
  if(differing.length>1)fail(`Multiple divergent harness copies for ${name}:\n${differing.map(copy=>copy.dir).join('\n')}\nCompare these copies with ${rec.dir}. After review, move unwanted copies out of the harness folders and preview again, or select the reviewed source with pitbox update ${name} --from "<chosen-copy-path>".`);
  if(differing.length)return {workDir:differing[0].dir,origin:'harness-copy',originUrl:null,originRef:'',src:differing[0].dir,harness:true};
  // re-ingest from the newest ledger entry
  const srcPath=newestLedgerEntry(name)?.source_path;
  if(!srcPath)return null;
  if(GITHUB_REPO_URL.test(srcPath)){
    const provenance=rec?.manifest.provenance_meta,recorded=normalizeInput(provenance?.origin_url);
    const url=recorded.kind==='github'&&recorded.url===normalizeInput(srcPath).url?provenance.origin_url:srcPath;
    return githubUpdateSource(url,opts,provenance?.origin_branch);
  }
  if(!fs.existsSync(srcPath))return null;
  const st=fs.statSync(srcPath);
  if(st.isFile()&&ARCHIVE_FILE.test(srcPath))return {...archiveUpdateSource(srcPath),ledger:true};
  if(st.isDirectory())return {...directoryUpdateSource(srcPath),ledger:true};
  return null;
}
function updateTreeHash(dir){
  return sha256(JSON.stringify([...fileTreeMap(dir)].map(([file,bytes])=>[file,sha256(bytes)]).sort(([a],[b])=>a.localeCompare(b))));
}
function newerWorkspaceWarning(rec,source){
  if(!source.harness)return null;
  const installed=readBoundedFile(path.join(source.workDir,'SKILL.md'));
  const probe=installedSkillProbe(installed);
  const drift=detectDrift({installedVersion:probe.version,registryVersion:String(rec.manifest.version)});
  let evidence=drift?.direction==='behind'?'workspace version is newer':null;
  if(!evidence){
    const previous=readYaml(path.join(root,'registry','skills.yaml')).skills?.find(skill=>skill.name===rec.manifest.name);
    if(previous?.content_sha256&&previous.content_sha256!==rec.contentSha256&&bundleHash(source.workDir)===previous.content_sha256)evidence='workspace bundle changed since the last recorded workspace state; the installed bundle matches that state';
  }
  if(!evidence){
    const committed=spawnSync(GIT_BIN,['show',`HEAD:${rec.relDir}/SKILL.md`],{cwd:root,encoding:'utf8',shell:false,timeout:10000,maxBuffer:1024*1024});
    if(committed.status===0&&normalizedSkill(committed.stdout)===normalizedSkill(installed)&&normalizedSkill(rec.skillText)!==normalizedSkill(committed.stdout))evidence='workspace instructions changed since the last commit; the installed instructions match that commit';
  }
  if(evidence)return {type:'workspace-newer',message:`Workspace copy was changed after the harness copy (${evidence}). Review ${rec.dir} against ${source.workDir}; applying replaces workspace content and bumps its version.`};
  return drift?.direction==='ahead'?null:{type:'direction-unknown',message:`Pitbox cannot tell whether ${source.workDir} is newer than ${rec.dir}. Applying replaces the workspace content with the installed copy.`};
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
function updateReview(scanned,opts){
  const review=scanReview([scanned],opts);
  if(opts.batch&&scanned.scan.summary.high){
    if(opts.allowFindings)review.errors=review.errors.filter(error=>error.code!=='scan-high');
    else if(!review.errors.some(error=>error.code==='scan-high'))review.errors.push({code:'scan-high',message:`${scanned.name}: high scan findings block batch update; review and use --allow-findings <reason>.`});
  }
  return review;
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
export async function updateAllCommand(opts){
  if(opts.allowFindings!==undefined&&(!String(opts.allowFindings).trim()||String(opts.allowFindings).length>1000))fail('--allow-findings requires a review reason (1 to 1000 characters)');
  if(opts.yes&&!opts.check&&!opts.expect)fail('Batch update requires --expect <plan_ref> from pitbox update --all --check --json');
  const rs=records();
  const v0=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(v0,opts.json);
  const withOrigin=[];
  for(const r of rs){
    if(!r.manifest||!r.manifest.name)continue;
    if(r.manifest.lifecycle!=='active'&&r.manifest.lifecycle!=='in-progress')continue;
    const url=r.manifest.provenance_meta?.origin_url;
    if(!url||!url.includes('github.com'))continue;
    const normalized=normalizeInput(url);
    if(normalized.kind!=='github')continue;
    const repo=`${normalized.owner}/${normalized.repo}`,branch=r.manifest.provenance_meta?.origin_branch||normalized.branch||null;
    withOrigin.push({name:r.manifest.name,relDir:r.relDir,dir:r.dir,version:String(r.manifest.version),origin_url:url,repo,branch,provenance:r.manifest.provenance_meta,layer:r.manifest.provenance_meta?.layer||'external'});
  }
  if(!withOrigin.length){
    if(opts.json){emit(envelope({command:'update --all',data:{note:'no external GitHub skills found'}}));return;}
    console.log('PASS no external GitHub skills to update.');return;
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
    emit(envelope({command:'update --all',plan,warnings:[{type:'info',message:repos.size+' repo(s), '+withOrigin.length+' skill(s)'}]}));
    return;
  }
  if(!opts.json)console.log('update --all: '+repos.size+' repo(s), '+withOrigin.length+' skill(s)');
  const actions=[];const errors=[];const allWarnings=[];const backups=[];
  const checkedPlan=[],prepared=[],clones=[],identities=[];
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
      const cloneResult=spawnSync(GIT_BIN,['clone','--depth','1',...(branch?['--branch',branch]:[]),'--',repositoryUrl,'.'],{cwd:cloneDirectory,encoding:'utf8',shell:false,timeout:GIT_CLONE_TIMEOUT_MS});
      if((cloneResult.status??1)!==0){
        errors.push({code:'clone-failed',message:`git clone failed for ${repositoryUrl}`});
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
            if(!opts.check)skipped++;
            continue;
          }
          const comparison=materialSourceDiff(governedSkill.dir,sourceDirectory,upstreamSkill.name);
          const source={origin:'github',originUrl:upstreamSkill.origin_url,originRef:ref};
          const {scanned}=prepareUpdatePreview(governedSkill,sourceDirectory,source,opts,comparison),review=updateReview(scanned,{...opts,batch:true});
          allWarnings.push(...review.warnings);errors.push(...review.errors);
          if(!opts.json)for(const line of review.lines)console.log(line);
          checkedPlan.push({type:'check-update',target:upstreamSkill.name,...scanFields(scanned),source:repositoryUrl,from_version:upstreamSkill.version,changed:comparison.changed,added_files:comparison.diff.added.length,changed_files:comparison.effectiveChanged.length,removed_files:comparison.diff.removed.length,resync_backups:comparison.changed?resyncBackupPlans(governedSkill,installationsBySkill.get(upstreamSkill.name)?.perHarness||{},opts.noSync):[]});
          identities.push({name:upstreamSkill.name,workspace:updateTreeHash(governedSkill.dir),source:updateTreeHash(sourceDirectory)});
          prepared.push({name:upstreamSkill.name,sourceDirectory,originUrl:upstreamSkill.origin_url,originRef:ref});
          if(!opts.json)console.log(`  ${comparison.changed?'CHANGE':'SAME  '} ${upstreamSkill.name} (+${comparison.diff.added.length} ~${comparison.effectiveChanged.length} -${comparison.diff.removed.length})`);
        }catch(error){
          errors.push({code:error.code||'update-failed',message:`${upstreamSkill.name}: ${String(error.message||error).slice(0,120)}`});
          if(!opts.check)skipped++;
        }
      }
    }
    if(checkedPlan.some(item=>item.changed))checkedPlan.push(...projectionPlan);
    const planRef=planReference('update --all',{scope:withOrigin,identities,plan:checkedPlan,errors,options:{force:!!opts.force,noSync:!!opts.noSync,bump:opts.bump||null,strict:scanStrict(opts),allowFindings:opts.allowFindings||null}});
    if(opts.check||!opts.yes){
      const preview={command:'update --all',plan:checkedPlan,errors,warnings:allWarnings,data:{repos:[...repos.keys()],total:withOrigin.length,checked:identities.length,plan_ref:planRef}};
      report(opts,preview,textPlanLines(preview,[`Checked ${identities.length} skills; ${errors.length} failures. No workspace updates.`]));
      if(errors.length)process.exitCode=1;
      return;
    }
    if(errors.length){
      report(opts,{command:'update --all',plan:checkedPlan,errors,warnings:allWarnings,data:{plan_ref:planRef,updated:0}},'Batch blocked before any updates; resolve the reported errors and preview again.');
      process.exitCode=1;return;
    }
    checkPlanReference({...opts,yes:true},planRef);
    for(const {name,sourceDirectory,originUrl,originRef} of prepared){
      try{
        const outcome=await updateCommand(name,{...opts,expect:undefined,sourceOverride:{workDir:sourceDirectory,origin:'github',originUrl,originRef,src:originUrl,resolved:true},yes:true,silent:!!opts.json,batch:true,warningSink:allWarnings,backupSink:backups});
        if(outcome==='updated'){updated++;actions.push({type:'update',target:name,result:'updated'});}
        else{skipped++;if(outcome==='unchanged')allWarnings.push({type:'unchanged',message:`${name} already up to date`});}
      }catch(error){errors.push({code:error.code||'update-failed',message:`${name}: ${String(error.message||error).slice(0,120)}`});skipped++;}
    }
    if(opts.json){emit(envelope({command:'update --all',actions,errors,warnings:allWarnings,data:{repos:[...repos.keys()],total:withOrigin.length,updated,skipped,backups,plan_ref:planRef}}));if(errors.length)process.exitCode=1;return;}
    console.log('\nPASS update --all: '+updated+' updated, '+skipped+' skipped/unchanged, '+errors.length+' error(s)');
    if(errors.length){for(const e of errors)console.log('  ERROR '+e.code+': '+e.message);}
    if(errors.length)process.exitCode=1;
  }finally{
    for(const cloneDirectory of clones){
      try{fs.rmSync(cloneDirectory,{recursive:true,force:true});}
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
  if(opts.allowFindings!==undefined&&!opts.batch)fail('--allow-findings on update is only supported with --all');
  const log=opts.silent||opts.json?()=>{}:console.log;
  if(!name)fail('Usage: pitbox update <name> [--from <zip|dir|github-url>] [--check] [--force] [--bump patch|minor|major] [--no-sync]');
  if(opts.restoreSnapshot||opts['restore-snapshot']){
    await restoreSnapshotCommand(name,{...opts,yes:opts.yes||yes,force:opts.force||yes});
    return;
  }
  const rs=records();
  const rec=findRecordByName(name,rs);
  if(!rec){
    const all=rs.map(r=>r.manifest?.name).filter(Boolean);
    const close=findNearCollisions(name,all);
    fail(`skill not found: ${name}${close.length?`. Did you mean: ${close.join(', ')}?`:'.'} For a new skill use: pitbox ingest-from <source>`);
  }
  const v0=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(v0,opts.json);
  const oldVersion=String(rec.manifest.version);
  const source=opts.sourceOverride||detectUpdateSource(name,opts);
  if(!source)fail(`no update source found for ${name}: no harness copy differs and no ledger source_path exists. Pass --from <zip|dir|github-url>.`);
  try{
    const workspaceWarning=newerWorkspaceWarning(rec,source);
    // Local harness recovery is reviewable with an explicit plan; other sources retain the dirty-state guard.
    if(!opts.force&&!source.harness){
      const st=spawnSync(GIT_BIN,['status','--porcelain','--',rec.dir],{cwd:root,encoding:'utf8',shell:false,timeout:10000});
      if((st.stdout||'').trim())fail(`${rec.relDir} has uncommitted changes. Commit or stash your changes first, or pass --force.`);
    }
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
    const {scanned,newVersion,proposedClass,mirrorOnly,oldProv,nextManifest}=prepareUpdatePreview(rec,unitDir,source,opts,comparison);
    const review=updateReview(scanned,opts);
    if(opts.warningSink)opts.warningSink.push(...review.warnings);
    const scanPlan={type:'update',target:name,...scanFields(scanned)};
    if(opts.batch&&review.errors.length)throw Object.assign(new Error(review.errors.map(error=>error.message).join('; ')),{code:'scan-high'});
    if(scanBlocked('update',opts,review,[scanPlan]))return 'blocked';
     if(!changed){
       const planRef=planReference('update',{skill:name,workspace:updateTreeHash(rec.dir),source:updateTreeHash(unitDir),source_path:source.workDir,strict:scanStrict(opts)});
       checkPlanReference({...opts,yes:opts.yes||yes||opts.expect!==undefined},planRef);
       if(source.harness&&(opts.yes||yes)&&!opts.check&&!opts.expect)fail('Harness-copy replacement requires --expect <plan_ref>; preview again.');
       if((opts.yes||yes)&&!opts.check){
         if(review.errors.length)throw Object.assign(new Error(review.errors.map(error=>error.message).join('; ')),{code:'scan-high'});
         recordScans([scanned]);
       }
       const message=`PASS update ${name}: no changes (source identical up to mirror fields, ${comparison.sourceFiles} file(s)). Version unchanged (${oldVersion}).${mirrorOnly?' (SKILL.md differs only in registry-managed mirror fields)':''}`;
       const preview={command:'update',plan:[scanPlan],warnings:review.warnings,data:{skill:name,changed:false,version:oldVersion,plan_ref:planRef}};
       if(opts.batch)log(message);
       else report(opts,preview,textPlanLines(preview,[...review.lines,message],{applied:opts.yes||yes}));
       return 'unchanged';
     }
     const installations=scanHarnessInstallations().get(name)?.perHarness||{};
     const syncedTargets=Object.entries(installations).filter(([target,entry])=>rec.manifest.targets?.includes(target)&&!isUnusableInstall(entry.kind)).map(([target])=>target);
     const legacyTargets=Object.keys(installations).filter(isLegacyInstallId);
     const updateWarnings=[...review.warnings,...(workspaceWarning?[workspaceWarning]:[])];
     if(workspaceWarning){
       if(opts.warningSink)opts.warningSink.push(workspaceWarning);
     }
     const warn=(type,message)=>{
       const warning={type,message};updateWarnings.push(warning);
       if(opts.warningSink)opts.warningSink.push(warning);
       if(!opts.json)console.error(`WARN ${message}`);
     };
     if(!source.harness&&(oldProv.origin!==source.origin||String(oldProv.origin_url||'')!==String(source.originUrl||''))){
       warn('source-tracking-change',`Source tracking changes from ${oldProv.origin_url||oldProv.origin||'unknown'} to ${source.originUrl||source.origin}.`);
     }
     const updatePlan={...scanPlan,from_version:oldVersion,to_version:newVersion,source:source.src||source.originUrl,files:{added:diff.added,changed:effectiveChanged,removed:diff.removed},added_files:diff.added.length,changed_files:effectiveChanged.length,removed_files:diff.removed.length,skill_md_diff:skillTextDiff(rec.dir,unitDir),resync_targets:opts.noSync?[]:syncedTargets,resync_backups:resyncBackupPlans(rec,installations,opts.noSync),legacy_targets:legacyTargets};
     const planRef=planReference('update',{plan:updatePlan,workspace:updateTreeHash(rec.dir),source:updateTreeHash(unitDir),force:!!opts.force,strict:scanStrict(opts)});
     checkPlanReference({...opts,yes:opts.yes||yes||opts.expect!==undefined},planRef);
     const preview={command:'update',plan:[{...updatePlan,diff:updatePlan.files},...projectionPlan],warnings:updateWarnings,data:{skill:name,changed:true,plan_ref:planRef}};
     const lines=[...review.lines,`Version: ${oldVersion} -> ${newVersion} (class: ${proposedClass})`,`source: ${source.origin} ${source.src||source.originUrl}`,...updatePlan.skill_md_diff,
       ...updatePlan.resync_backups.map(backup=>'Backup: '+(backup.backup_dir||backup.backup_note)),
       `Re-sync after update: ${updatePlan.resync_targets.join(', ')||'(none)'}${legacyTargets.length?`; legacy copies require review: ${legacyTargets.join(', ')}`:''}`];
     if(opts.check){
       if(!opts.batch)report(opts,preview,textPlanLines(preview,lines));
       return 'checked';
     }
     if(!opts.batch&&await previewOrConfirm(opts,preview,`Apply update ${name} ${oldVersion} -> ${newVersion}?${review.question}`,lines)!=='apply')return 'checked';
     if(source.harness&&!opts.expect&&!opts.batch)fail('Harness-copy replacement requires --expect <plan_ref>. '+textPlanLines(preview).at(-1));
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
     checkPlanReference({...opts,yes:true,expect:planRef},planReference('update',{plan:updatePlan,workspace:updateTreeHash(rec.dir),source:updateTreeHash(unitDir),force:!!opts.force,strict:scanStrict(opts)}));
     // Snapshot
     const snapPath=snapshotUnit(rec,name,oldVersion);
      log(`PASS snapshot: ${relPosix(snapPath)}`);
     // Build candidate (the preview scanned these exact normalized bytes)
     const candidate=buildUpdateCandidate(unitDir,nextManifest(newVersion),oldProv);
    const workspaceLock=actionLock();
    try{
      validateUnitFrontmatter(candidate,{requireDescription:false});
      // mirror-check candidate (validateWorkspace-grade: name/version/author + SemVer)
      const candRec=recordForDir(path.dirname(candidate),candidate);
      if(!candRec.manifest)fail('candidate manifest invalid');
      if(String(candRec.manifest.name)!==name)fail(`candidate name mismatch: ${candRec.manifest.name} != ${name}`);
      const fmName=parseFrontmatterLoose(readBoundedFile(path.join(candidate,'SKILL.md'),'utf8')).name;
      if(fmName!==name)fail(`candidate SKILL.md name mirror mismatch: ${fmName}`);
      if(!/^\d+\.\d+\.\d+/.test(String(candRec.manifest.version)))fail(`candidate SemVer invalid: ${candRec.manifest.version}`);
      const candidateReview=updateReview(inspectUnit({dir:candidate,name}),opts);
      if(candidateReview.errors.length)throw Object.assign(new Error(candidateReview.errors.map(error=>error.message).join('; ')),{code:'scan-high'});
      // SWAP (in place, junction-safe)
      assertManifestCurrent(rec);
      swapTree(candidate,rec.dir);
      // Gate
      const v=validateWorkspace(root,records());
      if(v.errors.length){
        console.error('UPDATE FAILED validate; rolling back...');
        swapTree(snapPath,rec.dir);
        printV(v);
        fail('update rolled back from snapshot (validate errors)',1);
      }
      opsAppend({command:'update',skill:name,harnesses:syncedTargets||[],result:0,actor:resolveActor({upstream:source.origin}),...(opts.allowFindings?{allow_findings:opts.allowFindings}:{})});
      // Ledger
      const ingestId=`update-${sanitizeFolder(name)}-${nowHash(`${name}\0${newVersion}\0${source.originUrl}`)}`;
      appendLedger({
        ingest_id:ingestId,
        source_fingerprint:sha256(`${name}\0${newVersion}\0${source.originUrl}\0${source.origin}`),
         source_path:source.src||source.originUrl,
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
      // Finalize: metadata-sync + optional re-sync of previously synced harnesses + registry build
      const updatedRec=findRecordByName(name,records());
      syncMirrors(updatedRec);
      recordScans([inspectUnit({dir:updatedRec.dir,name})]);
       log(`PASS metadata synced: ${name}`);
       const resyncBackups=[];
       if(shouldSync&&rec.manifest.lifecycle==='active'&&syncedTargets.length){
        const vS=validateWorkspace(root,records(),{enforceBaseline:false});
         log(`Re-syncing ${name} to previously-installed harnesses: ${syncedTargets.join(', ')}`);
         try{
           const result=await syncSkillToHarnesses(updatedRec,vS,syncedTargets,{command:'update re-sync',exactTargets:true,jsonMode:!!opts.json,scanOptions:opts});
           resyncBackups.push(...(result?.backups||[]).map(backup=>({skill:name,...backup})));
           if(opts.backupSink)opts.backupSink.push(...resyncBackups);
         }
         catch(error){warn('resync-failed',`Re-sync failed after updating ${name}: ${error.message}`);}
      }else if(rec.manifest.lifecycle!=='active'){
         log(`NOTE lifecycle ${rec.manifest.lifecycle}: harness re-sync skipped (deliberate re-sync via 'pitbox sync ${name}').`);
      }
       log('Building registry baseline...');
      const vR=validateWorkspace(root,records());
       if(vR.errors.length){if(!opts.json)printV(vR);fail(`Workspace invalid after updating ${name}: ${vR.errors.join('; ')}`);}
      const projections=refreshProjections(updateWarnings);
      if(opts.warningSink)opts.warningSink.push(...projections.warnings.filter(warning=>warning.type==='projection-refresh'));
      if(!projections.warnings.some(warning=>warning.type==='projection-refresh'))log('PASS registry built (baseline refreshed)');
        if(opts.json&&!opts.batch)emit(envelope({command:'update',actions:[{type:'update',target:name,result:'updated'}],warnings:updateWarnings,data:{skill:name,from_version:oldVersion,to_version:newVersion,source:source.originUrl,backups:resyncBackups}}));
       return 'updated';
    }finally{
      workspaceLock.release();
      cleanupTempDir(candidate);
    }
  }finally{
    if(source.cleanupDir)cleanupTempDir(source.cleanupDir);
  }
}
