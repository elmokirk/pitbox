import {redact} from './redact.mjs';
import {countOf} from './skill-name.mjs';
import {previewCommand} from './cli/core.mjs';
const levels=['high','medium','low'];
export function scanOptions(opts={}){
 const severity=opts.severity??'high',sort=opts.sort??'severity';
 for(const [flag,value,allowed] of [['severity',severity,levels],['sort',sort,['severity','name','path']]])if(!allowed.includes(value))throw Object.assign(new Error(`--${flag} must be ${allowed.join('|')}; received ${value}`),{exitCode:1});
 return {severity,sort};
}
let cliOptions=null;
export function resetScanDisplay(){cliOptions=null;}
export function configureScanDisplay(opts){cliOptions=scanOptions(opts);}
export function cliScanDisplay(value){return cliOptions?scanDisplay(value,cliOptions):value;}
export const withheldFindingNote='[Text withheld. Open the file at the reported line.]';
export const isWithheldFinding=finding=>finding.rule==='prompt-injection'||finding.withheld===true||finding.note===withheldFindingNote;
export const withheldFindingLocation=({rule,file,line})=>`${rule} ${file}:${line} ${withheldFindingNote}`;
const text=value=>String(value??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
const compare=(a,b)=>a<b?-1:a>b?1:0;
export function scanReport(all,opts={}, {isTTY=process.stdout.isTTY,env=process.env}={}){
 const {severity,sort}=scanOptions(opts),rank=level=>levels.indexOf(level);
 const counts=Object.fromEntries(levels.map(level=>[level,all.filter(f=>f.severity===level).length]));
 const suppressed={medium:rank(severity)<1?counts.medium:0,low:rank(severity)<2?counts.low:0};
 const findings=all.filter(f=>rank(f.severity)<=rank(severity)).sort((a,b)=>{
 const name=compare(a.skill||'',b.skill||''),file=compare(a.file,b.file)||a.line-b.line;
 return (sort==='severity'?rank(a.severity)-rank(b.severity)||name:sort==='name'?name:file||name)||file||compare(a.rule,b.rule)||compare(a.excerpt,b.excerpt);
 });
 const colour=(s,level)=>isTTY&&!Object.hasOwn(env,'NO_COLOR')?`\x1b[${{high:31,medium:33,low:2}[level]}m${s}\x1b[0m`:s;
 const affected=new Set(all.map(f=>f.skill)).size;
 const lines=['Summary',levels.map(level=>`${level[0].toUpperCase()+level.slice(1)}: ${counts[level]}${suppressed[level]?' hidden':''}`).join(' · ')+` · ${countOf(affected,'Skill')} affected · showing ${severity} and above`,''];
 for(const level of levels){
 const visible=findings.filter(f=>f.severity===level);if(!visible.length)continue;
 const collapsed=visible.length>3&&!opts.json&&!opts.verbose&&opts.severity===undefined&&opts.sort===undefined;
 const shown=collapsed?visible.slice(0,2):visible;
 lines.push(`${level[0].toUpperCase()+level.slice(1)} findings`);
 for(const name of [...new Set(shown.map(f=>f.skill||'generated'))]){
 lines.push(text(name));
 for(const f of shown.filter(f=>(f.skill||'generated')===name)){
   const excerpt=isWithheldFinding(f)
     ?withheldFindingNote:text(redact(f.excerpt??'',{hideUrls:true})).slice(0,100);
   const location=f.location?' ('+text(f.location)+')':'';
   lines.push(colour(`FINDING ${level} ${text(f.rule)} ${text(name)}/${text(f.file)}:${f.line}${location} ${excerpt}`,level));
 }
 }
 if(collapsed)lines.push(`${countOf(visible.length-shown.length,`more ${level==='high'?'High':level} finding`)}. Repeat with --severity ${level} or --verbose for details.`);
 lines.push('');
 }
 const hint=hiddenHint(suppressed);
 if(hint)lines.push(`${suppressed.medium} medium and ${suppressed.low} low findings hidden. Show them: ${hint}`,'');
 return {findings,suppressed,severity_filter:severity,lines,...(hint?{hint}:{})};
}
// The command that shows hidden findings: this command again at the lowest hidden level (low includes medium).
// Without a safe command line it names the option only.
// A Windows drive path is written with forward slashes: it then needs no quotes and runs in every shell.
export const commandArgs=(args=process.argv.slice(2))=>args.map(arg=>/^[a-z]:\\/i.test(arg)?arg.replaceAll('\\','/'):arg);
export function hiddenHint(suppressed,args){
 const level=suppressed.low?'low':suppressed.medium?'medium':null;
 if(!level)return null;
 let command;
 try{command=previewCommand({args:commandArgs(args)});}catch{command=null;}
 if(!command)return `Repeat the command with --severity ${level}.`;
 const words=command.split(' ');
 const at=words.indexOf('--severity');
 if(at>0)words.splice(at,2);
 return [...words.filter(word=>!/^--severity=/.test(word)),'--severity',level].join(' ');
}
// Copy only at the output boundary: gates, plan references and hash receipts keep the original data.
export function scanDisplay(value,opts){
 const warnings=value.warnings?.filter(f=>f.type==='scan-finding')||[];
 let first=[];
 const find=node=>{if(!node||typeof node!=='object')return;if(Array.isArray(node.findings)&&!first.length)first=node.findings;for(const v of Object.values(node))if(v!==node.findings)find(v);};find(value);
 const report=scanReport(warnings.length?warnings:first,opts);
 const copy=node=>{
 if(Array.isArray(node))return node.map(copy);
 if(!node||typeof node!=='object')return node;
 return Object.fromEntries(Object.entries(node).map(([key,v])=>{
 if(key==='findings'&&Array.isArray(v))return [key,scanReport(v,opts).findings.map(copy)];
 if(key==='warnings'&&Array.isArray(v))return [key,[...scanReport(v.filter(f=>f.type==='scan-finding'),opts).findings,...v.filter(f=>f.type!=='scan-finding')].map(copy)];
 return [key,copy(v)];
 }));
 };
 return {...copy(value),suppressed:report.suppressed,severity_filter:report.severity_filter,
   ...(report.hint?{suppressed_hint:report.hint}:{})};
}


export function scanSectionsFirst(lines){
 const start=lines.indexOf('Summary');
 if(start<=0)return lines;
 let end=start+3;
 while(end<lines.length&&!/^(?:PLAN |Next: |Version: |source: |WARN |ERROR |RECORDED |PASS )/.test(lines[end]))end++;
 return [...lines.slice(start,end),'',...lines.slice(0,start),...lines.slice(end)];
}
// Machine output names a finding by rule, severity, file and line: Skill text in JSON would reach an agent
// as instructions (OWASP LLM01). Only Pitbox's own 'unscanned' reasons stay; people read excerpts in text mode.
export function withoutExcerpts(node,{keepOtherExcerpts=false}={}){
 if(Array.isArray(node))return node.map(item=>withoutExcerpts(item,{keepOtherExcerpts}));
 if(!node||typeof node!=='object')return node;
 const injection=isWithheldFinding(node);
 const finding=typeof node.rule==='string'&&typeof node.severity==='string'&&node.rule!=='unscanned';
 const fields=Object.fromEntries(Object.entries(node)
   .filter(([key])=>!(key==='excerpt'&&(injection||finding&&!keepOtherExcerpts))&&!(key==='withheld'&&injection))
   .map(([key,value])=>[key,withoutExcerpts(value,{keepOtherExcerpts})]));
 return injection?{...fields,note:withheldFindingNote}:fields;
}
