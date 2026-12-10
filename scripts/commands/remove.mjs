import fs from 'node:fs';
import path from 'node:path';
import {actionLock,checkPlanReference,fail,isLegacyInstallId,opsAppend,planReference,previewOrConfirm,records,report,requireValidWorkspace,root} from '../lib/cli/core.mjs';
import {bundleHash,validateWorkspace} from '../lib/workspace.mjs';
import {directoryIdentity,scanTargetInstallations,targetScopes} from '../lib/harness-paths.mjs';
import {batchError,batchItem,newBatchReceipt,saveBatchReceipt} from '../lib/batch-receipt.mjs';
import {applyPack,packPlan,readPacks} from '../lib/packs.mjs';
import {activationSourceDigest} from './lifecycle.mjs';
import {assessFolderTarget,observedTargetInstall} from './harness.mjs';
import {projectionPlan,refreshProjections} from './registry.mjs';
import {sourceOf,sourceSelector} from '../lib/source-id.mjs';

const HISTORY='Committed versions stay in Git history; restore one with git checkout.';
const removeError=(code,message,hint)=>Object.assign(new Error(message),{code,hint});

const within=(parent,child)=>child.startsWith(parent+path.sep);
const bundleRoot=(record,rs)=>rs.filter(other=>other!==record&&other.manifest?.name&&within(other.dir,record.dir)).sort((a,b)=>a.dir.length-b.dir.length)[0];

function selectRoots(names,opts,rs){
  if(opts.source!==undefined){
    if(names.length)fail('Choose Skill names or --source, not both.');
    const key=sourceSelector(opts.source);
    const roots=rs.filter(record=>record.manifest?.name&&sourceOf(record).source_id===key&&!bundleRoot(record,rs));
    if(!roots.length)throw removeError('not-found','No Skill in this workspace comes from that Source.','Check the Source with pitbox status, then preview again.');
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
    return {name,target,label:scope.label,destination:scope.destination,real_destination:scope.real_destination,hash:entry.kind==='copy'?bundleHash(entry.realpath,{raw:true}):'junction'};
  });
}

function removalPlan(names,opts){
  const rs=records(),validation=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(validation,opts.json);
  const roots=selectRoots(names,opts,rs),installs=scanTargetInstallations();
  const units=roots.map(record=>{
    const members=rs.filter(other=>other.manifest?.name&&within(record.dir,other.dir));
    return {name:record.manifest.name,folder:path.relative(root,record.dir).replaceAll(path.sep,'/'),digest:folderDigest(record),
      skills:[record,...members].map(r=>r.manifest.name),copies:[record,...members].flatMap(r=>managedCopies(r,installs))};
  });
  const removed=new Set(units.flatMap(unit=>unit.skills));
  const store=readPacks(root);
  const packs=store.packs.filter(pack=>pack.members.some(member=>removed.has(member))).map(pack=>({
    name:pack.name,description:pack.description||'',dropped:pack.members.filter(member=>removed.has(member)),members:pack.members.filter(member=>!removed.has(member))
  }));
  const plan=[
    ...units.flatMap(unit=>unit.copies.map(copy=>({type:'uninstall',target:`${copy.name} -> ${copy.target}`,label:copy.label}))),
    ...units.map(unit=>({type:'delete-folder',target:unit.folder,name:unit.name,...(unit.skills.length>1?{detail:`bundle with ${unit.skills.length} Skills`}:{})})),
    ...packs.map(pack=>({type:'pack-update',target:pack.name,detail:`drops ${pack.dropped.join(', ')}`,pack:{name:pack.name,members:pack.members}})),
    ...projectionPlan
  ];
  const warnings=packs.filter(pack=>!pack.members.length).map(pack=>({type:'pack-empty',message:`Pack ${pack.name} keeps no members after this removal.`,hint:`Delete it with pitbox pack delete ${pack.name} if you no longer need it.`}));
  const plan_ref=planReference('remove',{units:units.map(({name,folder,digest,skills,copies})=>({name,folder,digest,skills,copies:copies.map(({name,target,real_destination,hash})=>({name,target,real_destination,hash}))})),packs_revision:store.revision,packs});
  return {units,packs,plan,warnings,plan_ref,rs};
}

function removeUnit(unit){
  for(const copy of unit.copies){
    const location=path.join(copy.destination,copy.name);
    if(directoryIdentity(copy.destination)!==copy.real_destination)throw removeError('plan-stale','An agent folder changed after the preview.','Preview the removal again.');
    fs.rmSync(location,{recursive:true,force:true});
    if(observedTargetInstall(copy.target,copy.name)!=='missing')throw removeError('failed',`${copy.name} remains in ${copy.target}.`,'Close the agent that uses it, then preview the removal again.');
  }
  // Trusted test seam (PITBOX_DEBUG=1 only): fail after the copies are gone, the worst point of an interrupted removal.
  if(process.env.PITBOX_DEBUG==='1'&&process.env.PITBOX_REMOVE_FAIL===unit.name)throw new Error('Injected removal failure.');
  fs.rmSync(path.join(root,...unit.folder.split('/')),{recursive:true,force:true});
}

export async function removeCommand(names,opts){
  const reviewed=removalPlan(names,opts);
  checkPlanReference(opts,reviewed.plan_ref);
  const selection=reviewed.units.map(unit=>unit.name);
  const data={plan_ref:reviewed.plan_ref,selection,skills:reviewed.units.flatMap(unit=>unit.skills),folders:reviewed.units.map(unit=>unit.folder),
    packs:reviewed.packs.map(({name,dropped,members})=>({name,dropped,empty:!members.length})),history:HISTORY};
  const lines=[...reviewed.plan.map(step=>`PLAN ${step.type}: ${step.target}${step.label?` (${step.label})`:''}${step.detail?`: ${step.detail}`:''}`),HISTORY];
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
    const actions=[],items=[],removed=new Set();
    for(const [index,unit] of fresh.units.entries()){
      try{
        removeUnit(unit);
        for(const name of unit.skills)removed.add(name);
        actions.push(...unit.copies.map(copy=>({type:'uninstall',target:`${copy.name} -> ${copy.target}`,result:'removed'})),{type:'delete-folder',target:unit.folder,result:'deleted'});
        items.push(batchItem({skill:unit.name},'succeeded'));
      }catch(error){
        items.push(batchItem({skill:unit.name},'failed',batchError(error.code==='plan-stale'?'plan-stale':'failed',error.hint?error.message:'Pitbox could not remove this Skill.',error.hint||'Preview the removal again and review the current folder.',{skill:unit.name})));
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
    report(opts,{command:'remove',actions,errors,warnings,data:{...data,items,...(receipt?{run_id:receipt.id}:{})}},
      [`${errors.length?'FAIL':'PASS'} removed ${removed.size} Skill(s) from the workspace.`,...errors.map(error=>`ERROR ${error.skill}: ${error.message}`),HISTORY]);
  }finally{installLock?.release();workspaceLock?.release();}
}
