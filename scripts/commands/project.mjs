// Project installs: copy reviewed workspace Skills into one project, check them and remove them again.
// No new state: the project copy is the record. Global installs stay with sync.mjs.
import fs from 'node:fs';
import {removePath} from '../lib/fs-safe.mjs';
import {installEnvWarning} from '../lib/history.mjs';
import os from 'node:os';
import path from 'node:path';
import {PACKAGE_DIR,SKILL_NAME_PATTERN,actionLock,checkPlanReference,opsAppend,planReference,previewCommand,previewOrConfirm,
  records,report,requireValidWorkspace,root} from '../lib/cli/core.mjs';
import {portableActiveSkills,sha256,validateWorkspace} from '../lib/workspace.mjs';
import {walkFiles,hashFile} from '../lib/hashing.mjs';
import {skipNonInstalledEntry} from '../lib/copy-set.mjs';
import {installTargetInfo} from '../lib/harness-paths.mjs';
import {renameWithRetry} from '../lib/concurrency.mjs';
import {replaceDirectoryFromCopy} from '../lib/directory-swap.mjs';
import {deleteSaved,discardBackup,leftoverWarnings,saveBackup} from '../lib/safe-delete.mjs';
import {sourceOf,sourceSelector} from '../lib/source-id.mjs';
import {assertAcceptedFindings,assertReviewedBytes,exactScanHash,inspectSkill,recordedApproval,scanReview} from '../lib/scan-state.mjs';
import {assertSyncEligible} from './sync.mjs';
import {isNetworkPath,projectCopyLocationProblem} from '../lib/backup-location.mjs';

export const PROJECT_FOLDERS={'claude-code':'.claude/skills',agents:'.agents/skills'};
const AGENT_ALIASES=new Set(['codex','opencode','pi','cursor','grok-build']);
const AGENTS_NOTE='In a project, Codex, OpenCode, Pi and Grok Build read .agents/skills.';
const GIT_HINT='Commit the project Skill folders to share these Skills with the project.';
const MAX_SKILLS=500;
const projectError=(code,message,hint)=>Object.assign(new Error(message),{code,hint});
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const real=dir=>fs.realpathSync.native(dir);
const locationContext={workspace:root,packageDir:PACKAGE_DIR};
const projectHint='Run the command inside a project folder, or use pitbox harness audit for global installs.';
function requireProjectCopyLocation(project,origin=project,{readOnly=false}={}){
  const problem=projectCopyLocationProblem(project,origin,locationContext,{allowLegacySystemFolders:readOnly});
  if(problem)throw projectError('project-dir-invalid',`Pitbox cannot manage project copies here because ${problem}.`,
    readOnly?projectHint:'Choose a local project outside reserved folders. If a copy already exists here, save it and manage it by hand.');
}
function projectPreview(project,args){
  const command=previewCommand({args});
  const relative=path.relative(process.cwd(),project).replaceAll(path.sep,'/');
  if(!relative)return command;
  const dir=relative.startsWith('../')||relative==='..'?relative:`./${relative}`;
  const scoped=path.isAbsolute(relative)?null:previewCommand({args:[...args,'--project-dir',dir]});
  return scoped||`From the project root, run ${command}.`;
}

// The copy an agent reads: the shared installed file set (no Pitbox manifest, no build clutter), as for global installs.
const skipCopy=skipNonInstalledEntry;
function copyFiles(dir,{all=false}={}){
  const files=new Map();let bytes=0;
  walkFiles(dir,(file,entry)=>{
    if(!entry.isFile())throw projectError('unsafe-path','The Skill folder contains a link or special file.','Remove the link after review, then preview again.');
    bytes+=fs.statSync(file).size;
    if(bytes>64*1024*1024)throw projectError('scan-limit','The Skill folder exceeds 64 MiB.','Reduce the Skill size, then preview again.');
    files.set(path.relative(dir,file).replaceAll(path.sep,'/'),{file,hash:hashFile(file)});
  },{skip:all?()=>false:skipCopy,maxDepth:32,maxFiles:10000});
  return files;
}
const fingerprint=files=>sha256(JSON.stringify([...files].map(([rel,row])=>[rel,row.hash]).sort(([a],[b])=>a<b?-1:a>b?1:0)));
function fileDiff(oldFiles,newFiles){
  const added=[],removed=[],changed=[];
  for(const [rel,row] of newFiles){if(!oldFiles.has(rel))added.push(rel);else if(oldFiles.get(rel).hash!==row.hash)changed.push(rel);}
  for(const rel of oldFiles.keys())if(!newFiles.has(rel))removed.push(rel);
  return {added:added.sort(),removed:removed.sort(),changed:changed.sort()};
}

