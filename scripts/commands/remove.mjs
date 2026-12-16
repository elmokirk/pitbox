import path from 'node:path';
import fs from 'node:fs';
import {deleteSaved,discardBackup,leftoverWarnings,sameRecord,saveBackup,treeRecord} from '../lib/safe-delete.mjs';
import {installerServed,uninstallTarget} from '../lib/install-source.mjs';
import {committedCopy} from '../lib/history.mjs';
import {actionLock,checkPlanReference,fail,isLegacyInstallId,opsAppend,planReference,previewOrConfirm,records,report,requireValidWorkspace,root} from '../lib/cli/core.mjs';
import {bundleHash,validateWorkspace} from '../lib/workspace.mjs';
import {directoryIdentity,scanTargetInstallations,targetScopes} from '../lib/harness-paths.mjs';
import {batchError,batchItem,newBatchReceipt,saveBatchReceipt} from '../lib/batch-receipt.mjs';
import {applyPack,packPlan,readPacks} from '../lib/packs.mjs';
import {activationSourceDigest} from './lifecycle.mjs';
import {assessFolderTarget,observedTargetInstall} from './harness.mjs';
import {projectionPlan,refreshProjections} from './registry.mjs';
import {sourceOf,sourceSelector} from '../lib/source-id.mjs';

const PROJECT_COPIES={type:'project-copies',
  message:'Project copies may remain: Pitbox does not track them. If you installed this Skill into a project, remove that copy there.',
  hint:'Inside that project, pitbox project status prints the remove command for each copy.'};
const restoreLine=step=>`RESTORE ${step.origin}: ${step.command}`;
const removeError=(code,message,hint)=>Object.assign(new Error(message),{code,hint});

const within=(parent,child)=>child.startsWith(parent+path.sep);
const bundleRoot=(record,rs)=>rs.filter(other=>other!==record&&other.manifest?.name&&within(other.dir,record.dir)).sort((a,b)=>a.dir.length-b.dir.length)[0];

function selectRoots(names,opts,rs){
  if(opts.source!==undefined){
    if(names.length)fail('Choose Skill names or --source, not both.');
    const key=sourceSelector(opts.source);
    const roots=rs.filter(record=>record.manifest?.name&&sourceOf(record).source_id===key&&!bundleRoot(record,rs));
    if(!roots.length)throw removeError('not-found','No Skill in this workspace comes from that Source.','Check the Source with pitbox inbox, then preview again.');
    return roots;
  }
  if(!names.length)fail('Usage: pitbox remove <name...> | --source <owner/repo|GitHub URL|source-id> [--yes --expect <plan_ref>] [--json]');
  if(new Set(names).size!==names.length)fail('Name each Skill once.');
  return names.map(name=>{
    const record=rs.find(other=>other.manifest?.name===name);
    if(!record)throw removeError('not-found',`No registered Skill matches ${name}.`,'Check the name with pitbox search, then preview again.');
    const owner=bundleRoot(record,rs);
    if(owner)throw removeError('bundle-member',`${name} belongs to the bundle ${owner.manifest.name} and cannot be removed alone.`,`Remove the whole bundle: pitbox remove ${owner.manifest.name}`);
    return record;
  });
}

// S7: only a registered folder under skills/, without links, and only copies that match the workspace bytes.
function folderDigest(record){
  const skills=path.join(root,'skills'),rel=path.relative(skills,record.dir);
  if(!within(skills,record.dir)||rel.split(path.sep).length<2)throw removeError('unsafe-path',`${record.manifest.name} is not stored under the workspace skills folder.`,'Review the folder yourself; Pitbox removes only registered Skill folders.');
  try{return activationSourceDigest(record.dir);}
  catch{throw removeError('unsafe-path',`${record.manifest.name} contains a link, junction or unsupported file.`,'Remove the link after review, then preview again.');}
}
function managedCopies(record,installs){
  const name=record.manifest.name;
  return Object.entries(installs.get(name)?.perHarness||{}).sort(([a],[b])=>a.localeCompare(b)).map(([target,entry])=>{
    if(isLegacyInstallId(target)||!['copy','junction'].includes(entry.kind)||assessFolderTarget(record,target,installs).action!=='already-installed'){
      throw removeError('unmanaged-copy',`${name} has a copy in ${target} that does not match the workspace.`,`Compare it with pitbox diff ${name} --target ${target}; move it out of the agent folder after review, then preview again.`);
    }
    const [scope]=targetScopes([target]);
    return {name,target,label:scope.label,destination:scope.destination,real_destination:scope.real_destination,
      path:path.join(scope.destination,name),
      hash:entry.kind==='copy'?bundleHash(entry.realpath,{raw:true}):'junction'};
  });
}

