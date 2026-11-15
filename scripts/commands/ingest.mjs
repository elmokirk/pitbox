// pitbox ingest-from: stage Skills from GitHub, archives or folders into skills/in-progress.
import {projectionPlan,refreshProjections} from './registry.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {stampManifest} from '../lib/manifest.mjs';
import {atomicWriteFile} from '../lib/concurrency.mjs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';
import {GIT_BIN,GIT_CLONE_TIMEOUT_MS,PACKAGE_DIR,SKILL_NAME_PATTERN,actionLock,checkPlanReference,emitFailure,extractSkillName,fail,nowIso,parseSkillLoose,planReference,previewOrConfirm,records,requireValidWorkspace,root,textPlanLines} from '../lib/cli/core.mjs';
import {HARNESS_PATHS,installTargets,targetScopes,scanTargetInstallations} from '../lib/harness-paths.mjs';
import {readIngestLedger,writeIngestLedger} from '../lib/ingest.mjs';
import {CATEGORIES,parseSkill,validateSkillDescription,sha256,bundleHash,validateWorkspace} from '../lib/workspace.mjs';
import {readPackReferences} from '../lib/pack-export.mjs';
import {ZipExtractError,extractZipSafe,isZipMagic} from '../lib/zip.mjs';
import {normalizeVersion,sanitizeFolder} from '../lib/naming.mjs';
import {normalizeInput} from '../lib/input-normalizer.mjs';
import {bundleRelativePath} from '../lib/skill-files.mjs';
import {assertUnlinkedPath} from '../lib/copy-diff.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {loadSettings} from './settings.mjs';
import {readYamlSafe} from './lifecycle.mjs';
import {loadMembers,loadRecord,resolveFolderTargets,syncCommand,syncSkillToHarnesses} from './sync.mjs';
import {readBoundedFile,hashFile,walkFiles} from '../lib/hashing.mjs';
import {MAX_FILES,MAX_DEPTH} from '../lib/skill-scan.mjs';
import {assessFolderTarget} from './harness.mjs';
import {copiedSourceHash} from './adopt.mjs';
import {inspectSkill,recordScans,scanBlocked,scanFields,scanReview,scanStrict} from '../lib/scan-state.mjs';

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
  const skip=entry=>['node_modules','.git','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc');
  try{walkFiles(src,(file,entry)=>{
    if(rejectSymlinks&&entry.isSymbolicLink())fail(`Cannot safely copy a linked file or directory: ${file}`);
  },{skip,...(skillLimits?{maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH}:{})});}
  catch(error){if(error.code==='scan-limit')error.message=`${path.basename(src)}: ${error.message}`;throw error;}
  const copy=(from,to)=>{
    fs.mkdirSync(to,{recursive:true});
    for(const entry of fs.readdirSync(from,{withFileTypes:true})){
      if(skip(entry))continue;
      const source=path.join(from,entry.name),target=path.join(to,entry.name);
      if(entry.isDirectory())copy(source,target);
      else if(entry.isFile())fs.copyFileSync(source,target);
    }
  };
  copy(src,dest);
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
function sourceProvenance(source,sourceRef){
  const s=String(source||'');
  if(/^https:\/\/github\.com\//.test(s))return {origin:'github',origin_url:s,origin_ref:sourceRef||''};
  if(/\.skill$/i.test(s)||/\.zip$/i.test(s))return {origin:'zip',origin_url:s,origin_ref:''};
  return {origin:'directory',origin_url:s,origin_ref:''};
}
export function manifestTemplate(){
  // L1-safe template chain: generic template file > inline default (never a personal L2 skill).
  const tpl=path.join(PACKAGE_DIR,'scripts','templates','skill.yaml.template');
  const doc=readYamlSafe(tpl);
  if(doc&&typeof doc==='object')return doc;
  return {schema_version:1,version:'0.1.0',publication:'private',lifecycle:'in-progress',repository:null,artifact_type:'skill',runtime_scope:'portable',customization:{supported:false},dependencies:[],module:null};
}
function mirrorFrontmatter(skillDir,manifest){
  const sf=path.join(skillDir,'SKILL.md');
  if(!fs.existsSync(sf))return;
  // Normalization (SOP): strip UTF-8 BOM before parsing and in the rewritten file.
  const parsed=parseSkill(readBoundedFile(sf,'utf8'),{file:relPosix(sf)});
  parsed.frontmatter.name=manifest.name;
  parsed.frontmatter.metadata={...(parsed.frontmatter.metadata||{}),author:manifest.author,version:String(manifest.version),schema_version:manifest.schema_version};
  fs.writeFileSync(sf,`---\n${YAML.stringify(parsed.frontmatter,{lineWidth:0})}---\n${parsed.body}`,'utf8');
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
    // RT1-#8 + CONTEXT.md glossary: library references a real bundle or is null, never the category.
    library:null,
    lifecycle:'in-progress',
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
export function writeManifest(skillDir,manifest){
  manifest=stampManifest(manifest,manifest.provenance_meta?.updated_by,manifest.provenance_meta?.updated_at||manifest.provenance_meta?.ingested_at||nowIso());
  atomicWriteFile(path.join(skillDir,'skill.yaml'),YAML.stringify(manifest,{lineWidth:0}));
  mirrorFrontmatter(skillDir,manifest);
}
export function relPosix(location){
  return path.relative(root,location).replaceAll(path.sep,'/');
}
function stagingDestination(name,category){
  const cat=CATEGORIES.includes(category)?category:guessCategory(name);
  return {cat,dest:path.join(root,'skills','in-progress',cat,sanitizeFolder(name))};
}
// Write the governed form of a unit (BOM strip, normalized manifests and mirrored
// frontmatter) into dest. Both the real stage and the disposable preview candidate use it.
function stageUnitBytes(srcDir,dest,{name,category,prov,tpl}){
  validateUnitFrontmatter(srcDir);
  copyTree(srcDir,dest);
  stripBomInPlace(dest);
  const rootFm=parseSkillLoose(readBoundedFile(path.join(dest,'SKILL.md'),'utf8').replace(/^\uFEFF/,''))?.frontmatter||{};
  const rootManifest=buildManifest({name,fm:rootFm,cat:category,prov,tpl});
  writeManifest(dest,rootManifest);
  let members=0;
  for(const m of listMemberDirs(dest)){
    const mFm=parseSkillLoose(readBoundedFile(path.join(m,'SKILL.md'),'utf8'))?.frontmatter||{};
    const memberName=extractSkillName(m);
    const memberProv=prov.upstream_path?{...prov,upstream_name:memberName,upstream_path:path.posix.join(prov.upstream_path,path.relative(dest,m).replaceAll(path.sep,'/'))}:prov;
    writeManifest(m,buildManifest({name:memberName,fm:mFm,cat:category,prov:memberProv,tpl}));
    members++;
  }
  return {manifest:rootManifest,members};
}
function stageUnit({rootDir,name,category,prov,tpl}){
  const {cat,dest}=stagingDestination(name,category);
  if(fs.existsSync(dest))fail(`target dir already exists: ${path.relative(root,dest)}`);
  const {manifest,members}=stageUnitBytes(rootDir,dest,{name,category:cat,prov,tpl});
  return {dest,manifest,members};
}
// The exact bytes a stage would write, built in a disposable directory, so previews and
// prompts show the findings of the normalized Skill rather than of the raw source.
export function normalizedCandidate(unit,{category,prov,tpl}){
  const {cat}=stagingDestination(unit.name,category);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-scan-candidate-'));
  try{stageUnitBytes(unit.dir,path.join(temp,sanitizeFolder(unit.name)),{name:unit.name,category:cat,prov,tpl});}
  catch(error){fs.rmSync(temp,{recursive:true,force:true});throw error;}
  return temp;
}
export function candidateUnit(unit,temp){
  return {dir:path.join(temp,sanitizeFolder(unit.name)),name:unit.name,sourceDir:unit.dir};
}
export function listMemberDirs(dest){
  try{walkFiles(dest,()=>{},{skip:entry=>['node_modules','.git'].includes(entry.name),maxFiles:MAX_FILES+1,maxDepth:MAX_DEPTH});}
  catch(error){if(error.code==='scan-limit')error.message=`${extractSkillName(dest)}: ${error.message}`;throw error;}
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
export function validateUnitFrontmatter(dir,{requireDescription=true}={}){
  for(const member of [dir,...listMemberDirs(dir)]){
    const file=path.join(member,'SKILL.md');
    const {frontmatter}=parseSkill(readBoundedFile(file,'utf8'),{file:relPosix(file)});
    if(requireDescription)validateSkillDescription(frontmatter,relPosix(file));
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
  return typeof name==='string'&&name.length<=128&&SKILL_NAME_PATTERN.test(name)?name:null;
}
function ingestConflicts(collisions){
  const safe=collisions.filter(c=>conflictName(c.name));
  const items=safe.slice(0,20).map(c=>({unit_name:conflictName(c.unitName),name:c.name,role:c.role,existing_name:c.name}));
  const conflicts={unit_count:new Set(collisions.map(c=>c.dir)).size,name_count:collisions.length,items,omitted:collisions.length-items.length};
  const hint=collisions.some(c=>c.role==='member')
    ?'Open the existing workspace entries or choose another unit. --rename changes only a single unit root, not its members.'
    :'Open the existing workspace entry or choose another Skill. For a single unit, preview again with --rename <new-name>.';
  const names=[...new Set(safe.map(c=>c.name))].slice(0,3);
  const label=names.length?`: ${names.map(name=>`"${name}"`).join(', ')}${collisions.length>names.length?` (+${collisions.length-names.length} more)`:''}`:' (names omitted)';
  const warnings=items.map(item=>({type:'collision',message:`${item.name} already exists in the workspace; unit skipped`,hint}));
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
// Names a unit brings into the registry: the planned root name plus its members' own names.
function stagedNames(unit){
  const rootName=extractSkillName(unit.dir);
  return unitNames(unit.dir).map(name=>(name===rootName?unit.name:name));
}
// Stage units ({dir,name}) under skills/in-progress with one ledger entry each.
// Collisions are checked before any copy; a failure rolls back every directory and ledger entry of this call.
export function inspectUnit(unit){
  return inspectSkill(unit.dir,unit.name,listMemberDirs(unit.dir).map(dir=>({dir,name:extractSkillName(dir)})),{sourceDir:unit.sourceDir});
}
export function stageUnits(units,{category,tpl,rs,provenance,ledgerOrigin,idPrefix,idSource,scanOptions={}}){
  const review=scanReview(units.map(inspectUnit),scanOptions);
  if(review.errors.length)throw Object.assign(new Error(review.errors.map(error=>error.message).join('; ')),{code:'scan-high'});
  const taken=registryNames(rs);
  for(const unit of units){
    for(const name of stagedNames(unit)){
      if(taken.has(name)){
        fail(`pre-stage check: "${name}" of ${unit.name} collides with the registry or another unit; aborting before any copy`);
      }
      taken.add(name);
    }
    const {dest}=stagingDestination(unit.name,category);
    if(fs.existsSync(dest))fail(`target dir already exists: ${relPosix(dest)}`);
  }
  const stagedDirs=[];
  const ledgerIds=[];
  const results=[];
  try{
    for(const unit of units){
      stagedDirs.push(stagingDestination(unit.name,category).dest);
      const prov={...(unit.provenance||provenance),ingested_at:nowIso()};
      const {dest,manifest,members}=stageUnit({rootDir:unit.dir,name:unit.name,category,prov,tpl});
      rs.push(loadRecord(dest));
      for(const member of loadMembers(dest))rs.push(member);
      collideOther(unit.name,dest,rs);
      const targetRel=relPosix(dest);
      const ingestId=`${idPrefix}-${sanitizeFolder(unit.name)}-${nowHash(`${unit.name}\0${manifest.version}\0${idSource}`)}`;
      const entry=ledgerEntryFor({name:unit.name,version:manifest.version,prov,origin:ledgerOrigin,targetRel,ingestId});
      if(appendLedger(entry))ledgerIds.push(ingestId);
      results.push({name:unit.name,dest,manifest,members,targetRel});
    }
    const scanned=results.map(result=>inspectUnit({dir:result.dest,name:result.name}));
    const finalReview=scanReview(scanned,scanOptions);
    if(finalReview.errors.length)throw Object.assign(new Error(finalReview.errors.map(error=>error.message).join('; ')),{code:'scan-high'});
    recordScans(scanned);
  }catch(error){
    for(const dir of stagedDirs)fs.rmSync(dir,{recursive:true,force:true});
    removeLedgerEntries(ledgerIds);
    throw error;
  }
  return results;
}
function cloneGithub(url,branch,quiet=false){
  const tempRoot=path.join(os.tmpdir(),'pitbox-ingest');
  fs.mkdirSync(tempRoot,{recursive:true});
  const dest=fs.realpathSync(fs.mkdtempSync(path.join(tempRoot,'clone-')));
  if(!quiet)console.log(`Cloning ${url}${branch?` (branch ${branch})`:''} (depth 1) into ${dest} ...`);
  const branchArgs=branch?['--branch',branch]:[];
  const r=spawnSync(GIT_BIN,['clone','--depth','1',...branchArgs,'--',url,'.'],{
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
  const sha=spawnSync(GIT_BIN,['-C',dest,'rev-parse','HEAD'],{encoding:'utf8',shell:false});
  const ref=(sha.stdout||'').trim();
  return {dir:dest,ref};
}
// Validate before Git, then copy only the selected, unlinked clone subtree into
// our own disposable preparation directory. Bundle generation never edits the clone.
export function cloneGithubSource(normalized,quiet){
  let relative='';
  try{if(normalized.subPath!=null)relative=bundleRelativePath(normalized.subPath);}
  catch{throw Object.assign(new Error('Invalid GitHub subPath: expected a safe bundle-relative path'),{code:'invalid-subpath'});}
  const url=normalized.branch?`${normalized.url}.git`:normalized.url;
  const clone=cloneGithub(url,normalized.branch||undefined,quiet);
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
    return {dir:snapshot,workDir:prepared,ref:clone.ref};
  }catch(error){
    if(snapshot)cleanupTempDir(snapshot);
    throw error;
  }finally{
    cleanupTempDir(clone.dir);
  }
}
export function cleanupTempDir(dir){
  try{fs.rmSync(dir,{recursive:true,force:true});}catch{}
}
function resolvePackSources(directory,pack,temp,provenance,githubSource){
  const originals=listSkillDirs(directory),units=[],clones=[];
  try{
    for(const member of pack.members){
      let selected,prov;
      if(member.copied){
        selected=originals.find(dir=>extractSkillName(dir)===member.name);
        if(!selected)fail(`${member.name}: copied Pack member is missing`);
        if(githubSource)prov={...githubSource.provenance,upstream_name:member.name,upstream_path:path.relative(githubSource.dir,selected).replaceAll(path.sep,'/')||'.'};
      }else{
        const clone=cloneGithub(member.origin_url,undefined,true);clones.push(clone.dir);
        for(const args of [['fetch','--depth','1','origin',member.origin_ref],['checkout','--detach','--force',member.origin_ref]]){
          const run=spawnSync(GIT_BIN,args,{cwd:clone.dir,encoding:'utf8',shell:false,timeout:GIT_CLONE_TIMEOUT_MS,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});
          if(run.status!==0)fail(`${member.name}: cannot fetch the pinned Pack reference`);
        }
        selected=listSkillDirs(clone.dir).flatMap(dir=>[dir,...listMemberDirs(dir)]).find(dir=>extractSkillName(dir)===member.name);
        if(!selected)fail(`${member.name}: Skill is missing at pinned Pack reference`);
        prov={layer:'external',origin:'github',origin_url:member.origin_url,origin_ref:member.origin_ref,upstream_name:member.name,upstream_path:path.relative(clone.dir,selected).replaceAll(path.sep,'/')||'.'};
      }
      // Canonical hashes include normalized workspace frontmatter. References use the immutable Git commit.
      if(member.copied&&member.sha256&&member.sha256!==bundleHash(selected))fail(`${member.name}: Pack member hash differs from the recorded source`);
      const dest=path.join(temp,'skills',member.name);
      copyTree(selected,dest,{rejectSymlinks:true});
      if(prov)provenance.set(dest,prov);
      units.push(dest);
    }
    return units;
  }finally{for(const clone of clones)cleanupTempDir(clone);}
}
// Review every destination before staging; activation and sync keep their existing writers.
function addInstallPlan(units,tpl,opts){
  const requested=opts.install==='default'?[]:String(opts.install).split(',').map(id=>id.trim());
  const valid=[...installTargets().map(target=>target.id),'codex'];
  if(requested.some(id=>!valid.includes(id)))fail('Unknown install target. Valid ids: '+valid.join(', ')+'. Use default for workspace targets.');
  const installed=scanTargetInstallations();
  return units.flatMap(unit=>{
    const manifest={targets:tpl.targets||Object.keys(HARNESS_PATHS)};
    const targets=resolveFolderTargets({manifest},{},requested);
    if(!targets.length||requested.some(id=>!resolveFolderTargets({manifest},{},[id]).length))fail('No compatible install targets. Review the workspace defaults and Skill targets.');
    const {cat}=stagingDestination(unit.name,opts.category);
    const destination=path.join(root,'skills','active',cat,sanitizeFolder(unit.name));
    if(fs.existsSync(destination))fail('Active destination already exists: '+destination);
    return [{type:'activate',target:unit.name,destination},...targetScopes(targets).map(scope=>{
      const existing=installed.get(unit.name)?.perHarness?.[scope.target];
      return {...scope,type:'install',target:unit.name+' -> '+scope.target,harness:scope.target,folder:path.join(scope.destination,unit.name),
        existing:existing?{kind:existing.kind,realpath:existing.realpath,hash:existing.realpath?bundleHash(existing.realpath):null}:null};
    })];
  });
}
function activation(name,jsonMode){
  const args=[path.join(PACKAGE_DIR,'scripts','skillctl.mjs'),'activate',name,'--json'];
  const run=extra=>{
    const result=spawnSync(process.execPath,[...args,...extra],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root},timeout:120000});
    if(result.status!==0)fail('Activation failed for '+name+': '+(result.stdout||result.stderr||result.error?.message));
    return JSON.parse(result.stdout);
  };
  const preview=run([]);
  // Inside a confirmed run the nested apply instruction is already obsolete when printed.
  if(!jsonMode)for(const line of textPlanLines(preview,[],{args:['activate',name]}))if(!line.startsWith('Next: '))console.log(line);
  return run(['--yes','--expect',preview.data.plan_ref]);
}
async function finishAddJourney(stagedUnits,opts,installPlan=null){
  const interactive=!!(process.stdin.isTTY&&process.stdout.isTTY&&!opts.json&&!opts.yes);
  if(!installPlan){
    if(!interactive)return;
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
  const actions=[],folders=[];
  for(const unit of stagedUnits){
    const review=scanReview([inspectUnit({dir:unit.dest,name:unit.name})],opts);
    if(review.errors.length)fail(review.errors.map(error=>error.message).join('; '));
    const activated=activation(unit.name,!!opts.json);
    actions.push(...activated.actions);
    if(!installPlan){
      await syncCommand(unit.name,{strict:opts.strict,noStrict:opts.noStrict});
      if(process.exitCode)return;
      const rec=records().find(record=>record.manifest?.name===unit.name),installed=scanTargetInstallations();
      const matched=installTargets().filter(target=>assessFolderTarget(rec,target.id,installed).action==='already-installed');
      if(!matched.length)return;
      folders.push(...matched.map(target=>path.join(target.destination,unit.name)));
      continue;
    }
    const targets=installPlan.filter(entry=>entry.type==='install'&&entry.target.startsWith(unit.name+' -> ')).map(entry=>entry.harness);
    let workspaceLock;
    try{
      workspaceLock=actionLock();
      const fresh=records(),validation=validateWorkspace(root,fresh);
      requireValidWorkspace(validation,!!opts.json);
      const rec=fresh.find(record=>record.manifest?.name===unit.name);
      if(!opts.json)for(const target of targets)console.log('PLAN sync: '+unit.name+' -> '+target);
      const result=await syncSkillToHarnesses(rec,validation,targets,{confirmed:true,jsonMode:!!opts.json,scanOptions:opts});
      actions.push({type:'sync',target:unit.name,result:'completed',...result});
      folders.push(...targets.map(target=>path.join(installTargets().find(entry=>entry.id===target).destination,unit.name)));
    }catch(error){
      // Staging and activation already succeeded. Without this, a failed installation
      // left the Skill active, nothing installed, and a repeated add colliding.
      error.message=`${error.message}\n${unit.name} is staged and active in ${root}; only the installation failed, so do not repeat pitbox add.`
        +`\nTIP: Resolve the cause above, then run pitbox sync ${unit.name} --target ${targets.join(',')}`;
      throw error;
    }finally{workspaceLock?.release();}
  }
  if(!opts.json)console.log('PASS installed in workspace '+root+'; harness folders: '+folders.join(', '));
  return {actions,folders};
}

export async function ingestFromCommand(source,opts,{command='ingest-from'}={}){
  const strict=scanStrict(opts);
  const installing=command==='add'&&opts.install!==undefined;
  if(installing&&opts.yes&&!opts.expect)fail('--install needs the plan reference of the preview you reviewed.\nTIP: Run the same command without --yes to see the plan, then repeat it with --yes --expect and the printed plan_ref.');
  const src=String(source||'').trim();
  if(!src)fail(`Usage: pitbox ${command} <source> [--skill <name>] [--category X] [--rename newname] [--json]`);
  if(opts.yes&&opts.requirePlan&&!opts.expect)fail('--expect missing; request a fresh JSON preview');
  if(opts.expect&&!/^[0-9a-f]{64}$/.test(String(opts.expect)))fail('--expect requires a 64-character plan_ref');
  const normalized=normalizeInput(src);
  if(opts.skill!==undefined){
    if(typeof opts.skill!=='string'||!SKILL_NAME_PATTERN.test(opts.skill))fail('--skill requires a valid Skill name');
    if(normalized.selectedSkill&&normalized.selectedSkill!==opts.skill)fail(`Source Skill "${normalized.selectedSkill}" conflicts with --skill "${opts.skill}"; choose the same Skill in both places`);
    normalized.selectedSkill=opts.skill;
  }
  if(['empty','invalid','url-other','not-found','unsupported-file'].includes(normalized.kind)){
    const msg=normalized.error||'unrecognized input';
    if(opts.json)return emitFailure(command,[{code:normalized.kind,message:msg}]);
    fail(msg);
  }
  let origin,sourceRef='',workDir,cleanupDir=null;
  const jsonOnlyWarnings=[];
  if(normalized.kind==='github'){
    origin='github';
    let clone;
    try{clone=cloneGithubSource(normalized,Boolean(opts.json));}
    catch(error){
      if(opts.json&&error.code==='invalid-subpath')return emitFailure(command,[{code:error.code,message:error.message}]);
      throw error;
    }
    workDir=clone.workDir;
    sourceRef=clone.ref;
    cleanupDir=clone.dir;
  }else if(normalized.kind==='npx-ref'){
    const message=`npx reference "${normalized.ref}" is not a GitHub repo; registry refs are planned (skills.sh slice).`;
    if(opts.json)return emitFailure(command,[{code:'npx-ref-unsupported',message}]);
    fail(message);
  }else if(normalized.kind==='zip'){
    origin='zip';
    if(!isZipMagic(normalized.path))fail(`${normalized.path} is not a ZIP archive (zip/.skill must be zip format)`);
    // Inspect in a disposable directory, including text mode and strict applies.
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-plan-'));
    try{extractZipFileSafe(normalized.path,tmp);}catch(error){cleanupTempDir(tmp);throw error;}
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
    }catch(error){cleanupTempDir(tmp);throw error;}
    workDir=snapshot;cleanupDir=tmp;
  }else{
    if(opts.json)return emitFailure(command,[{code:'unrecognized',message:'unrecognized input'}]);
    fail('unrecognized input');
  }
  let packTemp=null,packDigest=null,multiSkill=false;
  let candidateTemps=null;
  const packProvenance=new Map();
  try{
    const pack=readPackReferences(workDir);
    if(pack){
      packDigest=pack.sha256;
      packTemp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-pack-ingest-'));
      const githubSource=normalized.kind==='github'?{dir:cleanupDir,provenance:{layer:'external',origin,origin_url:normalized.url,origin_ref:sourceRef,...(normalized.branch?{origin_branch:normalized.branch}:{})}}:null;
      resolvePackSources(workDir,pack,packTemp,packProvenance,githubSource);
      workDir=packTemp;
    }
    // Library subdirectory detection: if root has no SKILL.md but a known subdir does
    // (e.g. coreyhaines31/marketingskills has 50 skills under skills/)
    let units=listSkillDirs(workDir);
    let fromLibSubdir=false;
    const rootHasSkillMd=fs.existsSync(path.join(workDir,'SKILL.md'));
    if(!rootHasSkillMd){
      // Root has no SKILL.md; check known library subdirs.
      const subDirs=['skills','src/skills','packages/skills'];
      for(const sd of subDirs){
        const candidate=path.join(workDir,...sd.split('/'));
        if(fs.existsSync(candidate)){
          const subUnits=listSkillDirs(candidate);
          if(subUnits.length>=2){workDir=candidate;units=subUnits;fromLibSubdir=true;if(!opts.json)console.log(`Library subdir detected: ${subUnits.length} skill(s) in ${sd}/`);break;}
        }
      }
    }
    multiSkill=units.length>1;
    if(normalized.selectedSkill){
      units=units.flatMap(u=>{
        if(extractSkillName(u)===normalized.selectedSkill)return [u];
        return listMemberDirs(u).filter(m=>extractSkillName(m)===normalized.selectedSkill);
      });
      if(!units.length)fail(`Skill "${normalized.selectedSkill}" not found in source. Check the --skill name or run without --skill to see available skills.`);
      if(units.length>1){
        // Compare every copied file, not just SKILL.md or normalized frontmatter.
        // Enforce each candidate's limits before hashing duplicate source trees.
        const hashes=units.map(dir=>{listMemberDirs(dir);return copiedSourceHash(dir);});
        if(new Set(hashes).size>1){
          const folders=units.map(dir=>path.relative(workDir,dir).replaceAll(path.sep,'/')||'.');
          fail(`Skill "${normalized.selectedSkill}" has different copies in source folders: ${folders.join(', ')}. Choose one folder path or GitHub folder URL as the source, then retry with the same --skill and --rename options.`);
        }
        units=[units[0]];
      }
    }
    if(!units.length)fail(`No SKILL.md found under ${workDir}. Check the source layout.`);
    // rootless library detection - never derive names from folder paths.
    // If the source tree has NO root SKILL.md but >=2 skill units, ask the user
    // whether to group it as a library bundle (with optional prefix) or stage flat.
    // Skip if we already detected a library subdirectory (those are always staged flat).
    const prefs=loadSettings().preferences||{};
    if(!fromLibSubdir&&units.length>=2&&!fs.existsSync(path.join(workDir,'SKILL.md'))&&!fs.existsSync(path.join(workDir,'..','SKILL.md'))){
      // rootless candidate tree: every unit already sits inside the extraction dir
      const realRoot=fs.realpathSync(workDir);
      const underRoot=units.every(u=>fs.realpathSync(u).startsWith(realRoot+path.sep));
      if(underRoot&&prefs.ingest?.library_ask_on_rootless!==false){
        const libName=sanitizeFolder(path.basename(src,path.extname(src)).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'library');
        if(!opts.json&&!installing)console.log(`Library candidate detected: ${units.length} skill(s) without a root SKILL.md in ${path.basename(src)}.`);
        if(!opts.json&&!installing)console.log(`  [1] Ingest as library bundle (root: ${libName}-library, prefix applied to members at install via bundle router)`);
        if(!opts.json&&!installing)console.log(`  [2] Ingest as library bundle with custom prefix (enter prefix)`);
        if(!opts.json&&!installing)console.log(`  [3] Ingest as ${units.length} separate standalone skills (flat)`);
        // JSON and explicit installs use the same flat units in preview and apply.
        // JSON mode never prompts; a silent 'bundle' default
        // collapses N skills into 1 unit and breaks partial staging. Machine callers get FLAT
        // staging (explicit per-skill units) + a warning telling them how to opt into a bundle.
        let choice='1';
        if(installing)choice='3';
        else if(opts.json){choice='3';jsonOnlyWarnings.push({type:'auto-flat-staging',message:`rootless library detected: ${units.length} skills staged FLAT (json default)`,hint:'for a bundle: run without --json (interactive) or pass a root SKILL.md'});}
        else if(process.stdin.isTTY){const {createInterface}=await import('node:readline/promises');const {stdin:ri,stdout:ro}=await import('node:process');const rl=createInterface({input:ri,output:ro});try{choice=(await rl.question('Choice [1/2/3] (default 1): ')).trim()||'1';}finally{rl.close();}}
        if(choice==='1'||choice==='2'){
          let prefix='';
          if(choice==='2'&&process.stdin.isTTY){const {createInterface}=await import('node:readline/promises');const {stdin:ri,stdout:ro}=await import('node:process');const rl=createInterface({input:ri,output:ro});try{prefix=sanitizeFolder(String(await rl.question('Prefix for member skills (e.g. mylib): ')).toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,''));}finally{rl.close();}}
          const bundleName=libName.endsWith('-library')?libName:`${libName}-library`;
          const bundleMd=[
            '---',
            `name: ${bundleName}`,
            `description: "${bundleName} skill library. Entry router for ${units.length} sub-skills ingested from ${path.basename(src)}. Route to the matching sub-skill, load only the needed one."`,
            'metadata:',
            `  short-description: ${bundleName} (router for ${units.length} sub-skills)`,
            '---',
            '',
            `# ${bundleName}`,
            '',
            'Route to sub-skills:',
            '',
            ...units.map(u=>`- ${path.basename(u)}`),
            ''
          ].join('\n');
          // All source adapters now review disposable snapshots, never the owner's source tree.
          fs.writeFileSync(path.join(workDir,'SKILL.md'),bundleMd,'utf8');
          if(!opts.json)console.log(`Generated bundle root: ${bundleName} (router for ${units.length} members)${prefix?` with member prefix '${prefix}-'`:''}`);
          if(prefix){
            for(const u of units){
              const old=path.basename(u);
              const np=path.join(path.dirname(u),sanitizeFolder(prefix+'-'+old));
              fs.renameSync(u,np);
            }
          }
          units=listSkillDirs(workDir);
        }
      }
    }
    let rs=records();
    let tpl=manifestTemplate();
    const prov0=sourceProvenance(normalized.kind==='github'?normalized.url:src,sourceRef);
    const plan=[];
    const inputErrors=[];
    const collisions=[];
    const taken=registryNames(rs);
    const invalidUnitDirs=new Set();
    let invalidNames=0;
    for(const dir of units){
      try{validateUnitFrontmatter(dir);}
      catch(error){if(error.code!=='invalid-frontmatter')throw error;inputErrors.push({code:error.code,message:error.message});continue;}
      const rootName=extractSkillName(dir);
      const names=unitNames(dir).map(rawName=>(opts.rename&&units.length===1&&rawName===rootName)?sanitizeFolder(String(opts.rename)):rawName);
      for(const name of names){
        if(!SKILL_NAME_PATTERN.test(name)){invalidNames++;invalidUnitDirs.add(dir);}
      }
      // RT1-#2: if any name inside the unit collides, the whole unit is skipped.
      // staging it would copy the colliding member into the tree and break validate (duplicate).
      const unitCollides=names.some(name=>taken.has(name));
      if(unitCollides){
        for(const [index,name] of names.entries()){
          if(taken.has(name))collisions.push({type:'collision',name,dir,unitName:names[0],role:index===0?'root':'member'});
        }
      }
      if(unitCollides||invalidUnitDirs.has(dir)||planHas(plan,names[0]))continue;
      // Only the unit root gets a plan entry; members are governed inside the tree.
      const provenance=packProvenance.get(dir)||(normalized.kind==='github'?{
        layer:'external',origin,origin_url:prov0.origin_url,origin_ref:prov0.origin_ref,
        upstream_name:rootName,upstream_path:path.relative(cleanupDir,dir).replaceAll(path.sep,'/')||'.',
        ...(normalized.branch?{origin_branch:normalized.branch}:{})
      }:null);
      plan.push({dir,name:names[0],...(provenance?{provenance}:{})});
    }
    const {conflicts,hint:conflictHint,label:conflictLabel,warnings:collisionWarnings}=ingestConflicts(collisions);
    if(invalidNames)inputErrors.push({code:'invalid-name',message:`Cannot stage ${invalidUnitDirs.size} unit(s): ${invalidNames} invalid Skill name(s).`,hint:'Use lowercase letters and digits separated by single hyphens. Fix source names; for a single root, --rename <new-name> is available.'});
    if(inputErrors.length){
      if(opts.json)return emitFailure(command,inputErrors,{plan:plan.map(p=>({type:'stage',target:p.name})),warnings:collisionWarnings,data:{conflicts}});
      fail(inputErrors.map(error=>error.message+(error.hint?`\nTIP: ${error.hint}`:'')).join('\n'));
    }
    if(collisions.length&&!plan.length){
      const error={code:'all-collided',message:`Cannot stage ${conflicts.unit_count} unit(s): workspace name conflicts${conflictLabel}. ${conflictHint}`,hint:conflictHint};
      if(opts.json){
        return emitFailure(command,[error],{warnings:collisionWarnings,data:{conflicts}});
      }
      fail(error.message);
    }
    if(collisions.length){
      if(strict){
        const error={code:'strict-collision',message:`Cannot stage in --strict mode: ${conflicts.unit_count} unit(s) have workspace name conflicts${conflictLabel}. ${conflictHint}`,hint:conflictHint};
        if(opts.json){
          return emitFailure(command,[error],{warnings:collisionWarnings,plan:plan.map(p=>({type:'stage',target:p.name})),data:{conflicts}});
        }
        fail(error.message);
      }
      if(!opts.json)console.log(`WARN ${conflicts.unit_count} unit(s) skipped (partial staging): workspace name conflicts${conflictLabel}. ${conflictHint}`);
    }
    const sourceHash=copiedSourceHash(workDir);
    const archiveHash=normalized.kind==='zip'?hashFile(normalized.path):null;
    const stagingRef=(workspaceRecords,sourceDigest,template)=>planReference('ingest-from',{
      source:normalized.url||normalized.path||src,selected_skill:normalized.selectedSkill||null,kind:normalized.kind,source_ref:sourceRef,source_sha256:sourceDigest,archive_sha256:archiveHash,
      ...(packDigest?{pack_sha256:packDigest}:{}),
      category:opts.category||null,rename:opts.rename||null,strict,
      plan:plan.map(p=>p.name),collisions:collisions.map(c=>[c.type,c.name]),
      template,ingest_preferences:loadSettings().preferences?.ingest||{},
      registry:workspaceRecords.map(r=>[r.manifest?.name,r.manifestSha256]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
    });
    const ingestRef=(workspaceRecords,sourceDigest,template)=>installing?planReference('add install',{stage_ref:stagingRef(workspaceRecords,sourceDigest,template),workspace_root:root,plan:addInstallPlan(plan,template,opts)}):stagingRef(workspaceRecords,sourceDigest,template);
    const installPlan=installing?addInstallPlan(plan,tpl,opts):null;
    const planRef=ingestRef(rs,sourceHash,tpl);
    checkPlanReference(opts,planRef);
    // Scan the normalized candidate, not the raw source: what will be written is what the
    // owner reviews. The disposable copies are removed with the other temp directories.
    candidateTemps=[];
    for(const p of plan)candidateTemps.push(normalizedCandidate(p,{
      category:opts.category,
      prov:p.provenance||{layer:'external',origin,origin_url:prov0.origin_url,origin_ref:prov0.origin_ref},
      tpl
    }));
    const scanned=candidateTemps.map((temp,i)=>inspectUnit(candidateUnit(plan[i],temp))),review=scanReview(scanned,opts);
    // In text mode review.lines already prints every finding as a FINDING line; carrying
    // them as WARN lines too said the same thing twice. The JSON envelope keeps them.
    const scanWarnings=opts.json?review.warnings:review.warnings.filter(warning=>warning.type!=='scan-finding');
    const stageWarnings=[...scanWarnings,...jsonOnlyWarnings,...collisionWarnings];
    const preview={
      command,
      plan:[...plan.map((p,i)=>({type:'stage',target:p.name,detail:'skills/in-progress, lifecycle: in-progress, publication: private',...scanFields(scanned[i])})),...projectionPlan,...(installPlan||[])],
      warnings:stageWarnings,
      data:{plan_ref:planRef,source_ref:sourceRef||null,conflicts,...(installing?{workspace_root:root}: {})}
    };
    const lines=[
      `Will stage ${plan.length} skill unit(s) under skills/in-progress/ (lifecycle: in-progress, publication: private). ${installing?'Activation and harness installation follow in this plan.':'No harness sync, no activation.'}`,
      plan.map(r=>`  - ${r.name}`).join('\n'),...review.lines
    ];
    if(scanBlocked(command,opts,review,preview.plan,preview.data))return;
    if(await previewOrConfirm(opts,preview,`Stage ${plan.length} skill unit(s) from ${src}?${review.question}`,lines)!=='apply')return;
    const installLock=installing?actionLock('sync-runs/install.lock'):null;
    let lock,stagedUnits;
    try{
      lock=actionLock();
      if(lock){
        rs=records();tpl=manifestTemplate();
        const currentRef=ingestRef(rs,copiedSourceHash(workDir),tpl);
        if(installing&&currentRef!==planRef)fail('Plan changed; request a fresh preview');
        checkPlanReference(opts,currentRef);
      }
    stagedUnits=stageUnits(plan,{
      category:opts.category,
      tpl,
      rs,
      provenance:{layer:'external',origin,origin_url:prov0.origin_url,origin_ref:prov0.origin_ref},
      ledgerOrigin:origin,
      idPrefix:'ingestfrom',
      idSource:`${prov0.origin_url}\0${origin}`,
      scanOptions:opts
    });
    refreshProjections(stageWarnings);
    const staged=stagedUnits.length;
    if(installing){
      lock?.release();
      const result=await finishAddJourney(stagedUnits,opts,installPlan);
      if(opts.json)emit(envelope({command,actions:[...stagedUnits.map(unit=>({type:'stage',target:unit.name,result:unit.targetRel})),...result.actions],warnings:stageWarnings,data:{staged,collisions:collisions.length,conflicts,workspace_root:root,harness_folders:result.folders}}));
      return;
    }
    if(opts.json){
      const actions=stagedUnits.map(unit=>({type:'stage',target:unit.name,result:`${unit.targetRel}${unit.members?` (${unit.members} members)`:''}`}));
      emit(envelope({command,actions,warnings:stageWarnings,data:{staged,collisions:collisions.length,conflicts}}));
      return;
    }
    for(const unit of stagedUnits){
      console.log(`PASS staged ${unit.name} -> ${unit.targetRel}${unit.members?` (${unit.members} member(s) governed)`:''}`);
      if(unit.members>0&&prefs.ingest?.prefix_with_library_name&&!unit.name.endsWith('-library')){
        console.log(`NOTE library unit: ${unit.name} has ${unit.members} members. Preference 'prefix_with_library_name' is ON: consider a library-prefix on members (e.g. '${(unit.name.split('-')[0]||unit.name)}-<member>') for unambiguous harness invocation. Registry names are unchanged; the prefix applies at harness install via the bundle router.`);
      }
    }
    console.log(`PASS staged ${staged} skill unit(s) under skills/in-progress/. Run 'pitbox status' to review staged Skills.`);
    // move the source into ingest/processed/ (raw -> processed lifecycle)
    const rawRoot=path.join(root,'ingest','raw');
    const sourceIsRawDrop=fs.existsSync(rawRoot)&&fs.existsSync(src)&&fs.realpathSync(src).startsWith(fs.realpathSync(rawRoot)+path.sep);
    if(staged>0&&(origin==='zip'||origin==='directory')&&sourceIsRawDrop){
      const processedRoot=path.join(root,'ingest','processed');
      fs.mkdirSync(processedRoot,{recursive:true});
      const destSrc=path.join(processedRoot,path.basename(src));
      try{fs.renameSync(src,destSrc);console.log(`PASS source moved: ingest/raw/${path.basename(src)} -> ingest/processed/${path.basename(src)}`);}catch(e){console.log(`WARN could not move source to processed: ${e.message}`);}
      if(workDir&&fs.existsSync(workDir)&&fs.realpathSync(workDir).startsWith(fs.realpathSync(path.join(root,'ingest','raw')))){try{fs.rmSync(workDir,{recursive:true,force:true});}catch{}}
    }
    }finally{lock?.release();installLock?.release();}
    if(command==='add')await finishAddJourney(stagedUnits,opts);
  }catch(error){
    if(multiSkill&&!normalized.selectedSkill&&error.code==='scan-limit'&&error.message.includes('file limit'))error.message+='; retry with --skill <name> or a GitHub folder URL to select one Skill.';
    throw error;
  }finally{
    for(const temp of candidateTemps||[])cleanupTempDir(temp);
    if(packTemp)cleanupTempDir(packTemp);
    if(cleanupDir)cleanupTempDir(cleanupDir);
  }
}
function planHas(plan,name){return plan.some(p=>p.name===name);}