// Project root: the nearest Git top level (a .git folder, or a .git file in a worktree), never above the home folder.
export function projectRoot(dir=process.cwd(),{readOnly=false}={}){
  if(isNetworkPath(dir))requireProjectCopyLocation(dir,dir,{readOnly});
  const start=path.resolve(dir);
  if(!fs.statSync(start,{throwIfNoEntry:false})?.isDirectory())throw projectError('project-dir-invalid','The project folder does not exist.','Pass an existing folder with --project-dir, or run the command inside the project.');
  const home=real(os.homedir());
  let candidate=real(start),found=null;
  for(let current=candidate;!same(current,home);){
    if(fs.existsSync(path.join(current,'.git'))){found=current;break;}
    const parent=path.dirname(current);
    if(parent===current)break;
    current=parent;
  }
  const project=found||candidate;
  if(same(project,home)){
    throw projectError('project-dir-invalid','The home folder is not a project: its Skill folders are the global ones.',projectHint);
  }
  requireProjectCopyLocation(project,project,{readOnly});
  return project;
}

// Every folder from the project root down to the Skill folder must be a real directory.
function targetFolder(project,target,{create=false,readOnly=false}={}){
  requireProjectCopyLocation(project,path.join(project,PROJECT_FOLDERS[target]),{readOnly});
  let current=project;
  for(const part of PROJECT_FOLDERS[target].split('/')){
    current=path.join(current,part);
    const stat=fs.lstatSync(current,{throwIfNoEntry:false});
    if(!stat){
      if(!create)return {dir:current,exists:false};
      fs.mkdirSync(current);
      continue;
    }
    if(stat.isSymbolicLink()||!stat.isDirectory()||!same(real(current),current))
      throw projectError('unsafe-path',`${PROJECT_FOLDERS[target]} in this project is a link, junction or file.`,'Replace it with an ordinary folder after review, then preview again.');
  }
  return {dir:current,exists:true,identity:folderIdentity(current)};
}

// fingerprint: the files an install writes; full: every file, so a delete or replace also binds files Pitbox never writes.
function copyState(folder,name){
  const dir=path.join(folder,name);
  const stat=fs.lstatSync(dir,{throwIfNoEntry:false});
  if(!stat)return {state:'missing',fingerprint:null,full:null,extra:[]};
  if(stat.isSymbolicLink()||!stat.isDirectory()||!fs.existsSync(path.join(dir,'SKILL.md')))return {state:'invalid',fingerprint:null,full:null,extra:[]};
  try{
    const files=copyFiles(dir),all=copyFiles(dir,{all:true});
    return {state:'present',fingerprint:fingerprint(files),full:fingerprint(all),files,extra:[...all.keys()].filter(rel=>!files.has(rel)).sort()};
  }catch{return {state:'invalid',fingerprint:null,full:null,extra:[]};}
}
// Identity of a project Skill folder: realpath plus device and inode, bound into each plan.
function folderIdentity(dir){
  const stat=fs.statSync(dir,{bigint:true,throwIfNoEntry:false});
  return stat?`${real(dir)}|${stat.dev}:${stat.ino}`:null;
}

export function canonicalProjectTarget(target){
  const id=String(target).trim();
  if(Object.hasOwn(PROJECT_FOLDERS,id))return id;
  if(AGENT_ALIASES.has(id))return 'agents';
  throw projectError('unsupported-target',`${id} is not a project target.`,'Use --target claude-code or --target agents.');
}
export function detectTargets(project){
  const has=rel=>fs.existsSync(path.join(project,rel));
  const existing=Object.keys(PROJECT_FOLDERS).filter(target=>has(PROJECT_FOLDERS[target]));
  if(existing.length)return existing;
  return [...(has('.claude')||has('CLAUDE.md')?['claude-code']:[]),...(has('.agents')||has('AGENTS.md')?['agents']:[])];
}
function resolveTargets(project,opts){
  if(opts.target!==undefined){
    const requested=String(opts.target).split(',').map(value=>value.trim()).filter(Boolean);
    if(!requested.length)throw projectError('targets-required','--target needs at least one target.','Use --target claude-code or --target agents.');
    const notes=requested.some(id=>AGENT_ALIASES.has(id))?[AGENTS_NOTE]:[];
    return {targets:[...new Set(requested.map(canonicalProjectTarget))].sort(),detected:false,notes};
  }
  const targets=detectTargets(project);
  if(!targets.length)throw projectError('targets-required','No agent folder was found in this project.','Choose the agent: --target claude-code or --target agents.');
  return {targets,detected:true,notes:[]};
}
const compatible=(record,target)=>{
  const declared=record.manifest?.targets||[];
  return target==='claude-code'?declared.includes('claude-code'):installTargetInfo('agents').visible_to.some(id=>declared.includes(id));
};

