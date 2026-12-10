import {readOperationState} from '../lib/operations.mjs';
// Projection callers own the workspace action lock; this helper only writes derived files.
import fs from 'node:fs';
import path from 'node:path';
import {
  root,isUnusableInstall,isLegacyInstallId,records,nowIso,parseSkillLoose,requireValidWorkspace,previewOrConfirm,
  actionLock,opsAppend,readPreview,report,fail,planReference,checkPlanReference
} from '../lib/cli/core.mjs';
import {atomicWriteFile} from '../lib/concurrency.mjs';
import {scanHarnessInstallations} from '../lib/harness-paths.mjs';
import {envelope,emit} from '../lib/json-envelope.mjs';
import {loadWorkspace,validateWorkspace,registryText,repoMapText} from '../lib/workspace.mjs';
import {buildInstallStatus} from '../lib/install-status.mjs';

export const projectionPlan=['registry/skills.yaml','REPO_MAP.md'].map(target=>({type:'projection',target}));

export function writeProjections({withLibraries=false,actions=[]}={}){
  const rs=records();
  const registry=registryText(root,rs),map=repoMapText(root,rs);
  atomicWriteFile(path.join(root,'registry','skills.yaml'),registry);
  actions.push({type:'projection',target:'registry/skills.yaml',result:'written'});
  atomicWriteFile(path.join(root,'REPO_MAP.md'),map);
  actions.push({type:'projection',target:'REPO_MAP.md',result:'written'});
  if(withLibraries){atomicWriteFile(path.join(root,'LIBRARIES.md'),librariesMdText(rs));actions.push({type:'projection',target:'LIBRARIES.md',result:'written'});}
  return actions;
}

// Follow-on refresh after a successful write: a projection failure (for example an unrelated invalid Skill) must not undo or block that write.
export function refreshProjections(warnings=[],{quiet=false}={}){
  const actions=[];
  try{writeProjections({actions});}
  catch(error){
    const warning={type:'projection-refresh',message:`Registry not refreshed: ${String(error.message).split('\n')[0].slice(0,400)}. The write succeeded; fix it (pitbox validate), then run pitbox registry build --yes.`};
    warnings.push(warning);if(!quiet)console.error('WARN '+warning.message);
  }
  return {actions,warnings};
}

export function librariesMdText(rs){
  const lines=['# Pitbox Libraries (auto-generated)','',
    '> Generiert von `pitbox registry build --with-libraries`. NICHT handeditieren.',
    '> Jede Library ist ein Bundle mit Router-SKILL.md; installierbar via `pitbox library install <name>`.','',
    '| Library | Kategorie | Members | Version | Beschreibung (Router) |',
    '|---|---|---|---|---|'];
  const bundles=rs
    .filter(r=>r.manifest?.name&&String(r.manifest.name).endsWith('-library'))
    .sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name));
  const skillChildren=dir=>{
    if(!fs.existsSync(dir))return 0;
    return fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()&&fs.existsSync(path.join(dir,e.name,'SKILL.md'))).length;
  };
  for(const b of bundles){
    const members=skillChildren(b.dir)+skillChildren(path.join(b.dir,'skills'));
    const fm=parseSkillLoose(b.skillText)?.frontmatter||{};
    const desc=String(fm.description||'').replace(/\|/g,'\\|').slice(0,220);
    lines.push('| '+b.manifest.name+' | '+(b.manifest.category||'-')+' | '+members+' | '+String(b.manifest.version)+' | '+desc+' |');
  }
  lines.push('');
  lines.push('_Total: '+bundles.length+' Libraries. Generiert: '+nowIso()+'_');
  return lines.join('\n')+'\n';
}

