import {readOperationState} from '../lib/operations.mjs';
import {batchError,batchItem} from '../lib/batch-receipt.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {DISABLED_PREFIX,checkPlanReference,confirm,defaultTargets,fail,isLegacyInstallId,isUnusableInstall,nowIso,parseSkillLoose,planReference,readPreview,records,registryHarnesses,report,requireValidWorkspace,root,skillsCliSpec,textPlanLines} from '../lib/cli/core.mjs';
import {unsupportedTarget,HARNESS_PATHS,installationScopes,installTargets,installTargetInfo,isOwnTarget,storageGroups,directoryIdentity,harnessAuditDirs,harnessReadDirs,harnessSyncZones,legacyHarnessDirs,scanHarnessInstallations,scanHarnessSkills,scanTargetInstallations,zoneFolderOf,syncVisibility,visibilityLine,visibleHarnesses} from '../lib/harness-paths.mjs';
import {observeInstalledSkill} from '../lib/install-observation.mjs';
import {detectDrift,installationState,probeInstalledCopy,renamedAwayCandidate} from '../lib/drift.mjs';
import {loadWorkspace,normalizedBundleHash,offBundleMember,validateWorkspace} from '../lib/workspace.mjs';
import {atomicWriteFile,withWorkspaceRead} from '../lib/concurrency.mjs';
import {emit,envelope} from '../lib/json-envelope.mjs';
import {listMemberDirs} from './ingest.mjs';
import {assertSyncEligible,syncDestinationIdentities,syncSkillToHarnesses} from './sync.mjs';
import {exactScanHash,inspectSkill,scanBlocked,scanFields,scanReview} from '../lib/scan-state.mjs';
import {backupPlan} from '../lib/target-install.mjs';
import {compareSides,directorySide} from '../lib/copy-diff.mjs';
import {INSTALL_STATE_LABELS,partialCoverageLabel} from '../lib/install-state-labels.mjs';