function selectSkills(names,opts,rs){
  const topLevel=record=>/^skills\/active\/[^/]+\/[^/]+$/.test(record.relDir);
  if(opts.source!==undefined){
    if(names.length)throw projectError('invalid-arguments','Choose Skill names or --source, not both.','Run pitbox project install --help.');
    const key=sourceSelector(opts.source);
    const selected=portableActiveSkills(rs).filter(record=>topLevel(record)&&record.manifest.enabled!==false&&sourceOf(record).source_id===key);
    if(!selected.length)throw projectError('not-found','No Active Skill in the workspace comes from that Source.',`Bring it into Pitbox first: pitbox add ${opts.source}, then activate it.`);
    return selected.sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name));
  }
  if(!names.length)throw projectError('invalid-arguments','Name at least one Skill or use --source.','Usage: pitbox project install <name...> | --source <owner/repo>');
  if(new Set(names).size!==names.length)throw projectError('invalid-arguments','Name each Skill once.','Remove the duplicate names.');
  return names.map(name=>{
    const record=SKILL_NAME_PATTERN.test(name)&&rs.find(other=>other.manifest?.name===name);
    if(!record)throw projectError('not-found',`No Skill named ${name} is in the workspace.`,
      `Find it with pitbox search ${name}, or add it from its Source. Usage: pitbox add <source>`);
    assertSyncEligible(record,rs);
    if(rs.some(other=>other!==record&&other.manifest?.name&&record.dir.startsWith(other.dir+path.sep)))
      throw projectError('bundle-member',`${name} belongs to a Bundle and installs with it.`,'Install the Bundle root instead.');
    return record;
  });
}

function installPlan(names,opts){
  const rs=records(),validation=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(validation,opts.json);
  const project=projectRoot(opts.projectDir);
  const {targets,detected,notes}=resolveTargets(project,opts);
  const selected=selectSkills(names,opts,rs);
  if(selected.length>MAX_SKILLS)throw projectError('too-many-skills',`One project install covers at most ${MAX_SKILLS} Skills.`,'Install the Skills in smaller groups by name.');
  const folders=Object.fromEntries(targets.map(target=>[target,targetFolder(project,target)]));
  const rows=[],skills=[],warnings=notes.map(message=>({type:'project-targets',message}));
  for(const record of selected){
    const name=record.manifest.name,files=copyFiles(record.dir),copy=fingerprint(files);
    skills.push({record,name,reviewed:exactScanHash(record.dir),copy});
    for(const target of targets){
      if(!compatible(record,target)){rows.push({name,target,type:'skip-incompatible',reason:`${name} does not declare an agent that reads ${PROJECT_FOLDERS[target]}.`});continue;}
      requireProjectCopyLocation(project,path.join(project,PROJECT_FOLDERS[target],name));
      const current=folders[target].exists?copyState(folders[target].dir,name):{state:'missing',fingerprint:null};
      const row={name,target,folder:PROJECT_FOLDERS[target],before:current.full,identity:folders[target].identity??null,copy};
      if(current.state==='missing')rows.push({...row,type:'install'});
      else if(current.state==='invalid')rows.push({...row,type:'skip-invalid',reason:'A link, file or folder without SKILL.md is in the way; Pitbox leaves it untouched.'});
      else if(current.fingerprint===copy)rows.push({...row,type:'current'});
      else if(opts.replace)rows.push({...row,type:'replace',diff:{...fileDiff(current.files,files),kept_in_backup:current.extra}});
      else rows.push({...row,type:'skip-differs',reason:'The project copy differs from Pitbox (outdated or edited here).',
        hint:projectPreview(project,['project','install',name,'--target',target,'--replace'])});
    }
  }
  const global=new Set();
  for(const {name} of skills)for(const target of targets){
    const info=installTargetInfo(target);
    if(info?.destination&&fs.existsSync(path.join(info.destination,name)))global.add(`${name} (${target})`);
  }
  if(global.size)warnings.push({type:'project-shadows-global',message:`Also installed globally: ${[...global].join(', ')}. The agent sees both copies.`});
  for(const row of rows)if(row.type.startsWith('skip-'))warnings.push({type:row.type,skill:row.name,target:row.target,message:`${row.name} -> ${row.folder||PROJECT_FOLDERS[row.target]}: ${row.reason}`,...(row.hint?{hint:row.hint}:{})});
  const plan_ref=planReference('project install',{project,targets,folders:targets.map(target=>folders[target].identity),replace:!!opts.replace,rows:rows.map(({name,target,type,before,identity,copy})=>({name,target,type,before,identity,copy})),skills:skills.map(({name,reviewed,copy})=>({name,reviewed,copy}))});
  return {project,targets,detected,rows,skills,warnings,plan_ref,validation};
}