// A Skill that another Skill outside this removal requires stays: removing it would leave the workspace invalid. One
// command that removes the Skill together with every Skill that requires it goes through.
function requireNoDependents(rs,removed){
  const requires=record=>(Array.isArray(record.manifest?.dependencies)?record.manifest.dependencies:[])
    .filter(dependency=>dependency?.skill&&!dependency.optional).map(dependency=>dependency.skill);
  const named=rs.filter(record=>record.manifest?.name);
  const needs=new Map(named.filter(record=>!removed.has(record.manifest.name))
    .map(record=>[record.manifest.name,requires(record).filter(name=>removed.has(name))]).filter(([,list])=>list.length));
  if(!needs.size)return;
  // The printed command takes every Skill that requires one being removed, directly or through another.
  const all=new Set(removed);
  for(let grew=true;grew;){
    grew=false;
    for(const record of named)if(!all.has(record.manifest.name)&&requires(record).some(name=>all.has(name))){
      all.add(record.manifest.name);grew=true;
    }
  }
  // A bundle member is removed with its bundle, so the command names the bundle.
  const unit=name=>{const record=named.find(other=>other.manifest.name===name);return bundleRoot(record,rs)?.manifest.name||name;};
  const command=[...new Set([...all].map(unit))];
  const dependents=[...needs.keys()].sort(),required=[...new Set([...needs.values()].flat())].sort();
  const pairs=dependents.map(name=>`${name} requires ${needs.get(name).join(' and ')}`).join(', ');
  throw Object.assign(removeError('required-by',
    `${required.join(', ')} cannot be removed: other Skills require ${required.length>1?'them':'it'} (${pairs}).`,
    `Remove the Skills that require it with it (pitbox remove ${command.join(' ')}) or first, or edit their skill.yaml `+
    `so they no longer require ${required.join(', ')}, then preview again.`),{dependents,required});
}

function removalPlan(names,opts){
  const rs=records(),validation=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(validation,opts.json);
  const roots=selectRoots(names,opts,rs),installs=opts.keepInstalled?null:scanTargetInstallations();
  const units=roots.map(record=>{
    const members=rs.filter(other=>other.manifest?.name&&within(record.dir,other.dir));
    return {name:record.manifest.name,folder:path.relative(root,record.dir).replaceAll(path.sep,'/'),digest:folderDigest(record),
      skills:[record,...members].map(r=>r.manifest.name),copies:installs?[record,...members].flatMap(r=>managedCopies(r,installs)):[]};
  });
  const removed=new Set(units.flatMap(unit=>unit.skills));
  requireNoDependents(rs,removed);
  const store=readPacks(root);
  const packs=store.packs.filter(pack=>pack.members.some(member=>removed.has(member))).map(pack=>({
    name:pack.name,description:pack.description||'',dropped:pack.members.filter(member=>removed.has(member)),members:pack.members.filter(member=>!removed.has(member))
  }));
  const plan=[
    ...units.flatMap(unit=>unit.copies.map(copy=>({type:'uninstall',target:`${copy.name} -> ${copy.target}`,label:copy.label,path:copy.path,
      detail:`backup, then delete ${copy.path}`}))),
    ...units.map(unit=>({type:'delete-folder',target:unit.folder,name:unit.name,
      detail:`backup, then delete${unit.skills.length>1?`; bundle with ${unit.skills.length} Skills`:''}`})),
    ...packs.map(pack=>({type:'pack-update',target:pack.name,detail:`drops ${pack.dropped.join(', ')}`,pack:{name:pack.name,members:pack.members}})),
    ...projectionPlan
  ];
  const keep={type:'keep-installed',message:'Agent copies stay installed; only the workspace Skill is removed.'};
  const warnings=[...(opts.keepInstalled?[keep]:[]),...units.flatMap(unit=>leftoverWarnings(root,unit.name)),...packs.filter(pack=>!pack.members.length).map(pack=>({type:'pack-empty',message:`Pack ${pack.name} keeps no members after this removal.`,hint:`Delete it with pitbox pack delete ${pack.name} if you no longer need it.`}))];
  const plan_ref=planReference('remove',{units:units.map(({name,folder,digest,skills,copies})=>({name,folder,digest,skills,copies:copies.map(({name,target,real_destination,hash})=>({name,target,real_destination,hash}))})),packs_revision:store.revision,packs,
    keep_installed:Boolean(opts.keepInstalled)});
  return {units,packs,plan,warnings,plan_ref,rs};
}