export function installationScope(target){
  const zones=harnessSyncZones();
  const destination=zones[target];
  if(!destination)fail(`No known install directory for ${target}. Configure target verification before syncing.`);
  const shared=dir=>Object.entries(zones).filter(([id,location])=>id!=='agents'&&directoryIdentity(location)===directoryIdentity(dir)).map(([id])=>id);
  return {destination,real_destination:directoryIdentity(destination),shared_with:shared(destination)};
}
export function legacyInstallIdsForTarget(target){
  const aliases=installationScope(target).shared_with;
  return legacyHarnessDirs().filter(([id])=>aliases.some(alias=>id===`${alias}-legacy`||alias==='opencode'&&id==='opencode-old-legacy')).map(([id])=>id);
}
export function observedInstall(target,name){
  const zone=harnessSyncZones()[target];
  return zone?observeInstalledSkill(zone,name):'unverified';
}
export function folderInstallationScope(target){
  const info=installTargetInfo(target==='codex'?'agents':target);
  if(!info)fail(`No known install directory for ${target}. Configure target verification before syncing.`);
  return {destination:info.destination,real_destination:directoryIdentity(info.destination),shared_with:info.visible_to};
}
export function observedTargetInstall(target,name){
  const zone=installTargetInfo(target==='codex'?'agents':target)?.destination;
  return zone?observeInstalledSkill(zone,name):'unverified';
}
export function divergentHarnessCopies(record){
  const expected=normalizedBundleHash(record.dir);
  return scanHarnessSkills().filter(copy=>{
    if(copy.name!==record.manifest.name)return false;
    const observed=probeInstalledCopy({realpath:copy.dir},{withHash:true});
    return !observed.reason&&observed.sha!==expected;
  });
}
export function installConflictGuidance(record,targets,installations,retry){
  const name=record.manifest.name,copies=installations.get(name)?.perHarness||{};
  let sources=[];
  try{sources=divergentHarnessCopies(record);}catch{/* Unreadable content cannot be a safe update source. */}
  const safeSource=sources.length===1&&sources[0].dir;
  const seen=new Set(),lines=[];
  for(const target of targets){
    const location=path.join(folderInstallationScope(target).destination,name),identity=directoryIdentity(location);
    if(seen.has(identity))continue;
    seen.add(identity);
    lines.push(`Installed copy: ${location}; workspace copy: ${record.dir}.`,
      `keep the workspace version: move ${location} out of the harness folder after review, then rerun ${retry}`);
    lines.push(safeSource&&copies[target]?.realpath&&directoryIdentity(copies[target].realpath)===directoryIdentity(safeSource)
      ?`keep the installed version: pitbox update ${name} --from ${target} (preview first, then apply the printed confirmation command)`
      :`keep the installed version: compare and retain the chosen copy after review; ${sources.length>1?'multiple divergent harness copies exist':'no safe single update source is verified'}. Review every listed copy before retrying.`);
  }
  if(sources.length>1)lines.push(`Divergent harness copies: ${sources.map(copy=>copy.dir).join(', ')}.`);
  lines.push(`To compare the copies run pitbox diff ${name} --target ${targets[0]}; to keep the workspace version add --replace-divergent.`);
  return lines.join('\n');
}
export function assessInstallTarget(skillRecord,target,installations=scanHarnessInstallations()){
  // Older alignment callers supply harness keys for the shared zones.
  const folder=zoneFolderOf(target),name=skillRecord.manifest.name,source=installations.get(name);
  const copies=source?.perHarness||{};
  const entry=copies[target]||copies[folder]||Object.entries(copies).find(([id])=>!isLegacyInstallId(id)&&zoneFolderOf(id)===folder)?.[1];
  const mapped=new Map([[name,{...source,perHarness:{...copies,...(entry?{[folder]:entry}:{})}}]]);
  return {...assessDirectInstall(skillRecord,folder,mapped),target};
}
export function assessFolderTarget(skillRecord,target,installations){
  return assessDirectInstall(skillRecord,target,installations);
}
function assessDirectInstall(skillRecord,target,installations){
  const name=skillRecord.manifest.name;
  const copies=installations.get(name)?.perHarness||{};
  const legacy=isOwnTarget(target)?[]:legacyInstallIdsForTarget(target).filter(alias=>copies[alias]);
  if(legacy.length)return {target,action:'skip',reason:legacyHarnessDirs().filter(([id])=>legacy.includes(id)).map(([,dir])=>`Move or delete ${path.join(dir,name)} yourself after review (Pitbox never moves it), then run pitbox sync ${name} --target ${(target==='codex'?'agents':target)} --yes`).join('. ')};
  const existing=copies[target];
  if(!existing)return {target,action:'install'};
  if(isUnusableInstall(existing.kind))return {target,action:'skip',divergent:existing.kind==='invalid',reason:`${existing.kind} installation; preview a replacement with backup: pitbox sync ${name} --target ${target} --replace-divergent. Repair or move linked or unreadable folders out of the harness folder yourself before retrying pitbox sync ${name} --target ${target}.`};
  try{
    // normalizedBundleHash applies the shared installed file set (copy-set) for every target.
    const observed=probeInstalledCopy(existing,{withHash:true});
    if(observed.reason){
      const reason=`Invalid Skill folder. ${observed.reason}. Preview a replacement with backup: `+
        `pitbox sync ${name} --target ${target} --replace-divergent.`;
      return {target,action:'skip',divergent:true,reason};
    }
    const drift=detectDrift({installedVersion:observed.version,registryVersion:String(skillRecord.manifest.version),
      installedSkillSha:observed.sha,registrySkillSha:normalizedBundleHash(skillRecord.dir)});
    if(!drift)return {target,action:'already-installed'};
    if(drift.direction==='behind'){
      const reason=drift.content_changed?'Sync replaces the lower-version copy, including the differing content.':undefined;
      return {target,action:'refresh',...(reason?{reason}:{})};
    }
    return {target,action:'skip',divergent:true,reason:installConflictGuidance(skillRecord,[target],installations,`pitbox sync ${name} --target ${(target==='codex'?'agents':target)} --yes`)};
  }catch{return {target,action:'skip',reason:'installed SKILL.md cannot be read safely'};}
}
function loadGovernedIndex(rs){
  const idx=new Map();
  for(const r of rs)if(r.manifest?.name)idx.set(r.manifest.name,r);
  return idx;
}
function loadRegistryContentHashMap(rs,options){
  const idx=new Map();
  for(const record of rs)if(record.manifest?.name&&!record.invalid)idx.set(record.manifest.name,normalizedBundleHash(record.dir,options?{...options,skillText:record.skillText}:undefined));
  return idx;
}
export function harnessAuditCommand(opts){
  return withWorkspaceRead(root,()=>{
    const targets=installTargets();
    const identity=()=>targets.map(({destination})=>{
      const stat=fs.statSync(destination,{throwIfNoEntry:false});
      return stat&&`${stat.dev}:${stat.ino}:${stat.mtimeMs}`;
    }).join('|');
    const before=identity();
    const report=auditWorkspace(opts);
    // A replacement can change the listing between enumeration and drift probes.
    return before===identity()?report:auditWorkspace(opts);
  },opts.skill)();
}
function auditWorkspace(opts){
  const started=nowIso();
  if(opts.skill!==undefined&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(opts.skill)))fail('Invalid Skill name');
  const selected=opts.skill?[opts.skill]:undefined;
  // Audit needs one normalized bundle digest, not mutation/baseline fingerprints.
  const rs=loadWorkspace(root,{withBundleHashes:false,names:selected});
  if(!selected){
    const v=validateWorkspace(root,rs,{enforceBaseline:false});
    requireValidWorkspace(v,opts.json);
  }
  const governed=loadGovernedIndex(rs);
  const offRecords=rs.filter(record=>record.manifest?.enabled===false);
  const normalizedSkills=new Map();
  const registryContentHashes=loadRegistryContentHashMap(rs,{normalizedSkills});
  const dirs=harnessAuditDirs();
  const targetList=installTargets(),groups=storageGroups(),readDirs=harnessReadDirs();
  const targetScan=scanTargetInstallations(undefined,selected);
  // Build the compatibility harness view from the same physical target scan.
  const aliases=dirs.map(([id,dir])=>[id,targetList.find(target=>directoryIdentity(target.destination)===directoryIdentity(dir))?.id]);
  const scan=new Map([...targetScan].map(([name,entry])=>[name,{realpaths:entry.realpaths,perHarness:{
    ...Object.fromEntries(Object.entries(entry.perHarness).filter(([id])=>isLegacyInstallId(id))),
    ...Object.fromEntries(aliases.filter(([,id])=>entry.perHarness[id]).map(([id,target])=>[id,entry.perHarness[target]]))
  }}]));
  const readVisibility=new Map(Object.values(readDirs).flat().map(dir=>[dir,visibleHarnesses([dir])]));
  const probes=new Map();
  const comparisons=new Map(),workspaceSides=new Map();
  function changedFiles(record,copy){
    if(!comparisons.has(copy.realpath)){
      try{
        if(!workspaceSides.has(record.dir))workspaceSides.set(record.dir,directorySide(record.dir));
        const diff=compareSides(workspaceSides.get(record.dir),directorySide(copy.realpath),{maxHunkLines:0});
        comparisons.set(copy.realpath,{changed_files:diff.counts.changed+diff.counts.added+diff.counts.removed,comparison_incomplete:diff.truncated});
      }catch{comparisons.set(copy.realpath,{changed_files:null,comparison_incomplete:true});}
    }
    return comparisons.get(copy.realpath);
  }
  function probe(copy,{withHash=true}={}){
    if(!copy?.realpath||isUnusableInstall(copy.kind))return probeInstalledCopy(copy);
    if(!probes.has(copy.realpath)){
      probes.set(copy.realpath,probeInstalledCopy(copy,{withHash,normalizedSkills}));
    }
    return probes.get(copy.realpath);
  }
  const legacyHints=legacyHarnessDirs().filter(([id])=>[...targetScan.values()].some(entry=>{const copy=entry.perHarness[id];return copy?.realpath&&copy.kind!=='invalid';})).map(([id,dir])=>{
    const target=id==='opencode-old-legacy'?'opencode':id.replace(/-legacy$/,'');
    return {id,directory:dir,destination:harnessSyncZones()[target],hint:`Move hint: ~/${path.relative(os.homedir(),dir).replaceAll(path.sep,'/')} -> ~/${HARNESS_PATHS[target].global} (${installationScope(target).shared_with.map(id=>HARNESS_PATHS[id].label).sort().join(', ')}); review both folders before moving approved copies manually. Nothing moves automatically.`};
  });
  const absentDirs=dirs.filter(([,d])=>!fs.existsSync(d)).map(([id])=>id);
  const governedNames=[...governed.keys()];
  const skills=[];
  // Foreign containers without SKILL.md are not Skills; governed folders remain visible.
  const names=[...new Set([...scan.keys(),...targetScan.keys(),...governed.keys()])].filter(name=>governed.has(name)||Object.values(targetScan.get(name)?.perHarness||{}).some(copy=>copy.kind!=='invalid'||copy.realpath&&fs.existsSync(path.join(copy.realpath,'SKILL.md')))).sort((a,b)=>a.localeCompare(b));
  for(const name of names){
    const e=scan.get(name);
    const g=governed.get(name);
    const enabled=g?g.manifest.enabled!==false:null;
    const blockedByOff=g&&enabled?offBundleMember(g,offRecords)?.manifest.name:undefined;
    const installedIds=e?dirs.map(([id])=>id).filter(id=>e.perHarness[id]):[];
    const legacyIds=e?Object.keys(e.perHarness).filter(isLegacyInstallId):[];
    const declared=g?groups.filter(group=>(g.manifest.targets||[]).some(id=>id===group.id||group.members.includes(id))).map(group=>({...group,shared_with:group.members})):[];
    let status='disabled-leftover';
    const installed={};
    const registrySha=registryContentHashes.get(name);
    if(g&&e){
      for(const id of installedIds){
        const copy=e.perHarness[id];
        if(copy.kind!=='copy')continue;
        const observed=probe(copy);
        installed[id]={version:observed.version??null,sha_match:observed.sha&&registrySha?observed.sha===registrySha:null};
      }
    }
    const readLocations=[...readVisibility.keys()].filter(dir=>fs.existsSync(path.join(dir,name,'SKILL.md')));
    const alsoVisible=Object.keys(HARNESS_PATHS).filter(id=>!installedIds.includes(id)&&readLocations.some(dir=>readVisibility.get(dir).includes(id)));
    const targetEntry=targetScan.get(name);
    const served=new Set(targetList.filter(target=>{
      const copy=targetEntry?.perHarness[target.id];
      return copy&&!isUnusableInstall(copy.kind)&&!probe(copy).reason;
    }).flatMap(target=>target.visible_to));
    const covered=declared.filter(scope=>
      scope.shared_with.filter(id=>(g.manifest.targets||[]).includes(id)).every(id=>served.has(id)));
    const coverage=g?{installed:covered.length,total:declared.length}:null;
    const targets=Object.fromEntries(targetList.map(target=>{
      if(target.linked_to)return [target.id,{kind:'linked',state:'linked',linked_to:target.linked_to,visible_to:target.visible_to}];
      const copy=targetEntry?.perHarness[target.id],observed=probe(copy);
      const kind=observed.reason&&copy?.kind!=='broken'?'invalid':copy?.kind||'missing';
      const drift=g&&copy&&!observed.reason?detectDrift({installedVersion:observed.version,registryVersion:String(g.manifest.version),installedSkillSha:observed.sha,registrySkillSha:registryContentHashes.get(name)}):null;
      const declared=enabled&&g?.manifest.lifecycle==='active'&&target.visible_to.some(id=>(g.manifest.targets||[]).includes(id)&&!served.has(id));
      return [target.id,{kind,state:installationState({kind,governed:!!g,declared,drift}),reason:observed.reason||null,drift,...(drift?changedFiles(g,copy):{}),installed_version:observed.version??null,registry_version:g?String(g.manifest.version):null,visible_to:target.visible_to}];
    }));
    // The printed folders that matter for this Skill: those with a usable copy for a declared agent, plus those whose
    // declared agent no installed folder serves (state missing). A folder another copy already covers is not counted.
    const folderTargets=g?targetList.filter(target=>target.available&&!target.linked_to):[];
    const usable=folderTargets.filter(target=>!['missing','broken','invalid'].includes(targets[target.id].kind)
      &&target.visible_to.some(id=>(g.manifest.targets||[]).includes(id))).length;
    const folders=g?{installed:usable,total:usable+folderTargets.filter(target=>targets[target.id].state==='missing').length}:null;
    const states=Object.values(targets).map(target=>target.state);
    const actual=Object.values(targets).filter(target=>!['missing','linked'].includes(target.kind));
    if(!name.startsWith(DISABLED_PREFIX)){
      if(states.includes('broken'))status='broken-link';
      else if(states.includes('invalid'))status='invalid-install';
      else if(!g)status=renamedAwayCandidate(name,governedNames)?'renamed-away':'ungoverned';
      else if(!actual.length)status=legacyIds.length?'legacy-only':'registry-only';
      else if(actual.some(target=>target.drift))status='drifted';
      else status=states.includes('missing')?'partial':'consistent';
    }
    const drift=actual.find(target=>target.drift)?.drift??null;
    skills.push({name,targets,coverage,folders,also_visible_to:alsoVisible,kind:e?Object.fromEntries(installedIds.map(id=>[id,e.perHarness[id].kind])):{},legacy_present:legacyIds,realpaths:e?[...e.realpaths]:[],registry:{path:g?g.relDir:null,lifecycle:g?.manifest.lifecycle??null,enabled,...(blockedByOff?{blocked_by_off:blockedByOff}:{}),version:g?String(g.manifest.version):null,targets:g?.manifest.targets??null},present:installedIds,installed,status,version_checked:true,drift});
  }
  const counts={};for(const s of skills)counts[s.status]=(counts[s.status]||0)+1;
  const driftCounts={};
  for(const s of skills)if(s.drift)driftCounts[`${s.drift.direction}/${s.drift.kind}`]=(driftCounts[`${s.drift.direction}/${s.drift.kind}`]||0)+1;
  // Storage groups list physical folders. The legacy counts below still cover the default zones.
  const groupsWithLoad=new Map(groups.map(group=>[group.real_destination,{
    ...group,load_estimate:{skills:0,description_chars:0}
  }]));
  const loadGroupsByTarget=new Map();
  for(const target of targetList.filter(target=>!target.linked_to)){
    const identity=directoryIdentity(target.destination);
    if(!groupsWithLoad.has(identity)){
      groupsWithLoad.set(identity,{
        id:target.id,label:target.label,destination:target.destination,real_destination:identity,
        members:target.visible_to,load_estimate:{skills:0,description_chars:0}
      });
    }
    loadGroupsByTarget.set(target.id,groupsWithLoad.get(identity));
  }
  const loadScan=selected?scanTargetInstallations():targetScan;
  for(const {perHarness} of loadScan.values()){
    const counted=new Set();
    for(const [id,copy] of Object.entries(perHarness)){
      const group=loadGroupsByTarget.get(id);
      if(!group||counted.has(group))continue;
      const observed=probe(copy,{withHash:false});
      if(observed.description==null)continue;
      counted.add(group);
      group.load_estimate.skills++;
      group.load_estimate.description_chars+=[...observed.description].length;
    }
  }
  const groupCounts=Object.fromEntries(storageGroups().map(group=>[group.id,skills.filter(s=>group.members.some(id=>s.present.includes(id))).length]));
  const perHarness={};for(const [id] of dirs)perHarness[id]=skills.filter(s=>s.present.includes(id)).length;
  const only={};
  for(const s of skills){
    if(!s.registry.lifecycle)continue;
    if(s.status==='ungoverned'||s.status==='registry-only')continue;
    if(s.present.length===1)only[`${s.present[0]}-only`]=(only[`${s.present[0]}-only`]||[]).concat(s.name);
  }
  const routerGuarantee=(()=>{
      const checked=[];
      for(const s of skills){
        if(!s.registry||!s.registry.path)continue;
        const record=governed.get(s.name);
        if(record?.manifest.artifact_type!=='bundle'&&!s.name.endsWith('-library'))continue;
        const rel=path.join(root,s.registry.path);
        // A Bundle router without skills/ is broken; a standalone Skill is not a router.
        checked.push(s.name);
        if(!fs.existsSync(rel)){s.router_guarantee='fail:missing-bundle-dir';continue;}
        if(!fs.existsSync(path.join(rel,'skills'))){s.router_guarantee='fail:no-skills-dir';continue;}
        const routerMd=path.join(rel,'SKILL.md');
        if(!fs.existsSync(routerMd)){s.router_guarantee='fail:no-router-skill-md';continue;}
        try{
          const fm=parseSkillLoose(fs.readFileSync(routerMd,'utf8'))?.frontmatter||{};
          const desc=String(fm.description||'');
          const members=listMemberDirs(rel).length;
          const routing=/route|router|sub-skill|member|entry/i.test(desc);
          if(!routing&&members>0)s.router_guarantee='fail:router-description-not-routing';
          else s.router_guarantee='passed';
        }catch{ s.router_guarantee='fail:router-skill-md-unreadable'; }
      }
      const bad=[];
      for(const s of skills)if(s.router_guarantee&&s.router_guarantee!=='passed')bad.push({name:s.name,reason:s.router_guarantee});
      return {checked:checked.length,violations:bad};
    })();
  const violations=readPreview(routerGuarantee.violations,opts.all);
  if(opts.json){
    const payload={
      install_targets:targetList,storage_groups:[...groupsWithLoad.values()],started,generated:nowIso(),machine:os.hostname(),
      version_check:'per-target version+normalized-bundle-sha (run-local probes and bounded SKILL.md normalization cache)',
      schema_version:2,harnesses:{per_skill_counts:perHarness,storage_group_counts:groupCounts,absent_dirs:absentDirs},
      legacy_hints:legacyHints,counts,drift_counts:driftCounts,only,router_guarantee:routerGuarantee,skills
    };
    return ()=>{
      if(!selected)atomicWriteFile(path.join(root,'registry','harness-audit.json'),JSON.stringify(payload,null,2));
      const visible=readPreview(skills,opts.all);
      const onlyPreview=Object.fromEntries(Object.entries(only).map(([id,names])=>[id,readPreview(names,opts.all)]));
      const onlyOmitted=Object.fromEntries(Object.entries(only).filter(([id,names])=>names.length>onlyPreview[id].length)
        .map(([id,names])=>[id,names.length-onlyPreview[id].length]));
      const omitted={
        ...(visible.length<skills.length?{skills:skills.length-visible.length}:{}),
        ...(violations.length<routerGuarantee.violations.length?{router_violations:routerGuarantee.violations.length-violations.length}:{}),
        ...(Object.keys(onlyOmitted).length?{only:onlyOmitted}:{})
      };
      const operation=readOperationState(root);
      emit(envelope({command:'harness audit',data:{...payload,skills:visible,only:onlyPreview,router_guarantee:{...routerGuarantee,violations},...(Object.keys(omitted).length?{omitted}:{}),...operation,...(operation.operation_running?{stale:true,snapshot_age:Math.max(0,Date.now()-Date.parse(payload.generated))}:{})}}));
    };
  }
  const rows=opts.all?skills:skills.filter(row=>row.registry.lifecycle!=='deprecated');
  const visible=readPreview(rows,opts.all);
  const stateCell=target=>INSTALL_STATE_LABELS[target.state]+(target.drift?.content_changed?' + content differs':'');
  const columns=targetList.filter(target=>target.available&&!target.linked_to).map(target=>{
    const label=target.id==='agents'?'General agents':HARNESS_PATHS[target.id].label;
    return {...target,label,width:Math.max(label.length,...rows.map(row=>stateCell(row.targets[target.id]).length))};
  });
  const short=(text,width)=>text.length>width?text.slice(0,width-1)+'~':text.padEnd(width);
  return ()=>{
    console.log(`${'NAME'.padEnd(28)} ${columns.map(column=>column.label.padEnd(column.width)).join(' | ')} ${'LIFECYCLE'.padEnd(11)} ${'VER'.padEnd(8)} COVERAGE`);
    for(const s of visible){
      const states=columns.map(column=>stateCell(s.targets[column.id]).padEnd(column.width)).join(' | ');
      const coverage=partialCoverageLabel(s.folders)||(s.folders?`${s.folders.installed}/${s.folders.total} folders`:'-');
      console.log(`${short(s.name,28)} ${states} ${short(s.registry.lifecycle??'-',11)} ${short(s.registry.version??'-',8)} ${coverage}`);
    }
    console.log('\nHARNESSES');
    for(const column of columns)console.log(`  ${column.id}=${skills.filter(row=>!['missing','not_installed','linked'].includes(row.targets[column.id].state)).length}`);
    const stateCounts=new Map();
    for(const row of rows)for(const column of columns){
      const state=row.targets[column.id].state;
      stateCounts.set(state,(stateCounts.get(state)||0)+1);
    }
    console.log('\nINSTALLATION STATES');
    console.log(`  ${[...stateCounts].map(([state,count])=>`${INSTALL_STATE_LABELS[state]}=${count}`).join(', ')||'none'}`);
    const loadGroups=[...groupsWithLoad.values()].filter(group=>fs.existsSync(group.destination));
    if(loadGroups.length){
      console.log('\nLOAD ESTIMATE (per agent folder, an estimate of what loads in every session)');
      for(const {label,members,load_estimate:load} of loadGroups){
        const readers=members.map(member=>HARNESS_PATHS[member].label).join(', ');
        console.log(`  ${label}: ${load.skills} Skill(s), ${load.description_chars} description characters (estimate).`+
          ` Expected readers: ${readers}.`);
      }
    }
    console.log('\nBUNDLE CHECKS');
    console.log(`  ${routerGuarantee.checked} bundle(s) checked, ${routerGuarantee.violations.length} violation(s)${violations.length?`: ${violations.map(entry=>`${entry.name}: ${entry.reason}`).join(', ')}`:''}`);
    console.log('\nTIP: Use --json for full names and versions.');
    console.log('TIP: Compare differing copies before choosing which version to keep.');
    for(const entry of legacyHints)console.log(`TIP: ${entry.hint}`);
    if(violations.length<routerGuarantee.violations.length)console.log(`Router violations: Showing ${violations.length} of ${routerGuarantee.violations.length}. Use --all for every entry.`);
    if(visible.length<rows.length)console.log(`Showing ${visible.length} of ${rows.length}. Use --all for every entry.`);
  };
}
function harnessSyncTargets(opts){
  const known=registryHarnesses();
  // 'agents' is accepted as a sync target for the canonical universal dir
  // (~/.agents/skills) used by the skills CLI; it is not a harnesses.yaml id.
  const knownSync=(t)=>t==='agents'||t in known;
  if(opts.align){
    const list=String(opts.align).split(',').map(x=>x.trim()).filter(Boolean);
    const unknown=list.filter(t=>!knownSync(t));
    if(unknown.length)throw unsupportedTarget(unknown);
    return [...new Set(list.flatMap(id=>id==='agents'?installationScope('agents').shared_with:[id]))];
  }
  if(opts.target){
    if(opts.target==='registry')return defaultTargets();
    if(!knownSync(opts.target))throw unsupportedTarget([opts.target]);
    return opts.target==='agents'?installationScope('agents').shared_with:[opts.target];
  }
  return defaultTargets();
}
export async function harnessSyncCommand(opts){
  const rs=records();
  const v=validateWorkspace(root,rs.filter(record=>!record.invalid),{enforceBaseline:false});
  requireValidWorkspace(v,opts.json);
  const targets=harnessSyncTargets(opts);
  for(const target of targets)installationScope(target);
  const governed=loadGovernedIndex(rs);
  let scope;
  if(opts.skill){
    const s=governed.get(String(opts.skill));
    if(!s)fail(`Unknown skill: ${opts.skill}`);
    assertSyncEligible(s);
    scope=[s];
  }else{
    scope=rs.filter(r=>r.manifest?.lifecycle==='active'&&r.manifest.artifact_type==='skill'&&r.manifest.runtime_scope==='portable');
  }
  for(const record of scope)assertSyncEligible(record);
  const zones=harnessSyncZones();
  const scan=scanHarnessInstallations([['agents',zones.agents]]);
  const registryContentHashes=loadRegistryContentHashMap(rs);
  // Presence per target = skill dir with SKILL.md in the target's install zone.
  // Codex, Pi and the internal agents alias share the canonical ~/.agents/skills.
  const presentIn=(name,t)=>{
    if(t==='pi'&&!fs.existsSync(zones.pi))return false;
    const e=scan.get(name);
    if(e?.perHarness[t])return !isUnusableInstall(e.perHarness[t].kind);
    const zoneReal=(()=>{try{return fs.realpathSync(zones[t]);}catch{return null;}})();
    if(zoneReal){
      const prefix=zoneReal.toLowerCase()+path.sep;
      if(e&&[...e.realpaths].some(rp=>String(rp).toLowerCase().startsWith(prefix)))return true;
    }
    return false;
  };
  let plan=[];const ungovernedWarns=[];
  for(const r of scope){
    const name=r.manifest.name;
    if(!governed.has(name)){ungovernedWarns.push(name);continue;}
    for(const t of targets){
      const compatible=r.manifest.targets?.includes(t);
      if(!compatible){plan.push({skill:name,harness:t,action:'skip (incompatible)'});continue;}
      if(!presentIn(name,t)){
        if(isUnusableInstall(scan.get(name)?.perHarness[t]?.kind)){plan.push({skill:name,harness:t,action:'skip (broken-or-invalid install)'});continue;}
        const legacyIds=legacyInstallIdsForTarget(t);
        if(legacyIds.some(id=>isUnusableInstall(scan.get(name)?.perHarness[id]?.kind))){plan.push({skill:name,harness:t,action:'skip (broken-or-invalid install)'});continue;}
        if(legacyIds.some(id=>scan.get(name)?.perHarness[id]))plan.push({skill:name,harness:t,action:'skip (legacy-only: review before install)'});
        else plan.push({skill:name,harness:t,action:'install'});
        continue;
      }
      // Only a verified version difference can qualify an installed copy for automatic refresh.
      const copy=scan.get(name)?.perHarness[t];
      const observed=probeInstalledCopy(copy,{withHash:true});
      const registrySha=registryContentHashes.get(name);
      const d=!observed.reason&&detectDrift({installedVersion:observed.version,registryVersion:String(r.manifest.version),
        installedSkillSha:observed.sha,registrySkillSha:registrySha});
      if(!copy||observed.reason||!registrySha)plan.push({skill:name,harness:t,action:'skip (broken-or-invalid install)'});
      else if(d?.kind==='content')plan.push({skill:name,harness:t,action:'skip (content-diverged: review copy)'});
      else if(d?.direction==='ahead')plan.push({skill:name,harness:t,action:'skip (ahead: use pitbox update)'});
      else if(d)plan.push({skill:name,harness:t,action:'refresh',content_changed:d.content_changed===true});
      else plan.push({skill:name,harness:t,action:'none'});
    }
  }
  const groupPairs=new Map();
  for(const pair of plan){
    const scope=installationScopes([pair.harness])[0];
    const key=JSON.stringify([pair.skill,scope.real_destination]);
    const existing=groupPairs.get(key);
    if(!existing||existing.action==='skip (incompatible)'&&pair.action!=='skip (incompatible)')groupPairs.set(key,{...pair,scope});
  }
  plan=[...groupPairs.values()];
  const scanned=[],scanErrors=[],limited=new Set();
  for(const record of scope){
    try{
      if(record.loadError)throw Object.assign(new Error(record.loadError.message),record.loadError);
      scanned.push(inspectSkill(record.dir,record.manifest.name));
    }catch(error){
      if(error.code!=='scan-limit')throw error;
      limited.add(record.manifest.name);
      scanErrors.push(batchError('scan-limit',error.message,'Reduce the source size or depth, then preview sync again.',{skill:record.manifest.name}));
    }
  }
  if(scanErrors.length)process.exitCode=1;
  plan=plan.map(pair=>limited.has(pair.skill)&&['install','refresh'].includes(pair.action)?{...pair,action:'skip (scan-limit)'}:pair);
  const changes=plan.filter(pair=>['install','refresh'].includes(pair.action));
  const scopeReview=scanReview(scanned,opts,{beforeSync:true,strictSkills:new Set(changes.map(pair=>pair.skill))});
  const blocks=new Map();
  for(const error of scopeReview.errors)if(!blocks.has(error.skill))blocks.set(error.skill,error);
  const mutating=changes.filter(pair=>!blocks.has(pair.skill));
  const limitedItems=scanErrors.map(error=>batchItem({skill:error.skill},'skipped',error));
  const blockedItems=changes.filter(pair=>blocks.has(pair.skill)).map(pair=>
    batchItem({skill:pair.skill,target:zoneFolderOf(pair.harness)},'failed',blocks.get(pair.skill)));
  const ahead=plan.filter(p=>p.action.startsWith('skip (ahead'));
  const content=plan.filter(p=>p.action.startsWith('skip (content-diverged'));
  const incompatible=plan.filter(p=>p.action==='skip (incompatible)');
  const legacy=plan.filter(p=>p.action.startsWith('skip (legacy-only'));
  const invalid=plan.filter(p=>p.action==='skip (broken-or-invalid install)');
  const warnings=[
    ...ahead.map(({skill,harness})=>({type:'ahead-skip',message:`${skill} in ${harness} has a higher version than the registry`})),
    ...content.map(({skill,harness})=>({
      type:'content-diverged',message:`${skill} in ${harness} differs without a clear version direction`
    })),
    ...incompatible.map(({skill,harness})=>({type:'incompatible',message:`${skill} does not target ${harness}`})),
    ...legacy.map(({skill,harness})=>({
      type:'legacy-only',message:`${skill} has a legacy ${harness} copy; review it before a universal install`
    })),
    ...invalid.map(({skill,harness})=>({
      type:'invalid-install',message:`${skill} in ${harness} has an invalid Skill folder or broken link`
    })),
    ...ungovernedWarns.map(name=>({type:'ungoverned',message:`${name} needs adoption before sync`}))
  ];
  const summary={install:mutating.filter(pair=>pair.action==='install').length,refresh:mutating.filter(pair=>pair.action==='refresh').length,ahead:ahead.length,content_diverged:content.length,incompatible:incompatible.length,legacy:legacy.length,invalid:invalid.length,ungoverned:ungovernedWarns.length,scan_limited:plan.filter(pair=>pair.action==='skip (scan-limit)').length,unchanged:plan.filter(pair=>pair.action==='none').length};
  const scans=new Map(scanned.map(unit=>[unit.name,unit]));
  const planRows=plan.map(pair=>({type:pair.action,...pair.scope,target:`${pair.skill} -> ${pair.scope.target}`,...(pair.action==='refresh'?{backup_dir:scan.get(pair.skill)?.perHarness[pair.harness]?.kind==='copy'?backupPlan(pair.skill,pair.scope.target):null,backup_note:'Installed copies are preserved; links are not backed up.'}:{}),...(scans.has(pair.skill)?scanFields(scans.get(pair.skill)):{})}));
  const refreshWarnings=mutating.filter(pair=>pair.action==='refresh'&&pair.content_changed).map(pair=>({
    type:'refresh-content',message:`${pair.skill} in ${pair.harness} has differing content that this refresh replaces.`,
    review_command:`pitbox diff ${pair.skill} --target ${pair.scope.target}`
  }));
  const scanWarnings=scopeReview.warnings;
  const allWarnings=[...warnings,...refreshWarnings,...scanWarnings];
  const pending=[...new Set(mutating.map(pair=>pair.skill))].map(name=>{
    const targets=mutating.filter(pair=>pair.skill===name).map(pair=>pair.harness);
    return {name,targets,expectedHash:exactScanHash(governed.get(name).dir),expectedDestinations:syncDestinationIdentities(name,targets.map(target=>zoneFolderOf(target)))};
  });
  const items=[...limitedItems,...blockedItems],visibility=syncVisibility(targets);
  const planRef=planReference('harness sync',{pending,targets,plan:planRows,scans:scanned.map(unit=>[unit.name,unit.hash]),items});
  const preview={command:'harness sync',plan:planRows.filter((_,index)=>!blocks.has(plan[index].skill)||
    !['install','refresh'].includes(plan[index].action)),errors:scanErrors,warnings:allWarnings,data:{summary,visibility,plan_ref:planRef,items}};
  if(opts.yes&&opts.expect!==undefined&&opts.expect!==planRef){
    const diagnostic=batchError('plan-stale','The Agent sync plan changed.',
      'Preview Agent sync again and use the new plan reference.',{source:'Agent sync'});
    throw Object.assign(new Error(diagnostic.message),diagnostic);
  }
  checkPlanReference(opts,planRef);
  if(!mutating.length&&blocks.size&&scanBlocked('harness sync',opts,{...scopeReview,errors:[...scanErrors,...scopeReview.errors],warnings:allWarnings},planRows,preview.data))return;
  if(opts.json&&!opts.yes){emit(envelope(preview));return;}
  if(!opts.json){
    for(const {error} of items)console.error(`ERROR ${error.skill}: ${error.code}: ${error.message}\nTIP: ${error.hint}`);
    for(const name of ungovernedWarns)console.log(`WARN ungoverned, run adopt first: ${name}`);
    console.log(`\nPLAN: ${summary.install} install(s), ${summary.refresh} refresh(s), ${summary.unchanged} already-consistent pairs, ${summary.ahead} ahead-skip(s), ${summary.content_diverged} content conflicts, ${summary.legacy} legacy-only, ${summary.invalid} broken/invalid, ${summary.incompatible} incompatible, ${summary.ungoverned} ungoverned`);
    const lines=preview.plan.map(row=>`PLAN ${row.type}: ${row.target} (${row.label})`);
    report(opts,preview,textPlanLines({...preview,warnings:refreshWarnings},lines,{applied:opts.yes||!mutating.length}));
    for(const line of scopeReview.notableLines)console.log(line);
    console.log(visibilityLine(syncVisibility(targets)));
    if(ahead.length){
      const newer=[...new Set(ahead.map(pair=>pair.skill))];
      console.log(`NOTE: ${newer.length} skill(s) have copies newer than the registry. They are excluded from refresh; `
        +(newer.length===1?`pitbox update ${newer[0]} brings the registry forward.`
          :`pitbox update brings each forward: ${newer.join(', ')}.`));
    }
  }
  if(!mutating.length){
    report(opts,
      {command:'harness sync',actions:[],errors:scanErrors,warnings:allWarnings,data:{summary,visibility,plan_ref:planRef,items}},
      scanErrors.length?`\nPARTIAL ${scanErrors.length} Skill(s) exceeded scan limits; 0 changes.`:`\nPASS already consistent: ${plan.length} skill-harness pair(s), 0 changes; no ops entries written (idempotent).`
    );
    return;
  }
  if(!opts.json){
    console.log(`\nWill run ${mutating.length} skill-harness pair(s) via npx ${skillsCliSpec} add (ahead-copies excluded).`);
    if(!await confirm('Execute harness sync plan?'))return;
  }
  const actions=[],errors=[...scanErrors,...blocks.values()],appliedScanWarnings=[];
  for(const {name:skillName,targets:tg,expectedDestinations,expectedHash} of pending){
    const r=governed.get(skillName);
    const isRefresh=mutating.some(pair=>pair.skill===skillName&&pair.action==='refresh');
    try{
      const result=await syncSkillToHarnesses(r,v,tg,{command:isRefresh?'harness sync refresh':'harness sync',exactTargets:true,jsonMode:!!opts.json,confirmed:true,quietScan:true,scanOptions:opts,expectedDestinations,expectedHash});
      if(result){
        actions.push({type:isRefresh?'refresh':'install',target:skillName,result:'completed',observed:result.observed,backups:result.backups||[]});
        for(const target of result.targets)items.push(batchItem({skill:skillName,target},'succeeded'));
        appliedScanWarnings.push(...(result.scanWarnings||[]));
      }
    }catch(error){
      const code=/^(?:plan-stale$|workspace-busy$|lock-recovery-busy$|scan-)/.test(error.code)?error.code:'sync-failed';
      const diagnostic=batchError(code,error.message,error.hint||'Review the Agent destination and preview sync again.',{skill:skillName});
      errors.push(diagnostic);
      for(const target of tg)items.push(batchItem({skill:skillName,target},'failed',diagnostic));
      if(!opts.json)console.error(`${skillName}: ${code}: ${diagnostic.message}\nTIP: ${diagnostic.hint}`);
    }
  }
  const seen=new Set();
  const envelopeWarnings=allWarnings.concat(appliedScanWarnings).filter(warning=>{const key=JSON.stringify(warning);if(seen.has(key))return false;seen.add(key);return true;});
  report(opts,
    {command:'harness sync',actions,errors,warnings:envelopeWarnings,data:{summary,visibility,plan_ref:planRef,items}},
    `\nSUMMARY: ${actions.length} skill(s) synchronized, ${errors.length} failed, ${summary.unchanged} already consistent; `+
      `ahead-skipped ${summary.ahead}; skipped ungoverned ${summary.ungoverned}`
  );
  if(errors.length)process.exitCode=1;
}
