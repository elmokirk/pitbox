// pitbox adopt: bring an installed or local Skill under governance.
import {projectionPlan,refreshProjections} from './registry.mjs';
import path from 'node:path';
import fs from 'node:fs';
import {assertUnlinkedSource} from '../lib/harness-paths.mjs';
import os from 'node:os';
import {SKILL_NAME_PATTERN,actionLock,checkPlanReference,emitFailure,extractSkillName,fail,planReference,previewOrConfirm,records,report,root} from '../lib/cli/core.mjs';
import {extractZipSafe} from '../lib/zip.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {CATEGORIES} from '../lib/workspace.mjs';
import {scanHarnessSkills} from '../lib/harness-paths.mjs';
import {sanitizeFolder} from '../lib/naming.mjs';
import {candidateUnit,copyTree,guessCategory,inspectUnit,listSkillDirs,manifestTemplate,normalizedCandidate,registryNames,stageUnits,unitNames,validateUnitFrontmatter} from './ingest.mjs';
import {hashFile,walkFiles} from '../lib/hashing.mjs';
import {scanBlocked,scanFields,scanReview,scanStrict} from '../lib/scan-state.mjs';

export async function adoptPathCommand(opts){
  const strict=scanStrict(opts);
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
  const extraction=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-'));
  const archiveWarnings=[];
  let units=[];
  let candidateTemps=[],lock;
  try{
    units=listSkillDirs(abs);
    const archives=[];
    walkFiles(abs,(file,entry)=>{if(entry.isFile()&&/\.skill$/i.test(entry.name))archives.push(file);},{skip:entry=>['node_modules','.git'].includes(entry.name)});
    for(const archive of archives){
      const dest=fs.mkdtempSync(path.join(extraction,'archive-'));
      try{extractZipSafe(archive,dest);units.push(...listSkillDirs(dest));}
      catch(e){archiveWarnings.push({type:'invalid-skill-archive',message:`${path.basename(archive)}: ${e.message}`});}
    }
    if(!units.length)throw new Error(`No valid SKILL.md or .skill archives found under ${abs}`);
  const rs=records();
  const tpl=manifestTemplate();
  const plan=[];const collisions=[...archiveWarnings];const inputErrors=[];
  for(const u of units){
    try{validateUnitFrontmatter(u);}
    catch(error){if(error.code!=='invalid-frontmatter')throw error;inputErrors.push({code:error.code,message:error.message});continue;}
    const rootName=extractSkillName(u);
    for(const rawName of unitNames(u)){
      const n=rawName;
      if(!SKILL_NAME_PATTERN.test(n)){collisions.push({type:'invalid-name',name:n,hint:`schema-invalid name; unit '${rootName}' skipped`});continue;}
      if(registryNames(rs).has(n)){collisions.push({type:'collision',name:n,hint:`already governed; unit '${rootName}' skipped entirely`});continue;}
      if(rawName!==rootName)continue;
      plan.push({dir:u,name:n});
    }
  }
  if(inputErrors.length){
    if(opts.json)return emitFailure('adopt --path',inputErrors,{plan:plan.map(p=>({type:'adopt',target:p.name})),warnings:collisions});
    fail(inputErrors.map(error=>error.message).join('\n'));
  }
  // Scan the normalized candidate: the review must cover the bytes a stage would write.
  const adoptProv={layer:'external',origin:'harness-adoption',origin_url:null,origin_ref:'',origin_note:'adopted from local path; source path withheld from manifest'};
  candidateTemps=[];
  for(const p of plan)candidateTemps.push(normalizedCandidate(p,{category:opts.category,prov:adoptProv,tpl}));
  const scanned=candidateTemps.map((temp,i)=>inspectUnit(candidateUnit(plan[i],temp))),review=scanReview(scanned,opts);
  const adoptWarnings=[...collisions,...review.warnings];
  const planRef=planReference('adopt-path',{source:abs,strict,category:opts.category||null,template:tpl,units:plan.map(unit=>({name:unit.name,hash:copiedSourceHash(unit.dir)})),collisions,registry:rs.map(record=>[record.manifest?.name,record.manifestSha256])});
  checkPlanReference(opts,planRef);
  const adoptPlan=[...plan.map((p,i)=>({type:'adopt',target:p.name,detail:'skills/in-progress (copied; source untouched)',...scanFields(scanned[i])})),...projectionPlan];
  if(scanBlocked('adopt --path',opts,review,adoptPlan,{plan_ref:planRef}))return;
  if(await previewOrConfirm(opts,{command:'adopt --path',plan:adoptPlan,warnings:adoptWarnings,data:{plan_ref:planRef}},`Adopt ${plan.length} unit(s)?${review.question}`,review.lines)!=='apply')return;
  if(!plan.length){
    if(opts.json){
      emitFailure('adopt --path',[{code:'nothing-to-adopt',message:'all units collided or invalid'}],{warnings:collisions});
      return;
    }
    throw new Error(`nothing to adopt. Colliding/invalid: ${collisions.map(c=>c.name).join(', ')}`);
  }
   if(collisions.length&&!opts.json)console.log(`WARN ${collisions.length} skipped (collisions/invalid): ${collisions.map(c=>c.name).join(', ')}`);
  // pre-validate root and member names before staging any unit.
  // a mid-loop collideOther failure must never leave orphaned half-staged dirs.
  const governedNames=registryNames(rs);
  for(const p of plan){
    for(const n of unitNames(p.dir)){
      if(!governedNames.has(n))continue;
      const msg=`pre-adopt check: member "${n}" of ${p.name} collides with the registry; aborting before any copy`;
      if(opts.json){
        emitFailure('adopt --path',[{code:'member-collision',message:msg}],{warnings:collisions});
        return;
      }
      throw new Error(msg);
    }
  }
   if(!opts.json)console.log(`Will adopt ${plan.length} unit(s) from ${abs} into skills/in-progress/ (copy; source untouched; in-progress, private).`);
   lock=actionLock();
   const stagedUnits=stageUnits(plan,{
     category:opts.category,
     tpl,
     rs,
     provenance:adoptProv,
     ledgerOrigin:'harness-adoption',
     idPrefix:'adopt',
     idSource:abs,
     scanOptions:opts
   });
   refreshProjections(adoptWarnings);
   const actions=stagedUnits.map(unit=>({type:'adopt',target:unit.name,result:`${unit.targetRel}${unit.members?` (${unit.members} members)`:''}`}));
   if(opts.json){emit(envelope({command:'adopt --path',actions,warnings:adoptWarnings,data:{adopted:actions.length}}));return;}
   for(const unit of stagedUnits)console.log(`PASS adopted ${unit.name} -> ${unit.targetRel}`);
   console.log(`PASS adopted ${actions.length} unit(s).`);
   }finally{
     lock?.release();
     for(const temp of candidateTemps)fs.rmSync(temp,{recursive:true,force:true});
     fs.rmSync(extraction,{recursive:true,force:true});
   }
}
export function copiedSourceHash(dir){
  const rows=[];
  walkFiles(dir,(file,entry)=>{
    if(entry.isFile())rows.push([path.relative(dir,file).replaceAll(path.sep,'/'),hashFile(file)]);
  },{skip:entry=>['node_modules','.git','__pycache__'].includes(entry.name)||entry.name.endsWith('.pyc')});
  return planReference('copyable-source',rows.sort(([a],[b])=>a.localeCompare(b)));
}

