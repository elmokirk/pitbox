// pitbox activate | deactivate | deactivate-selected | provenance: Skill lifecycle and metadata.
import {projectionPlan,refreshProjections} from './registry.mjs';
import path from 'node:path';
import fs from 'node:fs';
import YAML from 'yaml';
import {assertManifestCurrent,writeManifest} from '../lib/manifest.mjs';
import {DISABLED_PREFIX,SKILL_NAME_PATTERN,actionLock,checkPlanReference,confirm,fail,isLegacyInstallId,isUnusableInstall,opsAppend,planReference,previewOrConfirm,records,report,requireValidWorkspace,root,skill,textPlanLines} from '../lib/cli/core.mjs';
import {bundleHash,readYaml,recordForDir,sha256,validateWorkspace} from '../lib/workspace.mjs';
import {targetScopes as installationScopes,installTargets,assertWritableTarget,directoryIdentity,harnessReadDirs,legacyHarnessDirs,scanTargetInstallations as scanHarnessInstallations,visibleHarnesses} from '../lib/harness-paths.mjs';
import {newBatchReceipt,readBatchReceipt} from '../lib/batch-receipt.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {parseMaxBatches,runReceiptBatches} from './batch-run.mjs';
import {doubleVisibilityWarnings} from '../lib/target-install.mjs';
import {preserveScanReceipts} from '../lib/scan-state.mjs';
import {relPosix} from './ingest.mjs';
import {resolveFolderTargets} from './sync.mjs';
import {validateLabels,tagVocabulary} from '../lib/labels.mjs';
import {assessFolderTarget as assessInstallTarget,installConflictGuidance,observedTargetInstall as observedInstall} from './harness.mjs';