const publicRow=({name,target,folder,type,reason,diff})=>({type,target:`${name} -> ${folder||PROJECT_FOLDERS[target]}`,skill:name,agent_target:target,...(reason?{reason}:{}),...(diff?{diff}:{})});
const warningLine=({message,hint})=>`WARN ${message}${hint?' '+hint:''}`;
const outcomeLines=items=>items.filter(item=>item.status==='failed'||item.status==='skipped').map(item=>{
  const reason=item.error?`${item.error.message} ${item.error.hint}`:item.reason;
  return `${item.status.toUpperCase()} ${item.skill} -> ${PROJECT_FOLDERS[item.target]}: ${reason}`;
});

// An interrupted run leaves its staging copy (workspace bytes, swept after one hour) or a swap folder that may hold
// the replaced project copy. Pitbox deletes only staging and names a swap folder for review: its bytes are also in the
// verified backup of that replace.
function sweepLeftovers(folder,target,warnings){
  for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
    const kind=entry.isDirectory()&&entry.name.match(/^\.pitbox-(install|swaps)-[A-Za-z0-9]+$/)?.[1];
    const dir=kind&&path.join(folder,entry.name);
    if(!kind||Date.now()-fs.lstatSync(dir).mtimeMs<=3600000)continue;
    if(kind==='install')removePath(dir,{recursive:true,force:true});
    else if(!warnings.some(warning=>warning.path===dir))warnings.push({type:'project-leftover',path:dir,
      message:`An interrupted project install left ${entry.name} in ${PROJECT_FOLDERS[target]}; it may hold a replaced copy.`,
      hint:'The replaced copy is also in its verified backup. Delete that folder after review.'});
  }
}
function writeCopy(project,row,skill,warnings){
  requireProjectCopyLocation(project,path.join(project,PROJECT_FOLDERS[row.target],row.name));
  const target=targetFolder(project,row.target,{create:true}),folder=target.dir;
  sweepLeftovers(folder,row.target,warnings);
  if(row.identity&&target.identity!==row.identity)throw projectError('plan-stale','The project Skill folder changed after the preview.','Preview the project install again.');
  const destination=path.join(folder,row.name);
  const staging=fs.mkdtempSync(path.join(folder,'.pitbox-install-'));
  try{
    assertAcceptedFindings(skill.record.dir,row.name,{expectedHash:skill.reviewed});
    for(const [rel,{file}] of copyFiles(skill.record.dir)){
      const out=path.join(staging,...rel.split('/'));
      fs.mkdirSync(path.dirname(out),{recursive:true});
      fs.copyFileSync(file,out);
    }
    if(fingerprint(copyFiles(staging))!==row.copy)throw projectError('plan-stale','The Skill changed while it was copied.','Preview the project install again.');
    assertReviewedBytes(skill.record.dir,row.name,skill.reviewed);
    const now=copyState(folder,row.name);
    if((now.full??null)!==(row.before??null)||row.type==='install'&&now.state!=='missing')throw projectError('plan-stale','The project copy changed after the preview.','Preview the project install again.');
    if(row.type==='install')renameWithRetry(staging,destination);
    else{
      const backup=saveBackup(root,{path:destination,name:row.name,label:`project-${row.target}`,replace:true});
      // A fresh, exclusive swap folder: a planted .pitbox-swaps link cannot redirect the swap.
      const swaps=fs.mkdtempSync(path.join(folder,'.pitbox-swaps-'));
      try{
        const result=replaceDirectoryFromCopy({source:staging,destination,stagingRoot:swaps,copy:renameWithRetry});
        if(result.cleanupWarning)throw projectError('failed',`The copy was replaced, but cleanup failed: ${path.basename(swaps)} remains in ${PROJECT_FOLDERS[row.target]}.`,'Delete that folder after review.');
      }catch(error){
        // The verified backup holds the replaced copy; the output names it. A path inside the swap folder that the
        // swap's own message may name is deleted below, so the message names the verified backup instead.
        const reason=String(error.message).split(/[;:]/)[0];
        throw Object.assign(error,{steps:backup?[backup]:[],
          message:backup?`${reason}. The replaced copy is saved in the verified backup "${backup.backup}".`:error.message});
      }finally{removePath(swaps,{recursive:true,force:true});}
      return backup;
    }
    return null;
  }finally{removePath(staging,{recursive:true,force:true});}
}