// adopt --all discovery (shared with init): group installed candidates by name.
// Byte-identical copies of one name collapse to one adoption; divergent copies are skipped.
const ADOPT_ALL_LIMIT=500;
const ADOPT_ALL_HINT='Choose one copy: pitbox adopt --path <folder>';
export function planAdoptAll(rs,candidates,{limit=ADOPT_ALL_LIMIT}={}){
  const governed=registryNames(rs);
  const byName=new Map();
  for(const candidate of candidates){
    if(!byName.has(candidate.name))byName.set(candidate.name,[]);
    byName.get(candidate.name).push(candidate);
  }
  const plan=[],skipped=[];
  let remaining=0;
  for(const [name,copies] of [...byName.entries()].sort(([a],[b])=>a.localeCompare(b))){
    if(governed.has(name)){skipped.push({name,reason:'already-governed',paths:copies.map(copy=>copy.dir)});continue;}
    const byHash=new Map();
    for(const copy of copies){
      const hash=copiedSourceHash(copy.dir);
      if(!byHash.has(hash))byHash.set(hash,[]);
      byHash.get(hash).push(copy);
    }
    if(byHash.size>1){skipped.push({name,reason:'divergent-copies',paths:copies.map(copy=>copy.dir),hint:ADOPT_ALL_HINT});continue;}
    if(plan.length>=limit){remaining++;continue;}
    const sources=[...byHash.values()][0];
    plan.push({name,dir:sources[0].dir,sources,hash:[...byHash.keys()][0]});
  }
  return {plan,skipped,remaining,discovered:byName.size};
}