export async function activateCommand(name,opts){
  const rs=records(),v=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(v,opts.json);
  const candidate=skill(name,rs);
  if(candidate.manifest.lifecycle!=='in-progress'||!/^skills\/(in-progress|active)\//.test(candidate.relDir))fail('Only an existing governed in-progress Skill can be activated');
  const parts=candidate.relDir.split('/');
  if(parts.length!==4)fail('Activate the bundle root, not a nested member');
  const unit=rs.filter(r=>r.dir===candidate.dir||r.dir.startsWith(candidate.dir+path.sep));
  const destination=path.join(root,'skills','active',...parts.slice(2));
  const inPlace=path.resolve(candidate.dir)===path.resolve(destination);
  if(unit.some(r=>r.manifest?.lifecycle!=='in-progress'&&!(inPlace&&r.manifest?.lifecycle==='active')))fail('Bundle contains a member outside the allowed activation lifecycle');
  if(!inPlace&&fs.existsSync(destination))fail('Active destination already exists');
  const sourceHash=sha256(JSON.stringify(unit.map(r=>[r.relDir,r.manifestSha256,r.contentSha256]).sort((a,b)=>a[0].localeCompare(b[0]))));
  const plan={type:'activate',target:name,source:candidate.relDir,destination:relPosix(destination),members:unit.map(r=>r.manifest.name).sort(),source_sha256:sourceHash};
  const planRef=sha256(JSON.stringify(plan));
  if(!opts.yes){
    report(opts,{command:'activate',plan:[plan,...projectionPlan],data:{plan_ref:planRef}},[`PLAN activate: ${name}: ${plan.source} -> ${plan.destination}`,`Members: ${plan.members.join(', ')}`,...projectionPlan.map(item=>`PLAN projection: ${item.target}`),`Next: pitbox activate ${name} --yes --expect ${planRef}`]);
    return;
  }
  if(opts.expect!==planRef)fail('Activation plan changed or --expect missing; preview again');
  if(!opts.json&&!await confirm(`Activate ${name} and its ${unit.length-1} nested members?`))return;
  const warnings=[],lock=actionLock();
  try{
    const current=unit.map(member=>recordForDir(root,member.dir));
    const freshHash=sha256(JSON.stringify(current.map(r=>[r.relDir,r.manifestSha256,r.contentSha256]).sort((a,b)=>a[0].localeCompare(b[0]))));
    if(freshHash!==sourceHash||!inPlace&&fs.existsSync(destination))fail('Activation plan changed; preview again');
    preserveScanReceipts(unit.map(member=>({...member,afterDir:path.join(destination,path.relative(candidate.dir,member.dir))})),()=>{
      fs.mkdirSync(path.dirname(destination),{recursive:true});
      if(!inPlace)fs.renameSync(candidate.dir,destination);
      try{
        for(const member of unit){
          if(inPlace&&member.manifest.lifecycle==='active')continue;
          const file=path.join(destination,path.relative(candidate.dir,member.dir),'skill.yaml');
          const text=fs.readFileSync(file,'utf8');
          if(!/^lifecycle:\s*in-progress\s*$/m.test(text))throw new Error(`Cannot safely change lifecycle of ${member.manifest.name}`);
          writeManifest({...member,manifestPath:file},text.replace(/^lifecycle:\s*in-progress\s*$/m,'lifecycle: active'),undefined,{stamp:false});
        }
        const result=validateWorkspace(root,records(),{enforceBaseline:false});
        if(result.errors.length)throw new Error(result.errors.join('; '));
      }catch(error){
        for(const member of unit){
          const file=path.join(destination,path.relative(candidate.dir,member.dir),'skill.yaml');
          if(fs.existsSync(file))writeManifest(recordForDir(root,path.dirname(file)),member.manifestText,undefined,{stamp:false});
        }
        if(!inPlace)fs.renameSync(destination,candidate.dir);
        fail(`Activation rolled back: ${error.message}`);
      }
    });
    refreshProjections(warnings);
  }finally{lock.release();}
  opsAppend({command:'activate',skill:name,result:0});
  report(opts,
    {command:'activate',warnings,actions:[{type:'activate',target:name,result:'active',members:plan.members}],data:{plan_ref:planRef}},
    `PASS activated ${name}. Review a separate sync plan before installing.`
  );
}
export function readYamlSafe(file){
  try{return readYaml(file);}catch{return null;}
}
function deactivationRef(record,plan,installed,requestedHarness){
  const copies=Object.entries(installed).sort(([a],[b])=>a.localeCompare(b)).map(([id,entry])=>{
    let hash=null;
    try{if(entry.realpath)hash=bundleHash(entry.realpath);}catch{hash='unreadable';}
    return {id,kind:entry.kind,realpath:entry.realpath,hash};
  });
  return planReference('deactivate',{name:record.manifest.name,manifest_sha256:record.manifestSha256,content_sha256:record.contentSha256,requested_harness:requestedHarness,plan,copies});
}
export async function deactivateCommand(name,rest,opts){
  return deactivate(name,rest,opts);
}
// Only selected read-only planning supplies an inventory. Public/apply calls
// always reload it, including every step under the batch installation lock.
async function deactivate(name,rest,opts,planning){
  if(!name)fail('Usage: pitbox deactivate <name> [--harness <id>] [--yes] [--json]');
  const readOnlyPlanning=!opts.yes&&opts.json&&(opts.batch||opts.planOnly)?planning:null;
  const recordsInWorkspace=readOnlyPlanning?.records||records();
  const validation=readOnlyPlanning?.validation||validateWorkspace(root,recordsInWorkspace,{enforceBaseline:false});
  requireValidWorkspace(validation,opts.json);
  const record=skill(name,recordsInWorkspace),installed=scanHarnessInstallations().get(name)?.perHarness||{};
  const requestedHarness=opts.harness?String(opts.harness).trim():null;
  if(!requestedHarness&&record.manifest.lifecycle!=='active')fail('Only active Skills can be turned off. Use --harness to remove installed copies without changing lifecycle.');
  const declared=resolveFolderTargets(record,validation);
  const installedTargets=Object.keys(installed).filter(id=>installTargets().some(t=>t.id===id));
  if(!requestedHarness){
    const unrelated=installedTargets.filter(id=>!installTargets().find(t=>t.id===id).visible_to.some(id=>record.manifest.targets?.includes(id)));
    if(unrelated.length)fail(`${name} has same-name installations outside its declared targets (${unrelated.join(', ')}). Review ownership before deactivation; these copies will not be removed.`);
  }
  const requested=requestedHarness?requestedHarness.split(',').map(t=>t.trim()):null;
  const targets=requested?[...new Set(requested.map(t=>t==='codex'?'agents':t))]:[...new Set([...declared,...installedTargets])];
  for(const target of targets){
    assertWritableTarget(target);
    const info=installTargets().find(t=>t.id===target);
    if(!info)fail(`Unknown install target: ${target}`);
    if(!info.visible_to.some(id=>record.manifest.targets?.includes(id)))fail(`${target} is not a declared target for ${name}`);
  }
  const installs=scanHarnessInstallations();
  const divergent=installedTargets.filter(id=>targets.includes(id)&&assessInstallTarget(record,id,installs).action!=='already-installed');
  if(divergent.length)fail(`${name} has unverifiable or divergent same-name installs.\n${installConflictGuidance(record,divergent,installs,`pitbox deactivate ${name}${requestedHarness?` --harness ${requestedHarness}`:''} --yes`)}`);
  const allScopes=installationScopes(targets);
  if(requestedHarness){
    const omitted=installTargets().filter(t=>!t.linked_to&&!targets.includes(t.id)&&allScopes.some(s=>s.real_destination===directoryIdentity(t.destination)));
    if(requested?.includes('codex')||omitted.length){
      const error=new Error(`${requestedHarness} shares its destination with other targets; review the whole shared group with: pitbox deactivate ${name} --harness agents; or all targets with: pitbox deactivate ${name}`);
      error.code='shared-destination';throw error;
    }
  }
  const scopes=allScopes.filter(scope=>installed[scope.target]);
  const legacy=Object.keys(installed).filter(isLegacyInstallId);
  if(!requestedHarness&&legacy.length)fail(legacyHarnessDirs().filter(([id])=>legacy.includes(id)).map(([,dir])=>`Move or delete ${path.join(dir,name)} yourself after review (Pitbox never moves it), then run pitbox deactivate ${name}`).join('. '));
  const invalid=Object.entries(installed).filter(([id,entry])=>targets.includes(id)&&isUnusableInstall(entry.kind));
  if(invalid.length)fail(`${name} has broken or incomplete installs in ${invalid.map(([id])=>id).join(', ')}. Review them before removal.`);
  const lifecycleChange=!requestedHarness&&record.manifest.lifecycle==='active';
  const manifestFile=path.join(record.dir,'skill.yaml'),manifestText=fs.readFileSync(manifestFile,'utf8');
  if(lifecycleChange&&!/^lifecycle:\s*active$/m.test(manifestText))fail(`${name} lifecycle cannot be updated safely from its current manifest`);
  const directories=[...new Set(scopes.map(scope=>scope.destination))];
  const leftoverPaths=allScopes.map(scope=>scope.destination).map(directory=>path.join(directory,`${DISABLED_PREFIX}${name}`));
  const inspect=location=>{try{return fs.lstatSync(location);}catch(error){if(error.code==='ENOENT')return null;throw error;}};
  if(leftoverPaths.some(location=>inspect(location)))fail(`${name} already has a _disabled- leftover. Review it before deactivation; existing files are never purged blindly.`);
  const plan=[...allScopes.map(scope=>({type:observedInstall(scope.target,name)==='missing'?'already-absent':requestedHarness?'unsync':'deinstall',target:`${name} -> ${scope.target}`,label:scope.label,destination:scope.destination,real_destination:scope.real_destination,shared_with:scope.shared_with,path:path.join(scope.destination,name),leftover_path:path.join(scope.destination,`${DISABLED_PREFIX}${name}`)})),...(lifecycleChange?[{type:'lifecycle',target:name,detail:'active -> in-progress after verified removal'},...projectionPlan]:[])];
  const warnings=[...(requestedHarness&&record.manifest.lifecycle==='active'?[{type:'temporary-unsync',message:'A future sync-all can reinstall this active Skill into the selected harness.'}]:[]),...doubleVisibilityWarnings(name,[],installs,{remove:targets})];
  const touched=new Set(directories.map(directoryIdentity));
  const remainingDirs=Object.values(harnessReadDirs()).flat().filter(dir=>!touched.has(directoryIdentity(dir))&&fs.existsSync(path.join(dir,name,'SKILL.md')));
  const visibility={removed_from:visibleHarnesses(directories),still_visible_to:visibleHarnesses(remainingDirs)};
  const planRef=deactivationRef(record,plan,installed,requestedHarness);
  checkPlanReference(opts,planRef);
  if(opts.json&&!opts.yes&&(opts.batch||opts.planOnly))return {plan,warnings,visibility,plan_ref:planRef};
  const preview={command:'deactivate',plan,warnings,data:{plan_ref:planRef,visibility}};
  const lines=plan.map(action=>`PLAN ${action.type}: ${action.target}${action.label?` (${action.label})`:''}${action.detail?`: ${action.detail}`:''}`);
  lines.push(`After removal, still visible to: ${visibility.still_visible_to.join(', ')||'none'}.`);
  if(await previewOrConfirm(opts,preview,`Apply ${plan.length} deactivation action(s)?`,lines)!=='apply')return;
  let lock=null,workspaceLock=null;
  try{
    if(lifecycleChange)workspaceLock=actionLock();
    if(opts.requirePlan||opts.expect){
      lock=actionLock('sync-runs/install.lock');
      const fresh=await deactivateCommand(name,rest,{json:true,planOnly:true,harness:requestedHarness});
      checkPlanReference(opts,fresh.plan_ref);
    }
  const installedBefore=new Set(scopes.filter(scope=>fs.existsSync(path.join(scope.destination,name))).map(scope=>scope.real_destination));
  // The upstream remover also cleans legacy/canonical paths outside the selected
  // destination. Remove only the reviewed entries; rm unlinks a junction itself.
  for(const scope of scopes){
    assertWritableTarget(scope.target);
    const location=path.join(scope.destination,name);
    if(directoryIdentity(scope.destination)!==scope.real_destination)fail('Removal destination changed; preview again');
    try{fs.rmSync(location,{recursive:true,force:true});}
    catch(error){fail(`Removal failed at ${location}; lifecycle unchanged: ${error.message}`);}
  }
  const remaining=targets.filter(target=>observedInstall(target,name)!=='missing');
  if(remaining.length)fail(`${name} remains in ${remaining.join(', ')}. Lifecycle unchanged.`);
  if(lifecycleChange)preserveScanReceipts([record],()=>writeManifest(record,manifestText.replace(/^lifecycle:\s*active$/m,'lifecycle: in-progress'),undefined,{stamp:false}));
  if(lifecycleChange)refreshProjections(warnings);
  opsAppend({command:requestedHarness?'unsync':'deactivate',skill:name,harnesses:targets,result:0});
  const actions=[...scopes.map(scope=>({type:requestedHarness?'unsync':'deinstall',target:`${name} -> ${scope.target}`,result:installedBefore.has(scope.real_destination)?'removed':'already-absent'})),...(lifecycleChange?[{type:'lifecycle',target:name,result:'in-progress'}]:[])];
  const data={skill:name,affectedHarnesses:targets,lifecycleChanged:lifecycleChange};
  if(opts.batch)return {actions,warnings,data};
  report(opts,
    {command:'deactivate',actions,warnings,data},
    `PASS ${requestedHarness?'unsynced':'deactivated'} ${name}: ${actions.length} action(s).`
  );
  }finally{lock?.release();workspaceLock?.release();}
}
export async function deactivateSelectedCommand(opts){
  if(opts.status){
    if(opts.skills||opts.resume||opts.expect||opts.maxBatches||opts.harness)fail('--status cannot be combined with selection or execution options');
    const receipt=readBatchReceipt(root,opts.status);
    if(receipt.kind!=='deactivate-selected')fail('Not a selected deactivation receipt');
    const skillResults=receipt.selection.map((name,i)=>receipt.outcomes[i]||{name,result:'not-attempted'});
    report(opts,{command:'deactivate-selected status',data:{...receipt,completed:receipt.outcomes.filter(o=>o?.result==='completed').length,skill_results:skillResults}},JSON.stringify(receipt,null,2));
    return;
  }
  const max=parseMaxBatches(opts.maxBatches);
  const previous=opts.resume?readBatchReceipt(root,opts.resume):null;
  if(previous&&previous.kind!=='deactivate-selected')fail('Not a selected deactivation receipt');
  const harness=opts.harness||previous?.harness||null;
  if(harness)for(const target of String(harness).split(',').map(target=>target.trim()))assertWritableTarget(target==='codex'?'agents':target);
  if(previous&&opts.harness&&opts.harness!==previous.harness)fail('Resume target differs from saved batch');
  const names=opts.skills?String(opts.skills).split(',').map(s=>s.trim()):previous?.selection;
  if(!names?.length||names.some(s=>!SKILL_NAME_PATTERN.test(s))||new Set(names).size!==names.length)fail('--skills requires unique governed names');
  if(previous&&opts.skills&&JSON.stringify([...names].sort())!==JSON.stringify([...previous.selection].sort()))fail('Resume selection differs from saved batch');
  const rs=records(),v=validateWorkspace(root,rs,{enforceBaseline:false});
  requireValidWorkspace(v,opts.json);
  const chosen=names.map(name=>skill(name,rs));
  const notActive=chosen.filter((rec,i)=>rec.manifest.lifecycle!=='active'&&previous?.outcomes[i]?.result!=='completed');
  if(!harness&&notActive.length)fail(`Only active Skills can be turned off. Not active: ${notActive.map(rec=>rec.manifest.name).join(', ')}. Use --harness to remove installed copies without changing lifecycle.`);
  for(const rec of chosen)if(chosen.some(other=>other!==rec&&rec.dir.startsWith(other.dir+path.sep)))fail(`Selection overlaps a bundle root: ${rec.manifest.name}`);
  const plans=[];
  for(const rec of chosen){
    if(previous?.outcomes[plans.length]?.result==='completed'){plans.push(previous.plan[plans.length]);continue;}
    try{
      const preview=await deactivate(rec.manifest.name,[],{json:true,batch:true,harness},{records:rs,validation:v});
      plans.push({name:rec.manifest.name,manifest_sha256:rec.manifestSha256,steps:preview.plan,warnings:preview.warnings,plan_ref:preview.plan_ref});
    }catch(error){plans.push({name:rec.manifest.name,manifest_sha256:rec.manifestSha256,steps:[],skip_reason:String(error.message)});}
  }
  const fingerprint=sha256(JSON.stringify(plans));
  if(previous&&previous.fingerprint!==fingerprint)fail('Deactivation plan changed since saved receipt; preview a new selection');
  if(!opts.yes){
    const skipWarnings=p=>p.skip_reason?[{type:'deactivation-skip',message:`${p.name}: ${p.skip_reason}`}]:[];
    const warnings=plans.flatMap(p=>[...(p.warnings||[]),...skipWarnings(p)]);
    const data={plan_ref:fingerprint,selection:names,resume_id:previous?.id||null};
    const preview={command:'deactivate-selected',plan:plans.map(p=>({type:p.skip_reason?'skip':'deactivate',target:p.name,reason:p.skip_reason,steps:p.steps,detail:p.skip_reason||p.steps.map(step=>step.type+' '+step.target).join('; ')})),warnings,data};
    report(opts,{...preview,plan:plans},textPlanLines(preview));
    return;
  }
  if(!previous&&opts.expect!==fingerprint)fail('Deactivation plan changed or --expect missing; preview again');
  if(!opts.json&&!await confirm(`Deactivate ${names.length} selected Skills?`))return;
  const step=async i=>{
    const name=names[i];
    if(plans[i].skip_reason)return {name,result:'skipped',reason:plans[i].skip_reason};
    try{
      const fresh=skill(name,records());
      const preview=await deactivateCommand(name,[],{json:true,batch:true,harness});
      const current={name,manifest_sha256:fresh.manifestSha256,steps:preview.plan,warnings:preview.warnings,plan_ref:preview.plan_ref};
      if(JSON.stringify(current)!==JSON.stringify(plans[i]))throw new Error('Plan changed before execution');
      const result=await deactivateCommand(name,[],{yes:true,json:true,batch:true,harness});
      return {name,result:'completed',actions:result.actions,warnings:result.warnings};
    }catch(error){return {name,result:'failed',error:String(error.message).slice(0,1200)};}
  };
  const run=await runReceiptBatches({
    previous,maxBatches:max,step,
    createReceipt:()=>({...newBatchReceipt(plans,fingerprint,[],names),kind:'deactivate-selected',harness}),
    lockMessage:reason=>`Another sync-all run is active (${reason})`
  });
  const receipt=run.receipt;
  const outcomes=receipt.outcomes.filter(Boolean);
  const warnings=outcomes.flatMap(o=>o.warnings||[]);
  const errors=outcomes.filter(o=>o.result==='failed').map(o=>({code:'deactivation-failed',message:`${o.name}: ${o.error}`}));
  if(opts.json){
    const skillResults=names.map((name,i)=>receipt.outcomes[i]||{name,result:'not-attempted'});
    const data={run_id:receipt.id,pending:receipt.plan.length-outcomes.length,selection:names,skill_results:skillResults};
    emit(envelope({command:'deactivate-selected',actions:outcomes,errors,warnings,data}));
  }else console.log(`Deactivation ${receipt.id}: ${outcomes.length} attempted, ${errors.length} failed.`);
  if(errors.length||run.interrupted)process.exitCode=1;
}
export function provenanceList(opts){
  const rs=records();
  const rows=[];
  for(const r of rs.filter(r=>r.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name))){
    const pm=r.manifest.provenance_meta||{};
    const layer=pm.layer||'',origin=pm.origin||'',handle=pm.author_handle||'';
    const untagged=!layer&&!origin;
    if(opts.untagged&&!untagged)continue;
    if(opts.layer&&layer!==opts.layer)continue;
    if(opts.origin&&origin!==opts.origin)continue;
    if(opts.handle&&handle!==opts.handle)continue;
    rows.push(r);
  }
  if(opts.json){emit(envelope({command:'provenance list',data:{skills:rows.map(record=>({name:record.manifest.name,author:record.manifest.author,provenance:record.manifest.provenance_meta||{}}))}}));return;}
  for(const r of rows){
    const pm=r.manifest.provenance_meta||{};
    console.log(`${r.manifest.name.padEnd(44)} ${(pm.layer||'-').padEnd(10)} ${(pm.origin||'-').padEnd(14)} ${(pm.author_handle||'-').padEnd(10)} ${r.manifest.author||'-'}`);
  }
  console.log(`\n${rows.length} skill(s)${opts.untagged?' (untagged only)':''}`);
}
// Tags share normalization and validation with the UI.
function normalizeLabels(values,vocabulary){
  try{return validateLabels(values,vocabulary);}catch(error){fail(error.message);}
}
// --labels-map '{"skill-a":["x"],"skill-b":[]}' sets each listed Skill's tags in one reviewed plan.
function parseLabelsMap(value,vocabulary){
  let map;
  try{map=JSON.parse(String(value));}catch{fail('--labels-map needs a JSON object of Skill name to tag list.');}
  if(!map||typeof map!=='object'||Array.isArray(map)||!Object.keys(map).length||Object.values(map).some(labels=>!Array.isArray(labels)))fail('--labels-map needs a JSON object of Skill name to tag list.');
  if(Object.keys(map).length>500)fail('--labels-map accepts at most 500 Skills per plan.');
  return Object.fromEntries(Object.entries(map).map(([name,labels])=>{
    const normalized=normalizeLabels(labels,vocabulary);
    vocabulary.push(...normalized.map(label=>({label,count:0})));
    return [name,normalized];
  }));
}
export async function provenanceSet(argsRest,opts){
  if(opts.publication!==undefined&&!opts.json&&!opts.yes)fail('--publication needs a --json preview, then --yes --expect <plan_ref>');
  const allRecords=records();
  const vocabulary=tagVocabulary(allRecords.filter(record=>record.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name)).map(record=>({labels:record.manifest.provenance_meta?.labels||[]})));
  const labelsMap=opts.labelsMap!==undefined?parseLabelsMap(opts.labelsMap,vocabulary):null;
  if(labelsMap&&opts.labels!==undefined)fail('Use either --labels or --labels-map, not both.');
  const scopeCount=[Boolean(argsRest[0]),Boolean(opts.all),Boolean(opts.library),Boolean(opts.group),Boolean(labelsMap)].filter(Boolean).length;
  if(scopeCount!==1)fail('Choose exactly one provenance scope: a name, --all, --library, --group or --labels-map.');
  const selected=argsRest[0]|| (opts.all?'--all':opts.library?'--library':opts.group?'--group':labelsMap?'--labels-map':null);
  if(!selected)fail('Usage: pitbox provenance set <name|--all|--library L|--group P> [--layer L] [--labels a,b]');
  requireValidWorkspace(validateWorkspace(root,allRecords,{enforceBaseline:false}),opts.json);
  const chosen=labelsMap?Object.keys(labelsMap).map(name=>skill(name,allRecords))
    :selected==='--all'?allRecords.filter(record=>record.manifest?.name)
    :opts.library?allRecords.filter(record=>record.manifest?.library===opts.library)
      :opts.group?allRecords.filter(record=>record.manifest?.name?.startsWith(opts.group))
        :[skill(selected,allRecords)];
  if(!chosen.length)fail('no matching skills');
  const names={layer:'layer',origin:'origin',tool:'origin_tool',handle:'author_handle',url:'origin_url',ref:'origin_ref',labels:'labels',custom:'custom'};
  const updates=Object.entries(opts).filter(([key])=>key in names||key==='publication');
  if(!updates.length&&!labelsMap)fail('Provide at least one provenance field to update.');
  if(opts.layer&&!['internal','external','official'].includes(opts.layer))fail(`Invalid layer: ${opts.layer}`);
  if(opts.publication!==undefined&&!['private','eligible','published'].includes(opts.publication))fail('Invalid publication: choose private, eligible or published');
  if(opts.custom&&!/^[a-z][a-z0-9_-]*=/.test(opts.custom))fail('Custom metadata requires a key=value pair with a safe key.');
  const prepared=chosen.map(record=>{
    const original=fs.readFileSync(record.manifestPath,'utf8');
    const manifest=YAML.parse(original);
    if(!manifest||manifest.name!==record.manifest.name)fail(`Cannot update invalid manifest: ${record.relDir}`);
    const provenance={...(manifest.provenance_meta||{})};
    for(const [key,value] of updates){
      if(key==='publication'){manifest.publication=value;continue;}
      if(key==='labels'){provenance.labels=normalizeLabels(String(value).split(','),vocabulary);continue;}
      if(key==='custom'){
        const separator=value.indexOf('=');
        provenance.custom={...(provenance.custom||{}),[value.slice(0,separator)]:value.slice(separator+1)};
        continue;
      }
      provenance[names[key]]=value;
    }
    if(labelsMap)provenance.labels=labelsMap[record.manifest.name];
    manifest.provenance_meta=provenance;
    return {record,original,next:YAML.stringify(manifest,{sortMapEntries:true,lineWidth:0})};
  });
  const changedFields=Object.fromEntries(updates);
  if(opts.labels!==undefined)changedFields.labels=normalizeLabels(String(opts.labels).split(','),vocabulary).join(',');
  const plan=[...prepared.map(({record})=>({type:'provenance',target:record.manifest.name,fields:labelsMap?{labels:labelsMap[record.manifest.name]}:changedFields})),...projectionPlan];
  const planRef=planReference('provenance set',{plan,originals:prepared.map(entry=>sha256(entry.original))});
  checkPlanReference(opts,planRef);
  if(opts.publication!==undefined&&opts.yes&&opts.expect!==planRef)fail('Plan changed or --expect missing; request a fresh JSON preview');
  const warnings=chosen.length>50?[{type:'bulk',message:`${chosen.length} skills affected`}]:[];
  const intro=`Will update ${chosen.length} manifest(s): ${labelsMap?'tags per Skill':JSON.stringify(changedFields)}`;
  if(await previewOrConfirm(opts,{command:'provenance set',plan,warnings,data:{plan_ref:planRef}},'Apply provenance updates?',[intro])!=='apply')return;
  const backups=path.join(root,'private','local');fs.mkdirSync(backups,{recursive:true});
  const backupDirectory=fs.mkdtempSync(path.join(backups,'provenance-'));
  const lock=actionLock();
  let preserveBackup=false;
  try{
    for(const [index,entry] of prepared.entries())fs.writeFileSync(path.join(backupDirectory,`${index}.yaml`),entry.original);
    const applied=[];
    try{
      preserveScanReceipts(chosen,()=>{
        for(const entry of prepared)assertManifestCurrent(entry.record);
        for(const entry of prepared){writeManifest(entry.record,YAML.parse(entry.next));applied.push(entry);}
        const validation=validateWorkspace(root,records(),{enforceBaseline:false});
        if(validation.errors.length)throw new Error(validation.errors.join('; '));
      });
    }catch(error){
      const failed=[];
      for(const entry of applied.reverse())try{writeManifest(recordForDir(root,entry.record.dir),entry.original,undefined,{stamp:false});}catch(restoreError){failed.push(`${entry.record.manifest.name}: ${restoreError.message}`);}
      if(failed.length){preserveBackup=true;throw new Error(`Provenance update failed; backups preserved at ${backupDirectory}: ${failed.join('; ')}`,{cause:error});}
      throw error;
    }
    const projections=refreshProjections(warnings);
    opsAppend({command:'provenance set',skill:selected,harnesses:[],result:0});
    report(opts,
      {command:'provenance set',actions:[...plan.filter(entry=>entry.type!=='projection').map(entry=>({...entry,result:'updated'})),...projections.actions],warnings,data:{updated:prepared.length}},
      `PASS updated ${prepared.length} manifest(s).`
    );
  }finally{lock.release();if(!preserveBackup)fs.rmSync(backupDirectory,{recursive:true,force:true});}
}