// Every origin of the unit is saved first; if one backup fails, nothing is deleted. Then each origin is deleted all or
// nothing (safe-delete). Returns the restore steps in workspace terms.
function removeUnit(unit){
  for(const copy of unit.copies){
    if(directoryIdentity(copy.destination)!==copy.real_destination)throw removeError('plan-stale','An agent folder changed after the preview.','Preview the removal again.');
  }
  const folder=path.join(root,...unit.folder.split('/'));
  const origins=[...unit.copies.map(copy=>({path:copy.path,name:copy.name,label:copy.target})),
    {path:folder,name:unit.name,label:'workspace'}];
  const steps=[];
  try{for(const origin of origins){const step=saveBackup(root,origin);if(step)steps.push(step);}}
  catch(error){steps.forEach(discardBackup);throw error;}
  const done=[];
  for(const [index,step] of steps.entries()){
    if(index===steps.length-1){
      // Trusted test seam (PITBOX_DEBUG=1 only): fail after the copies are gone, the worst point of an interrupted removal.
      if(process.env.PITBOX_DEBUG==='1'&&process.env.PITBOX_REMOVE_FAIL===unit.name){
        steps.slice(index).forEach(discardBackup);
        throw Object.assign(new Error('Injected removal failure.'),{steps:done});
      }
    }
    const copy=unit.copies.find(c=>c.path===step.origin);
    try{copy&&installerServed(copy.name,copy.target)?uninstallCopy(copy,step):deleteSaved(step);}
    catch(error){
      // Backups of origins never touched are not needed. The current one is discarded only when its origin was checked
      // whole again; otherwise it is the only full copy and the output names it.
      steps.slice(index+1).forEach(discardBackup);
      if(error.whole)discardBackup(step);else done.push(step);
      throw Object.assign(error,{steps:done});
    }
    done.push(step);
    if(copy&&observedTargetInstall(copy.target,copy.name)!=='missing')
      throw removeError('failed',`${copy.name} remains in ${copy.target}.`,'Close the agent that uses it, then preview the removal again.');
  }
  return steps.map(step=>({...step,origin:workspacePath(step.origin)}));
}
// An agent copy that the pinned installer served goes through the installer's own remove, so its lock entry goes too
// (uninstallTarget); every other origin is deleted all or nothing by deleteSaved. The step saved before stays the one
// printed: the installer path's second backup is dropped once the copy is gone. If the copy is back whole after a
// failure, the error says so and the saved step is not needed.
function uninstallCopy(copy,step){
  let receipt;
  try{receipt=uninstallTarget(root,copy.name,copy.target);}
  catch(error){
    let whole=false;
    try{whole=Boolean(fs.lstatSync(step.origin,{throwIfNoEntry:false}))&&sameRecord(treeRecord(step.origin),treeRecord(step.backup));}catch{whole=false;}
    throw Object.assign(error,{whole,hint:error.hint||'Close the agent that uses the copy, then preview the removal again.',
      code:error.hint&&error.code?error.code:'delete-blocked'});
  }
  if(receipt?.backup_dir)discardBackup({backup:path.resolve(root,receipt.backup_dir)});
}
const workspacePath=abs=>{
  const rel=path.relative(root,abs);
  return rel&&!rel.startsWith('..')&&!path.isAbsolute(rel)?rel.split(path.sep).join('/'):abs;
};

