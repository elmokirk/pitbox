import fs from 'node:fs';
import path from 'node:path';
import {loadWorkspace} from './workspace.mjs';
import {auditDuplicates} from './duplicate-audit.mjs';

const esc=(value)=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const byFirstCell=(a,b)=>String(a[0]).localeCompare(String(b[0]));

const WITHHELD='(withheld)';

function readHarnessAuditProjection(root){
  const file=path.join(root,'registry','harness-audit.json');
  let raw=null;
  try{raw=fs.readFileSync(file,'utf8');}catch{return {status:'missing',projection:null};}
  try{
    const data=JSON.parse(raw);
    if(!data||data.schema_version!==2||!Array.isArray(data.skills))return {status:'stale-schema',projection:null};
    const generated=Date.parse(data.generated);
    if(!Number.isFinite(generated)||Date.now()-generated>25*60*60*1000)return {status:'stale-age',projection:null};
    return {status:'fresh',projection:data};
  }catch{return {status:'stale-schema',projection:null};}
}

function projectedGroups(projection){
  const skills=Array.isArray(projection.skills)?projection.skills:[];
  // Old snapshots used 'behind' for content drift. The recorded kind supplies its direction.
  const driftRows=skills.filter(s=>s?.drift)
    .map(({drift})=>[WITHHELD,drift.kind==='content'?'diverged':drift.direction,drift.kind])
    .sort(byFirstCell);
  const ungovernedRows=skills.filter(s=>s&&s.status==='ungoverned').map(()=>[WITHHELD]).sort(byFirstCell);
  const staleRows=skills.filter(s=>s?.registry?.lifecycle==='inbox'&&Object.values(s.targets||{}).some(target=>
    !target?.reason&&['copy','junction'].includes(target?.kind)
  )).map(()=>[WITHHELD]).sort(byFirstCell);
  const driftCounts={behind:0,ahead:0,content:0};
  for(const [,direction,kind] of driftRows){
    if(kind==='content')driftCounts.content++;
    else if(kind==='version'&&(direction==='behind'||direction==='ahead'))driftCounts[direction]++;
  }
  return {driftRows,ungovernedRows,staleRows,driftCounts};
}

function privacyGroups(records){
  const rows=[];
  const counts={skills_redacted:0,personal_context:0,personal_workflow:0,personal_dependencies:0,publication_restricted:0};
  for(const record of records.filter(r=>r.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name))){
    const manifest=record.manifest,privacy=manifest.privacy||{};
    const flagged=['personal_context','personal_workflow','personal_dependencies'].filter(key=>privacy[key]===true);
    const restricted=manifest.publication!=='published';
    if(!flagged.length&&!restricted)continue;
    if(restricted)counts.publication_restricted++;
    for(const key of flagged)counts[key]++;
    counts.skills_redacted++;
    rows.push([`<redacted-${counts.skills_redacted}>`,[...(restricted?['publication']:[]),...flagged].sort((a,b)=>a.localeCompare(b)).join(', ')]);
  }
  return {rows,counts};
}

function gapDetail(status){
  return status==='missing'
    ?'Coverage gap: registry/harness-audit.json is missing. Run pitbox harness audit --json to build it; no counts are invented here.'
    :`Coverage gap: registry/harness-audit.json is unreadable, incompatible, undated or older than 25h. `+
      'Run pitbox harness audit --json to refresh it; no counts are invented here.';
}