export function registryReport(opts){
  if(opts.json){
    const before=readOperationState(root);
    const snapshot=buildInstallStatus(root);
    const operation=readOperationState(root);
    const output=path.join(root,'registry','install-status.json');
    const write=!before.operation_running&&!operation.operation_running;
    if(write)atomicWriteFile(output,JSON.stringify(snapshot,null,2));
    const previous=fs.statSync(output,{throwIfNoEntry:false});
    const freshness=operation.operation_running?{stale:true,snapshot_age:previous?Math.max(0,Date.now()-previous.mtimeMs):null}:{};
    const load_failures=snapshot.load_failures;
    const warnings=load_failures.total?[{type:'skill-load-failures',message:`${load_failures.total} Skill(s) could not be loaded. Run pitbox validate for details.`}]:[];
    const tag_vocabulary=readPreview(snapshot.tag_vocabulary,opts.all);
    const remaining=snapshot.tag_vocabulary.length-tag_vocabulary.length;
    emit(envelope({command:'registry report',warnings,data:{...(write?{wrote:'registry/install-status.json'}:{}),skills:snapshot.skills.length,...operation,...freshness,tag_vocabulary,load_failures,...(remaining?{omitted:{tag_vocabulary:remaining}}:{})}}));
    return;
  }
  const rs=loadWorkspace(root,{withBundleHashes:false});
  validateWorkspace(root,rs,{enforceBaseline:false});
  const installed=scanHarnessInstallations();
  const skills=rs.filter(r=>r.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name));
  const eligible=opts.all?skills:skills.filter(r=>r.manifest.lifecycle!=='deprecated');
  const visible=new Set(readPreview(eligible,opts.all));
  const summary={active:0,'inbox':0,deprecated:0,installed:0,bundles:[]};
  for(const r of skills){
    const m=r.manifest;
    summary[m.lifecycle]=(summary[m.lifecycle]||0)+1;
    const installation=installed.get(m.name);
    const targets=Object.keys(installation?.perHarness||{});
    const installedIn=targets.filter(id=>!isLegacyInstallId(id)&&!isUnusableInstall(installation.perHarness[id].kind));
    const legacyIn=targets.filter(id=>isLegacyInstallId(id)&&!isUnusableInstall(installation.perHarness[id].kind));
    const invalidIn=targets.filter(id=>isUnusableInstall(installation.perHarness[id].kind));
    const instStr=installedIn.join(',');
    if(installedIn.length||legacyIn.length)summary.installed++;
    const isBundle=r.relDir.split('/').length<=5&&fs.existsSync(path.join(r.dir,'skills'));
    if(isBundle)summary.bundles.push(m.name);
    if(!visible.has(r))continue;
    const layerTag=m.provenance_meta?.layer?`[${m.provenance_meta.layer}]`:'[?]';
    let syncState='not-synced';
    if(instStr)syncState=`SYNCED(${instStr})`;
    else if(invalidIn.length)syncState=`INVALID(${invalidIn.join(',')})`;
    else if(legacyIn.length)syncState=`LEGACY(${legacyIn.join(',')})`;
    const columns=`${m.name.padEnd(46)} ${String(m.version).padEnd(8)} ${m.lifecycle.padEnd(12)} ${(m.library??'-').padEnd(13)}`;
    console.log(`${columns} ${layerTag.padEnd(11)} ${syncState}`);
  }
  if(eligible.length>visible.size)console.log(`${eligible.length-visible.size} more Skills. Run pitbox registry report --all.`);
  const counts=`${summary.active||0} active, ${summary['inbox']||0} inbox, ${summary.deprecated||0} deprecated`;
  console.log(`\nSUMMARY: ${counts}, ${summary.installed} synced to >=1 harness`);
  const bundles=readPreview(summary.bundles,opts.all);
  if(bundles.length)console.log(`BUNDLES: ${bundles.join(', ')}${bundles.length<summary.bundles.length?` (+${summary.bundles.length-bundles.length} more with --all)`:''}`);
}

export async function registryCommand(sub,argsRest,opts){
  if(sub==='report'){
    registryReport(opts);
    return;
  }
  if(sub==='build'){
    const rs=records(),warnings=rs.filter(record=>record.loadError).map(record=>({type:'scan-limit',message:record.loadError.message}));
    const validation=validateWorkspace(root,rs.filter(record=>!record.invalid));
    requireValidWorkspace(validation,opts.json);
    const files=['registry/skills.yaml','REPO_MAP.md',...(opts['with-libraries']?['LIBRARIES.md']:[])];
    const planRef=planReference('registry build',{files,records:rs.map(record=>[record.relDir,record.manifestSha256,record.contentSha256])});
    checkPlanReference(opts,planRef);
    const preview={command:'registry build',warnings,plan:files.map(file=>({type:'projection',target:file})),data:{plan_ref:planRef}};
    if(await previewOrConfirm(opts,preview,`Regenerate ${files.join(', ')}?`,preview.plan.map(action=>`PLAN ${action.type}: ${action.target}`))!=='apply')return;
    const lock=actionLock();
    try{writeProjections({withLibraries:opts['with-libraries']});}finally{lock.release();}
    opsAppend({command:'registry build',skill:'--projections',harnesses:[],result:0});
    report(opts,
      {command:'registry build',warnings,actions:files.map(file=>({type:'projection',target:file,result:'written'}))},
      [...warnings.map(w=>`ERROR ${w.message}`),'PASS registry built']
    );
    return;
  }
  if(sub==='check'){
    const expectedRegistry=registryText(root,records()),expectedMap=repoMapText(root,records());
    const registryFile=path.join(root,'registry','skills.yaml'),mapFile=path.join(root,'REPO_MAP.md');
    // Line-ending neutral: a core.autocrlf checkout stores the projections with CRLF.
    const current=(file,expected)=>fs.existsSync(file)&&fs.readFileSync(file,'utf8').replaceAll('\r\n','\n')===expected;
    const registryCurrent=current(registryFile,expectedRegistry);
    const mapCurrent=current(mapFile,expectedMap);
    const errors=[];
    if(!registryCurrent)errors.push({code:'registry-out-of-date',message:'registry/skills.yaml missing or stale'});
    if(!mapCurrent)errors.push({code:'repo-map-out-of-date',message:'REPO_MAP.md missing or stale'});
    const lines=[`${registryCurrent?'PASS':'FAIL'} registry`,`${mapCurrent?'PASS':'FAIL'} repo map`];
    report(opts,{command:'registry check',errors,data:{registry_current:registryCurrent,repo_map_current:mapCurrent}},lines);
    if(!registryCurrent||!mapCurrent)process.exitCode=1;
    return;
  }
  fail('Unknown command. Run pitbox help.');
}