export async function adoptAllCommand(opts){
  const strict=scanStrict(opts);
  let rs=records();
  const found=planAdoptAll(rs,scanHarnessSkills());
  if(!found.plan.length&&!found.skipped.length){
    report(opts,{command:'adopt --all',data:{adoptable:0,skipped:[],remaining:0}},'No installed ungoverned Skills found in your agents.');
    return;
  }
  const tpl=manifestTemplate();
  const adoptProv={layer:'external',origin:'harness-adoption',origin_url:null,origin_ref:'',origin_note:'adopted from local harness dirs (adopt --all); paths withheld from manifest'};
  const candidateTemps=[];
  try{
    const scanned=[];
    for(const unit of found.plan){
      const temp=normalizedCandidate({dir:unit.dir,name:unit.name},{prov:adoptProv,tpl});
      candidateTemps.push(temp);
      scanned.push(inspectUnit(candidateUnit({dir:unit.dir,name:unit.name},temp)));
    }
    const review=scanReview(scanned,opts);
    const skipWarning=skip=>({type:skip.reason,name:skip.name,message:`${skip.name}: ${skip.reason==='already-governed'?'already in the workspace; skipped':'divergent installed copies; skipped'}`,...(skip.hint?{hint:skip.hint}:{})});
    const warnings=[...found.skipped.map(skipWarning),...review.warnings];
    const adoptRef=(discoveryResult,template,workspaceRecords)=>planReference('adopt-all',{
      strict,template,
      units:discoveryResult.plan.map(unit=>({name:unit.name,sha256:unit.hash,sources:unit.sources.map(source=>source.dir).sort()})),
      skipped:discoveryResult.skipped.map(skip=>[skip.name,skip.reason,skip.paths]),
      remaining:discoveryResult.remaining,
      // Adoption only depends on occupied names; unrelated manifest stamps do not change its plan.
      registry:workspaceRecords.map(record=>record.manifest?.name).filter(Boolean).sort()
    });
    const planRef=adoptRef(found,tpl,rs);
    checkPlanReference(opts,planRef);
    const adoptPlan=[...found.plan.map((unit,i)=>({type:'adopt',target:unit.name,detail:'skills/in-progress (copied; source untouched)',source_sha256:unit.hash,source_harnesses:[...new Set(unit.sources.flatMap(source=>source.harnesses))].sort(),source_path:unit.dir,...scanFields(scanned[i])})),...projectionPlan];
    if(scanBlocked('adopt --all',opts,review,adoptPlan,{plan_ref:planRef,adoptable:found.plan.length,skipped:found.skipped,remaining:found.remaining}))return;
    const lines=[
      `Will stage ${found.plan.length} installed Skill(s) into skills/in-progress/ (copy; installed files stay untouched).`,
      ...found.plan.map(unit=>`PLAN adopt: ${unit.name} from ${unit.dir}`),
      ...projectionPlan.map(item=>`PLAN projection: ${item.target}`),
      ...found.skipped.map(skip=>`SKIP ${skip.name}: ${skip.reason}${skip.paths?` (${skip.paths.join(' | ')})`:''}${skip.hint?` ${skip.hint}`:''}`),
      ...(found.remaining?[`${found.remaining} more adoptable Skill(s) remain; run pitbox adopt --all again after this batch.`]:[]),
      ...review.lines
    ];
    if(!found.plan.length){
      if(opts.json)emit(envelope({command:'adopt --all',plan:[],warnings,data:{plan_ref:planRef,adoptable:0,skipped:found.skipped,remaining:found.remaining}}));
      else{for(const line of lines)console.log(line);console.log('Nothing to adopt.');}
      return;
    }
    const next=`Next: pitbox adopt --all${opts.strict?' --strict':opts.noStrict?' --no-strict':''} --yes --expect ${planRef}`;
    if(await previewOrConfirm(opts,{command:'adopt --all',plan:adoptPlan,warnings,data:{plan_ref:planRef,adoptable:found.plan.length,skipped:found.skipped,remaining:found.remaining}},`Adopt ${found.plan.length} Skill(s)?${review.question}`,[...lines,next])!=='apply')return;
    const lock=actionLock();
    let stagedUnits=null;
    const snapshots=[];
    try{
      let stagePlan=found;
      if(lock){
        rs=records();
        stagePlan=planAdoptAll(rs,scanHarnessSkills());
        checkPlanReference(opts,adoptRef(stagePlan,manifestTemplate(),rs));
      }
      // Apply only isolated bytes that still match the reviewed source hashes.
      const units=stagePlan.plan.map(unit=>{
        const snapshot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-all-'));snapshots.push(snapshot);
        copyTree(unit.dir,snapshot,{rejectSymlinks:true});
        if(copiedSourceHash(snapshot)!==unit.hash)fail('Adoption source changed; preview again');
        return {dir:snapshot,name:unit.name};
      });
      stagedUnits=stageUnits(units,{
        tpl,
        rs,
        provenance:adoptProv,
        ledgerOrigin:'harness-adoption',
        idPrefix:'adopt',
        idSource:'adopt-all',
        scanOptions:opts
      });
      refreshProjections(warnings);
    }finally{for(const snapshot of snapshots)fs.rmSync(snapshot,{recursive:true,force:true});lock?.release();}
    const actions=stagedUnits.map(unit=>({type:'adopt',target:unit.name,result:unit.targetRel}));
    report(opts,{command:'adopt --all',actions,warnings,data:{adopted:actions.length,skipped:found.skipped,remaining:found.remaining}},[
      ...stagedUnits.map(unit=>`PASS adopted ${unit.name} -> ${unit.targetRel}`),
      `PASS adopted ${actions.length} unit(s).`,
      ...(found.remaining?[`NOTE ${found.remaining} adoptable Skill(s) remain; run pitbox adopt --all again for the next batch.`]:[])
    ]);
  }finally{
    for(const temp of candidateTemps)fs.rmSync(temp,{recursive:true,force:true});
  }
}
export async function adoptCommand(name,opts){
  const strict=scanStrict(opts);
  let rs=records();
  if(!name){
    listAdoptCandidates(rs,opts);
    return;
  }
  const cands=scanHarnessSkills();
  const match=cands.filter(c=>c.name===name);
  if(!match.length)fail(`No harness-installed skill named "${name}" found. Run pitbox adopt to list candidates.`);
  if(registryNames(rs).has(name))fail(`Skill "${name}" is already governed in the workspace registry; adopt only covers ungoverned skills.`);
  const grouped=planAdoptAll(rs,match);
  if(!grouped.plan.length)fail(`Multiple independent installations named "${name}" differ: ${match.map(c=>c.dir).join(', ')}. Review each folder and use pitbox adopt --path <specific-folder>.`);
  const first={...grouped.plan[0],harnesses:[...new Set(match.flatMap(copy=>copy.harnesses))].sort()};
  const comparePath=value=>process.platform==='win32'?value.toLowerCase():value;
  if(comparePath(first.dir).startsWith(comparePath(fs.realpathSync(root)+path.sep)))fail('An adoption source inside the workspace must use the governed ingest flow.');
  const cat=CATEGORIES.includes(opts.category)?opts.category:guessCategory(name);
  const names=unitNames(first.dir);
  for(const n of names){
    if(n!==name&&registryNames(rs).has(n)){
      fail(`Member "${n}" of ${name} collides with the workspace registry. Resolve with a family prefix rename before adopting.`);
    }
  }
  const target=`skills/in-progress/${cat}/${sanitizeFolder(name)}`;
  // no absolute local paths in publishable manifests; harness adoption has no origin_url.
  const provenance={
    layer:'external',
    origin:'harness-adoption',
    origin_url:null,
    origin_ref:'',
    origin_note:`adopted from local harness dir (${first.harness||'harness'}); path withheld from manifest`
  };
  // Scan the normalized candidate: the preview covers the bytes a stage would write.
  const candidateTemp=normalizedCandidate({dir:first.dir,name},{category:cat,prov:provenance,tpl:manifestTemplate()});
  let scanned;
  try{scanned=inspectUnit(candidateUnit({dir:first.dir,name},candidateTemp));}
  finally{fs.rmSync(candidateTemp,{recursive:true,force:true});}
  const review=scanReview([scanned],opts);
  const plan=[{type:'adopt',target,source_harnesses:first.harnesses,source_path:first.dir,...scanFields(scanned)},...projectionPlan];
  const adoptRef=(sourceHash,workspaceRecords,harnesses,sources=match)=>planReference('adopt',{name,strict,category:cat,target,source:first.dir,sources:sources.map(copy=>[copy.dir,copiedSourceHash(copy.dir)]).sort(),source_sha256:sourceHash,harnesses,member_names:names,template:manifestTemplate(),registry:workspaceRecords.map(r=>[r.manifest?.name,r.manifestSha256]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))});
  const planRef=adoptRef(copiedSourceHash(first.dir),rs,first.harnesses);
  checkPlanReference(opts,planRef);
  const intro=`Will copy "${name}" from ${first.dir} into ${target}. Harness copies stay untouched.`;
  if(scanBlocked('adopt',opts,review,plan,{plan_ref:planRef}))return;
  if(await previewOrConfirm(opts,{command:'adopt',plan,warnings:review.warnings,data:{plan_ref:planRef}},`Adopt ${name}?${review.question}`,[intro,...review.lines,`Next: pitbox adopt ${name}${opts.category?` --category ${opts.category}`:''}${opts.strict?' --strict':opts.noStrict?' --no-strict':''} --yes --expect ${planRef}`])!=='apply')return;
  const lock=actionLock();
  let snapshot=null;
  try{
    if(lock){
      rs=records();
      const candidates=scanHarnessSkills().filter(c=>c.name===name);
      const refreshed=planAdoptAll(rs,candidates);
      if(refreshed.plan.length!==1||refreshed.plan[0].dir!==first.dir)fail('Adoption source or registry changed; preview again');
      snapshot=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-plan-'));
      copyTree(first.dir,snapshot);
      checkPlanReference(opts,adoptRef(copiedSourceHash(snapshot),rs,[...new Set(candidates.flatMap(copy=>copy.harnesses))].sort(),candidates));
    }
    const [staged]=stageUnits([{dir:snapshot||first.dir,name}],{
      category:cat,
      tpl:manifestTemplate(),
      rs,
      provenance,
      ledgerOrigin:'harness-adoption',
      idPrefix:'adopt',
      idSource:first.dir,
      scanOptions:opts
    });
    refreshProjections(review.warnings);
    report(opts,
      {command:'adopt',actions:[{type:'adopt',target:name,result:staged.targetRel}],warnings:review.warnings,data:{members:staged.members}},
      `PASS adopted ${name} -> ${staged.targetRel}.`
    );
  }finally{
    if(snapshot)fs.rmSync(snapshot,{recursive:true,force:true});
    lock?.release();
  }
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
  if(opts.json){emit(envelope({command:'adopt',data:{candidates:rows}}));return;}
  console.log(`${'NAME'.padEnd(40)} ${'HARNESS DIR(S)'.padEnd(50)} GOVERNED`);
  for(const r of rows)console.log(`${r.name.padEnd(40)} ${r.harnesses.padEnd(50)} ${r.governed}`);
  const ung=rows.filter(r=>r.governed==='no').length;
  console.log(`\n${rows.length} skill dir(s) across harnesses; ${ung} ungoverned. ${ung?`Adopt one: pitbox adopt ${rows.find(row=>row.governed==='no').name} --yes`:'All listed Skills are already governed.'}`);
}