export function buildAuditReport({root}){
  const records=loadWorkspace(root,{withBundleHashes:false});
  const governed=records.filter(r=>r.manifest?.name);
  const duplicates=auditDuplicates(records);
  const projectionRead=readHarnessAuditProjection(root);
  const projected=projectionRead.status==='fresh'?projectedGroups(projectionRead.projection):null;
  const privacy=privacyGroups(records);
  const counts={
    skills:governed.length,
    scanned:duplicates.scanned,
    drift:projected?projected.driftCounts:null,
    ungoverned:projected?projected.ungovernedRows.length:null,
    stale:projected?projected.staleRows.length:null,
    duplicates:{exact_groups:duplicates.exact.length,shared_source_groups:duplicates.shared_sources.length,unscanned:duplicates.warnings.length},
    privacy:privacy.counts,
    coverage_gaps:projected?0:1
  };
  const findings={
    drift:{status:projected?'ok':'gap',rows:projected?projected.driftRows:[]},
    ungoverned:{status:projected?'ok':'gap',rows:projected?projected.ungovernedRows:[]},
    stale:{status:projected?'ok':'gap',rows:projected?projected.staleRows:[]},
    duplicates:{exact:duplicates.exact,shared_sources:duplicates.shared_sources,unscanned:duplicates.warnings.length},
    privacy:{status:'ok',rows:privacy.rows}
  };
  const sections=[
    {id:'summary',title:'Summary',status:'ok',summary:'Read-only deterministic audit. Values marked as coverage gaps have no current source; counts are never invented.',head:['Count','Value'],rows:[
      ['governed skills',counts.skills],
      ['duplicate-audit scanned skills',counts.scanned],
      ['install drift findings',counts.drift?counts.drift.behind+counts.drift.ahead+counts.drift.content:null],
      ['ungoverned skills',counts.ungoverned],
      ['Inbox Skills installed',counts.stale],
      ['exact duplicate groups',counts.duplicates.exact_groups],
      ['shared-source groups',counts.duplicates.shared_source_groups],
      ['unscanned during duplicate audit',counts.duplicates.unscanned],
      ['privacy redactions',counts.privacy.skills_redacted],
      ['coverage gaps',counts.coverage_gaps]
    ]},
    {id:'drift',title:'Install drift',status:projected?'ok':'gap',summary:projected?'Copy-kind installs diverging from the registry (version or bundle content).':gapDetail(projectionRead.status),head:['Skill','Direction','Kind'],rows:projected?projected.driftRows:[]},
    {id:'ungoverned',title:'Ungoverned installs',status:projected?'ok':'gap',summary:projected?'Installed harness skills with no governed registry entry.':gapDetail(projectionRead.status),head:['Skill'],rows:projected?projected.ungovernedRows:[]},
    {id:'stale',title:'Installed Inbox Skills',status:projected?'ok':'gap',head:['Skill'],rows:projected?projected.staleRows:[],
      summary:projected?'Governed Skills with a readable installed copy and Inbox lifecycle.':gapDetail(projectionRead.status)},
    {id:'duplicates',title:'Exact duplicate candidates',status:'ok',summary:'Normalized SKILL.md content plus relative references hash alike. Evidence for manual review only; nothing is deleted.',head:['Digest','Skills'],rows:duplicates.exact.map(group=>[`<redacted-digest>`,`<redacted> x${group.skills.length}`])},
    {id:'shared-sources',title:'Shared upstream sources',status:'ok',summary:'Skills recorded with the same origin URL/ref. Source grouping, not a duplicate finding.',head:['Origin','Skills'],rows:duplicates.shared_sources.map(group=>[WITHHELD,`<redacted> x${group.skills.length}`])},
    {id:'privacy',title:'Privacy redactions',status:'ok',summary:'Skill names are placeholders (L2 redaction); only which flags apply. Flag names are metadata, never skill bodies.',head:['Skill','Flags'],rows:privacy.rows},
    {id:'coverage',title:'Coverage gaps',status:projected?'ok':'gap',head:[],rows:[],summary:projected
      ?'Drift, ungoverned and stale groups use the saved harness audit snapshot.'
      :gapDetail(projectionRead.status)}
  ];
  return {generated:new Date().toISOString(),counts,findings,sections};
}

export function renderAuditHtml(report){
  const out=[];
  out.push('<!doctype html>');
  out.push('<html lang="en">');
  out.push('<head>');
  out.push('<meta charset="utf-8">');
  out.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  out.push('<title>Pitbox audit report</title>');
  out.push('<style>');
  out.push('body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;margin:2rem;color:#1a1a1a;background:#ffffff}');
  out.push('h1{font-size:1.4rem;margin-bottom:0.5rem}h2{font-size:1.1rem;margin-top:1.6rem}');
  out.push('table{border-collapse:collapse;width:100%;max-width:60rem;margin-top:0.5rem}');
  out.push('th,td{border:1px solid #cccccc;padding:0.35rem 0.6rem;text-align:left;font-size:0.9rem;vertical-align:top}');
  out.push('th{background:#f2f2f2}');
  out.push('p{max-width:60rem}');
  out.push('.note{color:#555555;font-size:0.85rem}.gap{color:#8a6d00;font-size:0.9rem}');
  out.push('footer{margin-top:2rem;color:#555555;font-size:0.8rem;border-top:1px solid #dddddd;padding-top:0.8rem}');
  out.push('</style>');
  out.push('</head>');
  out.push('<body>');
  out.push('<h1>Pitbox audit report</h1>');
  out.push('<p class="note">Local deterministic HTML export from read-only Pitbox sources: the registry harness-audit projection, the duplicate audit and governed skill manifests. No timestamp, no skill names, no origins, no private paths and no skill bodies are included by design.</p>');
  for(const section of report.sections){
    out.push(`<section id="${esc(section.id)}">`);
    out.push(`<h2>${esc(section.title)}</h2>`);
    if(section.summary)out.push(`<p class="${section.status==='gap'?'gap':'note'}">${esc(section.summary)}</p>`);
    if(section.head.length&&section.rows.length){
      out.push('<table>');
      out.push('<tr>'+section.head.map(h=>`<th>${esc(h)}</th>`).join('')+'</tr>');
      for(const row of section.rows)out.push('<tr>'+row.map(cell=>`<td>${cell===null?'coverage gap':esc(cell)}</td>`).join('')+'</tr>');
      out.push('</table>');
    }
    out.push('</section>');
  }
  out.push('<footer>Limits: static evidence only; it does not prove behavioral quality. Drift, ungoverned, stale, duplicate and shared-source groups redact skill names and origins; projections older than 25h are coverage gaps. Missing/older-schema projections are coverage gaps otherwise. All skill identity is redacted; counts only. Related commands: pitbox harness audit, duplicate-audit, registry check.</footer>');
  out.push('</body>');
  out.push('</html>');
  return out.join('\n')+'\n';
}