export async function removeCommand(names,opts){
  const reviewed=removalPlan(names,opts);
  checkPlanReference(opts,reviewed.plan_ref);
  const selection=reviewed.units.map(unit=>unit.name);
  const data={plan_ref:reviewed.plan_ref,selection,skills:reviewed.units.flatMap(unit=>unit.skills),folders:reviewed.units.map(unit=>unit.folder),
    packs:reviewed.packs.map(({name,dropped,members})=>({name,dropped,empty:!members.length}))};
  const planLine=step=>`PLAN ${step.type}: ${step.target}${step.label?` (${step.label})`:''}${step.detail?`: ${step.detail}`:''}`;
  const lines=[...reviewed.plan.map(planLine),
    'Each folder is saved under registry/_backups first; the output names the restore command.'];
  if(opts.yes&&!opts.expect)throw removeError('plan-stale','Removal needs a reviewed plan reference.','Preview the removal, then apply it with --yes --expect <plan_ref>.');
  if(!(opts.json&&opts.yes)&&await previewOrConfirm(opts,{command:'remove',plan:reviewed.plan,warnings:reviewed.warnings,data},`Remove ${data.skills.length} Skill(s) from the workspace?`,lines)!=='apply')return;
  const expected=opts.expect||reviewed.plan_ref;
  let installLock=null,workspaceLock=null;
  try{
    installLock=actionLock('sync-runs/install.lock');workspaceLock=actionLock();
    const fresh=removalPlan(names,opts);
    if(fresh.plan_ref!==expected)throw removeError('plan-stale','The removal plan changed after the preview.','Preview the removal again and review the current plan.');
    const receipt=fresh.units.length>1?newBatchReceipt(fresh.units.map(({name,folder})=>({name,folder})),fresh.plan_ref,[],selection):null;
    if(receipt){receipt.kind='remove';saveBatchReceipt(root,receipt);}
    const actions=[],items=[],removed=new Set(),restores=[],history=[];
    for(const [index,unit] of fresh.units.entries()){
      const commit=committedCopy(root,path.join(root,...unit.folder.split('/')));
      try{
        restores[index]=removeUnit(unit);
        if(commit)history.push({folder:unit.folder,commit});
        for(const name of unit.skills)removed.add(name);
        actions.push(...unit.copies.map(copy=>({type:'uninstall',target:`${copy.name} -> ${copy.target}`,result:'removed'})),{type:'delete-folder',target:unit.folder,result:'deleted'});
        items.push(batchItem({skill:unit.name},'succeeded'));
      }catch(error){
        restores[index]=(error.steps||[]).map(step=>({...step,origin:workspacePath(step.origin)}));
        // A Pitbox error (it carries a hint) keeps its contract code, for example delete-unverified; anything else is failed.
        const coded=Boolean(error.hint&&error.code);
        const message=coded?error.message:'Pitbox could not remove this Skill.';
        const hint=error.hint||'Preview the removal again and review the current folder.';
        items.push(batchItem({skill:unit.name},'failed',batchError(coded?error.code:'failed',message,hint,{skill:unit.name})));
      }
      if(receipt){receipt.outcomes[index]=items.at(-1);saveBatchReceipt(root,receipt);}
    }
    const warnings=[...fresh.warnings];
    for(const pack of fresh.packs){
      const members=pack.members.concat(pack.dropped.filter(name=>!removed.has(name)));
      if(members.length===pack.members.length+pack.dropped.length)continue;
      const current=records(),input={members,description:pack.description};
      applyPack(root,'update',pack.name,input,current,packPlan(root,'update',pack.name,input,current).plan_ref);
      actions.push({type:'pack-update',target:pack.name,result:'updated'});
    }
    actions.push(...refreshProjections(warnings,{quiet:opts.json}).actions);
    opsAppend({command:'remove',skill:[...removed].join(','),harnesses:[...new Set(fresh.units.flatMap(unit=>unit.copies.map(copy=>copy.target)))],result:items.every(item=>item.status==='succeeded')?0:1});
    const errors=items.filter(item=>item.error).map(item=>item.error);
    if(errors.length)process.exitCode=1;
    if(removed.size)warnings.push(PROJECT_COPIES);
    const single=fresh.units.length===1;
    const steps=restores.flat().filter(Boolean);
    const outItems=items.map((item,index)=>single?item:{...item,restore:restores[index]||[]});
    const historyLines=history.map(entry=>`Also in Git: commit ${entry.commit.slice(0,12)} holds ${entry.folder} byte for byte.`);
    report(opts,{command:'remove',actions,errors,warnings,data:{...data,items:outItems,...(single?{restore:steps}:{}),
      ...(history.length?{history}:{}),...(receipt?{run_id:receipt.id}:{})}},
    [`${errors.length?'FAIL':'PASS'} removed ${removed.size} Skill(s) from the workspace.`,
      ...errors.map(error=>`ERROR ${error.skill}: ${error.message}`),
      ...(steps.length?['Saved before the delete. Run the restore preview for the folder, then the Next: line it prints.',
        ...steps.map(restoreLine)]:[]),...historyLines,
      ...(removed.size?[`WARN ${PROJECT_COPIES.message} ${PROJECT_COPIES.hint}`]:[])]);
  }finally{installLock?.release();workspaceLock?.release();}
}
