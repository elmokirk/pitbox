import {readOperationState} from '../lib/operations.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {buildAuditReport,renderAuditHtml} from '../lib/audit-report.mjs';
import {rankBM25} from '../lib/bm25.mjs';
import {root,fail,records,opsAppend,report,parseSkillLoose,readPreview} from '../lib/cli/core.mjs';
import {atomicWriteFile} from '../lib/concurrency.mjs';
import {scanHarnessSkills} from '../lib/harness-paths.mjs';
import {envelope,emit} from '../lib/json-envelope.mjs';
import {searchMatch} from '../lib/search-rank.mjs';
import {auditTriggers,recordsToAuditInput} from '../lib/trigger-audit.mjs';
import {loadWorkspace} from '../lib/workspace.mjs';
import {auditDuplicates} from '../lib/duplicate-audit.mjs';
import {servingDecisions} from '../lib/review-gate.mjs';

export function triggerAuditCommand(sub,opts){
  const scope=String(sub||'');
  if(scope&&!['active','all'].includes(scope))fail('Usage: pitbox trigger-audit [active|all] [--top N] [--min-score X] [--json] [--fail-on-conflicts]');
  // honor explicit 0 as "no cap" (all pairs), reject non-numeric cleanly
  const topRaw=opts.top===undefined?'50':String(opts.top);
  const topParsed=parseInt(topRaw,10);
  const top=topRaw==='0'?Infinity:(Number.isFinite(topParsed)&&topParsed>0?topParsed:50);
  const minScore=Number.isFinite(parseFloat(String(opts['min-score'])))?parseFloat(String(opts['min-score'])):0.1;
  const includeAll=scope==='all'||opts.all;
  let rs=records().filter(r=>r.manifest?.name);
  if(!includeAll)rs=rs.filter(r=>r.manifest.lifecycle==='active');
  if(opts.category)rs=rs.filter(r=>r.manifest.category===opts.category);
  if(!rs.length)fail('No skills in scope.');
  const input=recordsToAuditInput(rs);
  const t0=Date.now();
  const report=auditTriggers(input,{top,minScore});
  const durationMs=Date.now()-t0;
  const summary={
    scanned:input.length,
    conflicts:report.conflicts.length,
    polluted:report.polluted.filter(p=>p.bloatScore>=1.5).length,
    lowFindability:report.findability.filter(f=>f.score<40).length,
    suggestions:report.suggestions.length,
    duration_ms:durationMs
  };
  if(opts.json){
    const {conflicts,polluted,findability,suggestions}=report;
    emit(envelope({command:'trigger-audit',data:{summary,conflicts,polluted,findability,suggestions}}));
    if(opts['fail-on-conflicts']&&report.conflicts.length)process.exitCode=1;
    return;
  }
  console.log(`Trigger audit over ${input.length} skill(s) (${durationMs}ms)`);
  console.log(`\nTop conflicts (BM25 overlap >= ${minScore}):`);
  for(const c of report.conflicts.slice(0,15)){
    console.log(`  ${c.a} <-> ${c.b}  score=${c.score.toFixed(3)}  shared: ${c.sharedTokens.join(', ')}`);
  }
  console.log(`\nPollution (top ${Math.min(10,report.polluted.length)} by bloat):`);
  for(const p of report.polluted.slice(0,10)){
    const size=`len=${String(p.descriptionLength).padEnd(5)} tokens=${String(p.tokenCount).padEnd(4)}`;
    console.log(`  ${p.skill.padEnd(34)} ${size} bloat=${p.bloatScore.toFixed(2)}`);
  }
  console.log(`\nFindability (worst ${Math.min(10,report.findability.length)}):`);
  for(const f of report.findability.slice(0,10)){
    console.log(`  ${f.skill.padEnd(34)} score=${f.score}/100`);
  }
  console.log(`\n${report.suggestions.length} rewrite suggestion(s).`);
  console.log('TIP: Run with --json for structured suggestions[] / --fail-on-conflicts for CI mode.');
  if(opts['fail-on-conflicts']&&report.conflicts.length)process.exitCode=1;
}

export function auditReportCommand(opts){
  if(!opts.out)fail('Usage: pitbox audit report --out <file> [--json] [--yes]. --out is required.');
  const outResolved=path.resolve(root,String(opts.out));
  const rootResolved=path.resolve(root);
  const relative=path.relative(rootResolved,outResolved);
  if(path.isAbsolute(relative)||relative.startsWith('..'+path.sep)||relative==='..'){
    fail(`--out must stay inside the workspace root (refused: ${String(opts.out)})`);
  }
  const outRel=relative.replaceAll(path.sep,'/');
  const target=path.join(root,relative);
  if(fs.existsSync(target)){
    const stat=fs.lstatSync(target);
    if(!stat.isFile())fail(`--out exists and is not a regular file: ${outRel}`);
    if(stat.isSymbolicLink())fail(`--out must not overwrite a link: ${outRel}`);
  }
  const audit=buildAuditReport({root});
  const html=renderAuditHtml(audit);
  const planActions=[{type:'write',target:outRel,bytes:Buffer.byteLength(html,'utf8')}];
  const data={counts:audit.counts,sections:audit.sections.map(s=>({id:s.id,title:s.title,status:s.status})),out:outRel};
  if(!opts.yes){
    const lines=[`PLAN write ${outRel} (${planActions[0].bytes} bytes)`,'TIP: Preview only; rerun with --yes after review.'];
    report(opts,{command:'audit report',plan:planActions,data},lines);
    return;
  }
  atomicWriteFile(target,html);
  opsAppend({command:'audit report',skill:'--report',harnesses:[],result:0});
  report(opts,
    {command:'audit report',actions:[{type:'write',target:outRel,result:'written'}],data},
    `PASS wrote ${outRel} (${planActions[0].bytes} bytes)`
  );
}