async function installCommand(names,opts){
  const reviewed=installPlan(names,opts);
  const units=reviewed.skills.map(({record,name})=>inspectSkill(record.dir,name));
  const review=scanReview(units,opts,{beforeSync:true});
  const plan=reviewed.rows.map(publicRow);
  const data={project:path.basename(reviewed.project),targets:reviewed.targets.map(target=>({target,folder:PROJECT_FOLDERS[target]})),
    targets_detected:reviewed.detected,
    skills:reviewed.skills.map(skill=>skill.name),counts:countBy(reviewed.rows)};
  const writes=reviewed.rows.filter(row=>row.type==='install'||row.type==='replace');
  const writingNames=new Set(writes.map(row=>row.name));
  // A .env file in a copied Skill is copied like every other file; preview and apply name it (plan 0.1.1).
  const envFile=installEnvWarning(root,reviewed.skills.filter(skill=>writingNames.has(skill.name)).map(skill=>skill.record.dir));
  const warnings=[...reviewed.warnings,...review.warnings,...(envFile?[envFile]:[])];
  for(const {dir,name,hash,scan} of units){
    if(!writingNames.has(name)||!scan.summary.high||review.errors.some(error=>error.skill===name&&error.code==='scan-high')
      ||recordedApproval(dir,name,hash,scan))continue;
    review.errors.push({code:'scan-high',skill:name,message:`${name} has High findings without approval for these bytes.`,
      hint:`Ask the owner to review with pitbox scan ${name} and resolve the findings, then preview the project install again.`});
  }
  if(review.errors.length){
    process.exitCode=1;
    report(opts,{command:'project install',plan,errors:review.errors,warnings,data},
      [...review.notableLines,...review.errors.map(error=>`BLOCK ${error.message} ${error.hint??''}`.trim())]);
    return;
  }
  checkPlanReference(opts,reviewed.plan_ref);
  if(writes.length)data.plan_ref=reviewed.plan_ref;
  const lines=[
    `Project ${data.project}: ${reviewed.targets.map(target=>PROJECT_FOLDERS[target]).join(', ')}${reviewed.detected?' (detected)':''}`,
    ...plan.map(step=>`PLAN ${step.type}: ${step.target}${step.reason?`: ${step.reason}`:''}${step.diff?`: +${step.diff.added.length} ~${step.diff.changed.length} -${step.diff.removed.length} files`:''}`),
    ...warnings.filter(w=>w.type!=='scan-finding').map(warningLine),...review.notableLines
  ];
  if(!writes.length){
    const errors=reviewed.rows.filter(row=>row.type.startsWith('skip-')).map(row=>({code:row.type,skill:row.name,message:`${row.name} -> ${row.folder||PROJECT_FOLDERS[row.target]}: ${row.reason}`,hint:row.hint||'Review the project folder, then preview again.'}));
    if(errors.length)process.exitCode=1;
    report(opts,{command:'project install',plan,errors,warnings,data:{...data,items:[]}},[...lines,errors.length?'Nothing copied.':'Nothing to copy: every copy is current.']);
    return;
  }
  if(opts.yes&&!opts.expect)throw projectError('plan-stale','A project install needs a reviewed plan reference.','Preview it, then apply with --yes --expect <plan_ref>.');
  if(!(opts.json&&opts.yes)&&await previewOrConfirm(opts,{command:'project install',plan,warnings,data},`Copy ${writes.length} Skill folder(s) into ${data.project}?${review.question}`,lines)!=='apply')return;
  let installLock=null,workspaceLock=null;
  try{
    installLock=actionLock('sync-runs/install.lock');workspaceLock=actionLock();
    const fresh=installPlan(names,opts);
    if(fresh.plan_ref!==(opts.expect||reviewed.plan_ref))throw projectError('plan-stale','The project install plan changed after the preview.','Preview the project install again.');
    const skills=new Map(fresh.skills.map(skill=>[skill.name,skill]));
    const items=[],actions=[];
    for(const row of fresh.rows){
      if(row.type!=='install'&&row.type!=='replace'){items.push({skill:row.name,target:row.target,status:row.type==='current'?'unchanged':'skipped',...(row.reason?{reason:row.reason}:{})});continue;}
      try{
        const backup=writeCopy(fresh.project,row,skills.get(row.name),warnings);
        items.push({skill:row.name,target:row.target,status:'succeeded',restore:backup?[backup]:[]});
        actions.push({type:row.type,target:`${row.name} -> ${PROJECT_FOLDERS[row.target]}`,result:'completed',
          ...(backup?{backup_dir:backupDir(backup)}:{})});
      }catch(error){
        const failure={code:error.code||'failed',message:error.hint?error.message:'Pitbox could not copy this Skill.',hint:error.hint||'Preview the project install again.'};
        items.push({skill:row.name,target:row.target,status:'failed',error:failure,restore:error.steps||[]});
      }
    }
    const failed=items.filter(item=>item.status==='failed'||item.status==='skipped');
    opsAppend({command:'project install',skill:[...new Set(actions.map(action=>action.target.split(' ')[0]))].join(','),harnesses:fresh.targets,result:failed.length?1:0});
    if(failed.length)process.exitCode=1;
    report(opts,{command:'project install',actions,errors:rowErrors(items),warnings,data:{...data,items}},
      [`${failed.length?'WARN':'PASS'} copied ${actions.length} Skill folder(s) into ${data.project}.`,...restoreLines(items),
        ...outcomeLines(items),GIT_HINT]);
  }finally{workspaceLock?.release();installLock?.release();}
}
const backupDir=step=>path.relative(root,step.backup).replaceAll(path.sep,'/');
const restoreLines=items=>{
  const steps=items.flatMap(item=>item.restore||[]);
  if(!steps.length)return [];
  return ['Project copies were saved first. Run the restore command for the folder, then the Next: line it prints:',
    ...steps.map(step=>`RESTORE ${step.origin}: ${step.command}`)];
};
// The workspace side of a project copy: active, off, retired, inbox, or removed when no workspace Skill has the name.
function workspaceState(record){
  if(!record)return 'removed';
  const lifecycle=record.manifest.lifecycle;
  if(lifecycle==='active')return record.manifest.enabled===false?'off':'active';
  return lifecycle==='deprecated'?'retired':lifecycle||'unknown';
}
// Every skipped or failed row is an error, so ok and the exit code agree.
const rowErrors=items=>items.filter(item=>item.status==='failed'||item.status==='skipped').map(item=>item.error?{...item.error,skill:item.skill}:{code:'skipped',skill:item.skill,message:`${item.skill} -> ${PROJECT_FOLDERS[item.target]}: ${item.reason}`,hint:'Review the project folder, then preview again.'});
function countBy(rows){const counts={};for(const row of rows)counts[row.type]=(counts[row.type]||0)+1;return counts;}

