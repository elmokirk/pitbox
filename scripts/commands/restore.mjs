// pitbox restore <backup>: the second half of the backups Pitbox prints before it deletes or replaces bytes.
// Puts verified bytes back at their original path; other content there is replaced only with --replace,
// which first saves it as its own backup.
import fs from 'node:fs';
import path from 'node:path';
import {leftoverWarnings,readBackup,removeWithBackup,sameRecord,treeRecord} from '../lib/safe-delete.mjs';
import {restoreInstall} from '../lib/target-install.mjs';
import {removePath} from '../lib/fs-safe.mjs';
import {renameWithRetry} from '../lib/concurrency.mjs';
import {installTargets} from '../lib/harness-paths.mjs';
import {LIFECYCLES} from '../lib/workspace.mjs';
import {PROJECT_FOLDERS} from './project.mjs';
import {isNetworkPath,isPackExportFolder,packCopyLocationProblem,
  projectCopyLocationProblem} from '../lib/backup-location.mjs';
import {PACKAGE_DIR,actionLock,checkPlanReference,fail,opsAppend,planReference,previewOrConfirm,records,report,root} from '../lib/cli/core.mjs';

const USAGE='pitbox restore <backup> [--replace] [--yes --expect <plan_ref>]';
const failure=(code,message,hint)=>Object.assign(new Error(message),{code,hint});
const inside=(parent,child)=>{const rel=path.relative(parent,child);return Boolean(rel)&&!rel.startsWith('..')&&!path.isAbsolute(rel);};
const lstat=target=>fs.lstatSync(target,{throwIfNoEntry:false});
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const real=dir=>{try{return fs.realpathSync.native(dir);}catch{return null;}};

function locate(given){
  if(!given)fail(`Usage: ${USAGE}`);
  const candidates=[path.resolve(given),path.resolve(root,given)];
  return candidates.find(candidate=>lstat(candidate))||candidates[0];
}

// A restore writes only where Pitbox itself backs up: a Skill folder of this workspace, a configured agent folder,
// a project's Skill folder, or a Pack export folder. The parent folder must exist and resolve to itself (or, for an
// agent folder, to the configured folder): a link or junction on the way never redirects the write.
function allowedOrigin(record){
  const origin=path.resolve(record.origin),parent=path.dirname(origin),name=path.basename(origin);
  const refuse=reason=>failure('backup-invalid',`Pitbox does not restore to "${origin}": ${reason}`,
    record.label==='pack-export'?'Copy the files from the backup folder by hand. Pack exports restore only outside the workspace, package, '
      +'agent folders, AppData, Library, hidden home folders.'
      :'Pitbox restores only into the workspace Skill folders, the configured agent folders and project Skill folders.');
  const project=record.label.match(/^project-(.+)$/)?.[1];
  if((project||record.label==='pack-export')&&isNetworkPath(record.origin))throw refuse('it is on a network or extended device path.');
  if(!lstat(parent)?.isDirectory())throw failure('restore-conflict',`The folder that held "${origin}" no longer exists.`,
    'Create the parent folder (for example reinstall the agent), then run the command again.');
  const resolved=real(parent);
  const skills=path.join(root,'skills'),rel=path.relative(skills,origin).split(path.sep);
  if(record.label==='workspace'){
    if(!inside(skills,origin)||rel.length!==3||!LIFECYCLES.includes(rel[0])||name!==record.name)throw refuse('not a Skill folder of this workspace.');
    if(!resolved||!same(resolved,path.join(real(skills)||skills,rel[0],rel[1])))throw refuse('a link or junction redirects the folder.');
    return origin;
  }
  const target=installTargets().find(entry=>entry.id===record.label);
  if(target){
    if(name!==record.name||!same(parent,path.resolve(target.destination)))throw refuse(`not the ${target.id} agent folder.`);
    if(!resolved||!same(resolved,real(target.destination)||''))throw refuse('a link or junction redirects the folder.');
    return origin;
  }
  const context={workspace:root,packageDir:PACKAGE_DIR};
  if(project&&Object.hasOwn(PROJECT_FOLDERS,project)){
    const shape=PROJECT_FOLDERS[project].split('/');
    if(name!==record.name||!shape.every((part,i)=>same(parent.split(path.sep).at(i-shape.length),part)))
      throw refuse(`not a ${PROJECT_FOLDERS[project]} folder of a project.`);
    const projectRoot=path.resolve(parent,...shape.map(()=>'..'));
    const problem=projectCopyLocationProblem(projectRoot,record.origin,context);
    if(problem)throw refuse(problem+'.');
    if(!resolved||!same(resolved,parent))throw refuse('a link or junction redirects the folder.');
    return origin;
  }
  if(record.label==='pack-export'&&record.kind==='dir'&&record.files['skillpack.yaml']?.type==='file'){
    const problem=packCopyLocationProblem(record.origin,context,{restore:true});
    if(problem)throw refuse(problem+'.');
    return origin;
  }
  throw refuse(`Pitbox never backs up a "${record.label}" folder there.`);
}