export function searchCommand(queryTokens,opts){
  const tokens=Array.isArray(queryTokens)?queryTokens:[queryTokens];
  const query=tokens.filter(Boolean).join(' ').trim();
  if(!query)fail('Search query required. Usage: pitbox search <query> [--k 5] [--all] [--layer X]');
  const k=Math.max(1,parseInt(String(opts.k||'5'),10)||5);
  // Ranking uses manifests and descriptions, never bundle content fingerprints.
  const rs=loadWorkspace(root,{withBundleHashes:false}).filter(r=>r.manifest?.name);
  let corpus=rs.filter(r=>r.manifest.lifecycle==='active'||opts.all&&['inbox','deprecated'].includes(r.manifest.lifecycle));
  if(opts.layer)corpus=corpus.filter(r=>(r.manifest.provenance_meta?.layer||'internal')===opts.layer);
  const decisions=opts.all?[]:servingDecisions(root,corpus);
  const docs=corpus.map((r,index)=>{
    const m=r.manifest;
    const decision=decisions[index];
    if(decision&&!decision.servable)return {name:m.name,state:decision.state,desc:'',labels:[]};
    const desc=parseSkillLoose(r.skillText)?.frontmatter?.description;
    const d=typeof desc==='string'?desc:(m.description||'');
    const labels=Array.isArray(m.provenance_meta?.labels)?m.provenance_meta.labels:Array.isArray(m.labels)?m.labels:[];
    return {name:m.name,version:m.version,lifecycle:m.lifecycle,enabled:m.enabled,bundle:m.bundle,desc:d,labels};
  });
  const scored=rankBM25(docs,query,k);
  if(!/[\p{L}\p{N}]/u.test(query))fail('Empty query.');
  const governedNames=new Set(rs.map(r=>r.manifest?.name).filter(Boolean));
  const installedMatches=scanHarnessSkills()
    .filter(s=>searchMatch(query,s.name,'')>0&&!governedNames.has(s.name))
    .map(s=>({name:s.name,lifecycle:'ungoverned',installed_in:s.harnesses}));
  const installed=readPreview(installedMatches,opts.all);
  const omitted=installedMatches.length-installed.length;
  if(opts.json){
    const results=scored.map(d=>d.state?{name:d.name,state:d.state}:{
      name:d.name,version:String(d.version),lifecycle:d.lifecycle,...(d.enabled!==undefined?{enabled:d.enabled}:{}),
      bundle:d.bundle,description:d.desc,score:Number(d.score.toFixed(4))
    });
    const message='Installed skills are not searchable as governed skills. Use adopt to bring them into the registry.';
    const warnings=installed.length?[{type:'installed-ungoverned',message}]:[];
    emit(envelope({command:'search',data:{query,k,results,installed_ungoverned:installed,...(omitted?{omitted:{installed_ungoverned:omitted}}:{}),...readOperationState(root)},warnings}));
    return;
  }
  const {current_operation}=readOperationState(root);
  if(current_operation)console.log(`${current_operation.label} running (${current_operation.done}/${current_operation.total}); results may change.`);
  const installedNames=[...new Set(installed.map(s=>s.name))].join(', ')+(omitted?` (+${omitted} more with --all)`:'');
  if(!scored.length){
    if(installed.length){
      console.log(`Installed but not governed: ${installedNames}.`);
      console.log('TIP: Run pitbox adopt to list adoption options.');
    }else{
      console.log('No matches.');
      const waiting=rs.find(r=>r.manifest.lifecycle==='inbox'&&r.manifest.name===query);
      console.log(waiting?`TIP: ${query} is in the Inbox: pitbox inbox`
        :'TIP: Search by Skill name, or run pitbox harness audit for installed Skills.');
    }
    return;
  }
  console.log(`${'NAME'.padEnd(34)} ${'VERSION'.padEnd(8)} ${'LIFECYCLE'.padEnd(11)} ${'BUNDLE'.padEnd(13)} ${'SCORE'.padEnd(7)} DESCRIPTION`);
  for(const d of scored){
    if(d.state){
      console.log(`${d.name.padEnd(34)} ${'-'.padEnd(8)} ${d.state}`);
      continue;
    }
    const columns=`${d.name.padEnd(34)} ${String(d.version).padEnd(8)} ${(d.lifecycle==='active'&&d.enabled===false?'Off':d.lifecycle).padEnd(11)} ${String(d.bundle||'-').padEnd(13)}`;
    console.log(`${columns} ${d.score.toFixed(2).padEnd(7)} ${d.desc.slice(0,80)}`);
  }
  if(installed.length){
    console.log(`\nInstalled but not governed: ${installedNames}.`);
    console.log('TIP: Run pitbox adopt to list adoption options.');
  }
}

export function duplicateAuditCommand(sub,argsRest,opts){
  if(sub||argsRest.length)fail('Usage: pitbox duplicate-audit [--json]');
  const audit=auditDuplicates(loadWorkspace(root,{withBundleHashes:false}));
  const lines=[
    `Scanned ${audit.scanned} Skill(s); ${audit.exact.length} exact normalized-content group(s), ${audit.shared_sources.length} shared-source group(s).`,
    ...audit.exact.map(group=>`EXACT ${group.skills.map(s=>s.name).join(', ')} sha256:${group.digest}`),
    ...audit.shared_sources.map(group=>`SOURCE ${group.origin_url}: ${group.skills.join(', ')} (review only)`),
    ...audit.warnings.map(warning=>`WARN ${warning.message}`)
  ];
  report(opts,{command:'duplicate-audit',data:audit,warnings:audit.warnings},lines);
}