const addPath=(project,rel)=>{
  const relative=path.relative(process.cwd(),path.join(project,...rel.split('/'))).replaceAll(path.sep,'/');
  // Another drive gives an absolute path: fall back to the project-relative folder (run it from the project root).
  if(path.isAbsolute(relative)||/^[A-Za-z]:/.test(relative))return `./${rel}`;
  return relative.startsWith('.')?relative:`./${relative}`;
};
// Folder names come from the project; only plain names become a runnable command.
const SAFE_ARG=/^[A-Za-z0-9._/-]+$/;
export function projectStatus(opts,project=projectRoot(opts.projectDir,{readOnly:true})){
  const rs=records();
  const byName=new Map(rs.filter(record=>record.manifest?.name).map(record=>[record.manifest.name,record]));
  const items=[];
  for(const target of Object.keys(PROJECT_FOLDERS)){
    const folder=targetFolder(project,target,{readOnly:true});
    if(!folder.exists)continue;
    for(const entry of fs.readdirSync(folder.dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      if(entry.name.startsWith('.'))continue;
      const location=path.join(folder.dir,entry.name);
      const reserved=projectCopyLocationProblem(project,location,locationContext);
      if(reserved)requireProjectCopyLocation(project,location,{readOnly:true});
      const rel=`${PROJECT_FOLDERS[target]}/${entry.name}`,state=copyState(folder.dir,entry.name),record=byName.get(entry.name);
      let row;
      if(state.state==='invalid')row={state:'invalid',next:'Inspect this folder by hand; Pitbox does not change it.'};
      else if(!record){
        const add_path=addPath(project,rel);
        row={state:'not-in-pitbox',add_path,next:SAFE_ARG.test(add_path)?`pitbox add ${add_path}`:'pitbox add <add_path> (quote the path for your shell)'};
      }else{
        let workspace=null;try{workspace=fingerprint(copyFiles(record.dir));}catch{}
        row=workspace===state.fingerprint&&!state.extra.length?{state:'current',next:null}
          :{state:'differs',...(state.extra.length?{extra_files:state.extra.slice(0,20)}:{}),
            next:projectPreview(project,['project','install',entry.name,'--target',target,'--replace'])};
      }
      const workspace_state=workspaceState(record);
      if(record&&workspace_state!=='active'&&['current','differs'].includes(row.state)&&SKILL_NAME_PATTERN.test(entry.name)){
        const args=['project','remove',entry.name,'--target',target,...(row.state==='differs'?['--force']:[])];
        row.next=projectPreview(project,args);
      }
      if(reserved)row.next='Save a copy and remove this folder by hand.';
      items.push({skill:entry.name,target,folder:rel,...row,workspace_state});
    }
  }
  const counts={};for(const item of items)counts[item.state]=(counts[item.state]||0)+1;
  return {project:path.basename(project),items,counts};
}
function statusCommand(opts){
  const project=projectRoot(opts.projectDir,{readOnly:true});
  const data=projectStatus(opts,project);
  const warnings=leftoverWarnings(root,undefined,{project});
  const lines=[`Project ${data.project}: ${data.items.length} Skill folder(s)`,
    ...data.items.map(item=>`${item.state.toUpperCase().padEnd(13)} ${item.folder} (workspace ${item.workspace_state.toUpperCase()})`
      + (item.next?`  Next: ${item.next}`:''))];
  if(!data.items.length)lines.push('No Skills in .claude/skills or .agents/skills. Usage: pitbox project install <name...>');
  report(opts,{command:'project status',data,warnings},[...lines,...warnings.map(w=>`WARN ${w.message} ${w.hint}`)]);
}

function removalPlan(names,opts){
  if(!names.length)throw projectError('invalid-arguments','Name at least one Skill to remove from the project.','Usage: pitbox project remove <name...>');
  const rs=records(),project=projectRoot(opts.projectDir);
  const targets=opts.target!==undefined?[...new Set(String(opts.target).split(',').map(value=>value.trim()).filter(Boolean).map(canonicalProjectTarget))].sort():Object.keys(PROJECT_FOLDERS);
  const rows=[];
  for(const name of names){
    if(!SKILL_NAME_PATTERN.test(name))throw projectError('not-found',`${name} is not a valid Skill name.`,'Check the name with pitbox project status.');
    const record=rs.find(other=>other.manifest?.name===name);
    let source=null;try{source=record&&copyFiles(record.dir);}catch{}
    const workspace=source&&fingerprint(source);
    for(const target of targets){
      const folder=targetFolder(project,target);
      if(!folder.exists)continue;
      const state=copyState(folder.dir,name);
      if(state.state==='missing')continue;
      requireProjectCopyLocation(project,path.join(folder.dir,name));
      const row={name,target,folder:PROJECT_FOLDERS[target],before:state.full,identity:folder.identity};
      const forceHint=()=>projectPreview(project,['project','remove',name,'--target',target,'--force']);
      if(state.state==='invalid')rows.push({...row,type:'skip-invalid',reason:'Not a Skill folder Pitbox can verify; left untouched.'});
      else if(!record&&opts.force)rows.push({...row,type:'remove-orphan',diff:{extra:state.extra}});
      else if(!record)rows.push({...row,type:'skip-not-in-pitbox',
        reason:'No workspace Skill has this name, so Pitbox has nothing to compare it with.',
        hint:forceHint()});
      else if(state.fingerprint===workspace&&!state.extra.length)rows.push({...row,type:'remove'});
      else if(opts.force)rows.push({...row,type:'remove-differs',diff:{...(source?fileDiff(state.files,source):{}),extra:state.extra}});
      else rows.push({...row,type:'skip-differs',
        reason:state.fingerprint===workspace?`The project copy has extra files (${state.extra.slice(0,3).join(', ')}).`
          :'The project copy differs from Pitbox.',hint:forceHint()});
    }
  }
  if(!rows.length)throw projectError('not-found','None of these Skills is in this project.','Check the names with pitbox project status.');
  const plan_ref=planReference('project remove',{project,force:!!opts.force,rows:rows.map(({name,target,type,before,identity})=>({name,target,type,before,identity}))});
  return {project,rows,plan_ref};
}
// Back the reviewed copy up where it is, check that it still holds the reviewed bytes, then delete it all or nothing
// (safe-delete). Nothing is moved or deleted before the backup exists and passed its verification.
function isolateAndRemove(project,row){
  const folder=targetFolder(project,row.target).dir,destination=path.join(folder,row.name);
  requireProjectCopyLocation(project,destination);
  const unchanged=()=>folderIdentity(folder)===row.identity&&copyState(folder,row.name).full===row.before;
  if(!unchanged())throw projectError('plan-stale','The project copy changed after the preview.','Preview the removal again.');
  const step=saveBackup(root,{path:destination,name:row.name,label:`project-${row.target}`});
  if(!unchanged()){
    discardBackup(step);
    throw projectError('plan-stale','The project copy changed during removal; nothing was deleted.','Preview the removal again.');
  }
  try{return deleteSaved(step);}
  catch(error){
    if(error.whole)discardBackup(step);else error.steps=[step];
    throw error;
  }
}
async function removeCommand(names,opts){
  const reviewed=removalPlan(names,opts);
  checkPlanReference(opts,reviewed.plan_ref);
  const plan=reviewed.rows.map(publicRow);
  const data={plan_ref:reviewed.plan_ref,project:path.basename(reviewed.project)};
  const warnings=reviewed.rows.filter(row=>row.type.startsWith('skip-')).map(row=>({type:row.type,skill:row.name,target:row.target,message:`${row.name} -> ${row.folder}: ${row.reason}`,...(row.hint?{hint:row.hint}:{})}));
  const deletes=reviewed.rows.filter(row=>row.type.startsWith('remove'));
  const lines=[...plan.flatMap(step=>[`PLAN ${step.type}: ${step.target}${step.reason?`: ${step.reason}`:''}`,
    ...(step.diff?.extra?.length?[`  Extra files to back up: ${step.diff.extra.join(', ')}`]:[])]),...warnings.map(warningLine)];
  if(!deletes.length){process.exitCode=1;report(opts,{command:'project remove',plan,errors:warnings.map(w=>({code:w.type,skill:w.skill,message:w.message,hint:w.hint||'Review the project folder, then preview again.'})),warnings,data:{...data,items:[]}},[...lines,'Nothing removed.']);return;}
  if(opts.yes&&!opts.expect)throw projectError('plan-stale','Removing project copies needs a reviewed plan reference.','Preview it, then apply with --yes --expect <plan_ref>.');
  if(!(opts.json&&opts.yes)&&await previewOrConfirm(opts,{command:'project remove',plan,warnings,data},`Delete ${deletes.length} Skill folder(s) from ${data.project}?`,lines)!=='apply')return;
  let workspaceLock=null;
  try{
    workspaceLock=actionLock();
    const fresh=removalPlan(names,opts);
    if(fresh.plan_ref!==(opts.expect||reviewed.plan_ref))throw projectError('plan-stale','The project removal plan changed after the preview.','Preview the removal again.');
    const actions=[],items=[];
    for(const row of fresh.rows){
      if(!row.type.startsWith('remove')){items.push({skill:row.name,target:row.target,status:'skipped',reason:row.reason});continue;}
      try{
        const backup=isolateAndRemove(fresh.project,row);
        items.push({skill:row.name,target:row.target,status:'succeeded',restore:backup?[backup]:[]});
        actions.push({type:'remove',target:`${row.name} -> ${row.folder}`,result:'removed',...(backup?{backup_dir:backupDir(backup)}:{})});
      }catch(error){
        const failure={code:error.code||'failed',message:error.hint?error.message:'Pitbox could not remove this copy.',hint:error.hint||'Preview the removal again.'};
        items.push({skill:row.name,target:row.target,status:'failed',error:failure,restore:error.steps||[]});
      }
    }
    const failed=items.filter(item=>item.status!=='succeeded');
    opsAppend({command:'project remove',skill:[...new Set(fresh.rows.map(row=>row.name))].join(','),harnesses:[...new Set(fresh.rows.map(row=>row.target))],result:failed.length?1:0});
    if(failed.length)process.exitCode=1;
    report(opts,{command:'project remove',actions,errors:rowErrors(items),warnings,data:{...data,items}},
      [`${failed.length?'WARN':'PASS'} removed ${actions.length} Skill folder(s) from ${data.project}; the workspace was not changed.`,
        ...restoreLines(items),...outcomeLines(items),GIT_HINT]);
  }finally{workspaceLock?.release();}
}

export async function projectCommand(sub,names,opts){
  if(sub==='install')return installCommand(names,opts);
  if(sub==='status')return statusCommand(opts);
  if(sub==='remove')return removeCommand(names,opts);
  throw projectError('invalid-arguments','Use pitbox project install, status or remove.','Run pitbox project --help.');
}