function restorePlan(given,opts){
  const {backup,record}=readBackup(root,locate(given));
  const origin=allowedOrigin(record);
  const existing=lstat(origin);
  if(existing&&record.label==='pack-export'&&!isPackExportFolder(origin)){
    throw failure('restore-conflict',`"${origin}" holds content that is not a Pack export.`,
      'Move the existing content aside by hand, then preview the restore again.');
  }
  const current=existing?treeRecord(origin):null;
  const identical=current&&sameRecord(current,record.files);
  if(current&&!identical&&!opts.replace)throw failure('restore-conflict',
    `"${origin}" holds other content than the backup.`,
    `Run the same command with --replace: Pitbox then saves the current content as its own backup first. Backup: ${backup}.`);
  if(record.label==='workspace'&&!identical){
    const twin=records().find(other=>other.manifest?.name===record.name&&!same(path.resolve(other.dir),origin));
    if(twin)throw failure('restore-conflict',`The workspace already holds a Skill named ${record.name} at ${twin.relDir}.`,
      `Remove or rename that Skill first (pitbox remove ${record.name}), then run the command again.`);
  }
  const action=identical?'already-restored':current?'replace':'restore';
  const diff=action==='replace'?{
    added:Object.keys(record.files).filter(file=>file&&!Object.hasOwn(current,file)),
    changed:Object.keys(record.files).filter(file=>file&&Object.hasOwn(current,file)&&!sameRecord(current[file],record.files[file])),
    removed:Object.keys(current).filter(file=>file&&!Object.hasOwn(record.files,file))
  }:null;
  const plan=[
    ...(action==='replace'?[{type:'backup',target:origin,detail:'save the current content, then replace it'}]:[]),
    {type:action==='already-restored'?'unchanged':'restore',target:origin,detail:`from ${backup}`,...(diff?{diff}:{})}
  ];
  const plan_ref=planReference('restore',{backup,files:record.files,origin,current,replace:Boolean(opts.replace)});
  return {backup,record,origin,action,plan,plan_ref};
}

// The restore code that sync already uses (restoreInstall: verified staging copy, then one rename) writes into a
// fresh sibling first; only a copy that equals the record is renamed to the origin, after the parent folder was
// checked again (no link swapped in since the plan). A difference never reaches the origin.
function putBack({backup,record,origin}){
  const parent=path.dirname(origin),ready=path.join(parent,`.pitbox-restore-${path.basename(origin)}-${Date.now().toString(16)}`);
  restoreInstall(ready,backup,root);
  try{
    const got=treeRecord(ready);
    if(!sameRecord(got,record.files))throw failure('restore-unverified',
      `The restored copy differs from the backup record; nothing was written to "${origin}".`,
      'Check free disk space and programs that change files during a copy, then run the command again.');
    if(!same(real(parent)||'',fs.realpathSync.native(path.dirname(ready))))throw failure('backup-invalid',
      `The folder that holds "${origin}" changed during the restore; nothing was written there.`,'Check the folder, then run the command again.');
    renameWithRetry(ready,origin);
  }finally{if(lstat(ready))removePath(ready,{recursive:true,force:true});}
}

export async function restoreCommand(given,opts){
  globalThis.__jsonCommand='restore';
  const reviewed=restorePlan(given,opts);
  checkPlanReference(opts,reviewed.plan_ref);
  const data={plan_ref:reviewed.plan_ref,backup:reviewed.backup,origin:reviewed.origin,action:reviewed.action};
  const lines=reviewed.plan.map(step=>`PLAN ${step.type}: ${step.target} (${step.detail})`);
  if(opts.yes&&!opts.expect)
    throw failure('plan-stale','Restore needs a reviewed plan reference.',
      'Preview the restore, then apply it with --yes --expect <plan_ref>.');
  const warnings=reviewed.action==='replace'?[{type:'restore-replace',
    message:'This restore replaces local changes. Review the files listed in the preview.'}]:[];
  const preview={command:'restore',plan:reviewed.plan,data,warnings};
  if(!(opts.json&&opts.yes)&&await previewOrConfirm(opts,preview,'Restore this backup?',lines)!=='apply')return;
  const lock=actionLock();
  try{
    const fresh=restorePlan(given,opts);
    if(fresh.plan_ref!==(opts.expect||reviewed.plan_ref))
      throw failure('plan-stale','The restore plan changed after the preview.','Preview the restore again.');
    const restore=[];
    if(fresh.action==='replace'){
      const step=removeWithBackup(root,{path:fresh.origin,name:fresh.record.name,label:fresh.record.label,replace:true});
      if(step)restore.push(step);
    }
    try{if(fresh.action!=='already-restored')putBack(fresh);}
    catch(error){
      // The content replaced in this run is only in its own backup now: the error names it.
      if(restore.length)error.hint=`${error.hint||''} The replaced content is saved; put it back with: ${restore[0].command}`.trim();
      throw error;
    }
    const warnings=leftoverWarnings(root,fresh.record.name);
    if(inside(path.join(root,'skills'),fresh.origin)){
      try{(await import('./registry.mjs')).refreshProjections(warnings,{quiet:opts.json});}
      catch(error){
        const message=`Restored; the registry index was not refreshed: ${error.message}`;
        warnings.push({type:'projection',message,hint:'Run pitbox registry build.'});
      }
    }
    opsAppend({command:'restore',skill:fresh.record.name,harnesses:[],result:0});
    const unchanged=fresh.action==='already-restored';
    report(opts,{command:'restore',actions:[{type:'restore',target:fresh.origin,result:unchanged?'unchanged':'restored'}],warnings,
      data:{...data,restore}},
    [unchanged?`PASS ${fresh.origin} already holds the backup's bytes.`:`PASS restored ${fresh.origin} from ${fresh.backup}.`,
      ...restore.flatMap(step=>['The replaced content was saved first. To put it back, run:',`RESTORE ${step.origin}: ${step.command}`])]);
  }finally{lock.release();}
}
