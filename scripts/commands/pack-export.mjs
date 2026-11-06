import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {root,report,fail,planReference,textPlanLines} from '../lib/cli/core.mjs';
import {buildPackExport,writePackExport,checkPackExport,packExportTarget} from '../lib/pack-export.mjs';
import {readDenyTerms} from './export.mjs';

export async function promptPackExport(name,opts,{tty=!!(process.stdin.isTTY&&process.stdout.isTTY),prompt}={}){
  if(!tty||opts.json||opts.yes||opts.check||(opts.repo&&opts.out))return opts;
  prompt??=await import('@clack/prompts');
  const ask=async options=>{const value=await prompt.text(options);if(prompt.isCancel(value))throw new Error('Pack export cancelled; nothing was written.');return value;};
  const repo=opts.repo||await ask({message:'Repository (owner/name)',validate:value=>/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(value||'')?undefined:'Enter owner/name'});
  const defaultValue=`./${name}-pack`;
  const out=opts.out||await ask({message:'Output folder',defaultValue,placeholder:defaultValue});
  return {...opts,repo,out,confirmPreview:async()=>{const answer=await prompt.confirm({message:'Apply this Pack export?',initialValue:false});return !prompt.isCancel(answer)&&answer===true;}};
}

export async function packExportCommand(name,args,opts){
  if(!name||args.length)fail('Usage: pitbox pack export <name> --repo <owner>/<name> --out <dir> [--owner <name>] [--license <file>] [--copy-external] [--check]');
  opts=await promptPackExport(name,opts);
  if(opts.check&&(opts.yes||opts.expect))fail('--check is read-only; omit --yes and --expect');
  if(opts.yes&&!opts.repo)fail('--repo <owner>/<name> is required with --yes');
  const out=packExportTarget(root,opts.out,{check:!!opts.check});
  if(/["`$%\r\n]/.test(out))fail('Output path contains shell expansion characters; choose a simple output path');
  if(opts.denyTerms&&!fs.existsSync(opts.denyTerms))fail('--deny-terms file not found');
  const owner=opts.owner??opts.repo?.split('/')[0]??spawnSync('git',['-C',root,'config','user.name'],{encoding:'utf8',shell:false,timeout:5000}).stdout?.trim();
  const options={owner,repo:opts.repo,license:opts.license,copyExternal:!!opts.copyExternal,allowFindings:opts.allowFindings,denyTerms:opts.denyTerms?readDenyTerms(opts.denyTerms):undefined};
  const result=buildPackExport(root,name,options);
  const planRef=planReference('pack export',{out,content:result.plan_ref});
  const data={pack:name,out,plan_ref:planRef,members:result.members,files:result.files.size};
  const severity={high:0,medium:1,low:2};
  const findings=result.warnings.filter(w=>w.type==='scan-finding').sort((a,b)=>severity[a.severity]-severity[b.severity]);
  const lines=[...result.plan.map(item=>`PLAN ${item.type}: ${item.target}`),...findings.map(w=>`FINDING ${w.severity} ${w.rule} ${w.skill?`skills/${w.skill}`:'generated'}/${w.file}:${w.line} ${w.excerpt}`),...result.warnings.filter(w=>w.type!=='scan-finding').map(w=>`WARN ${w.message}`)];
  if(result.errors.length){
    report(opts,{command:'pack export',errors:result.errors,plan:result.plan,warnings:result.warnings,data},[...lines,...result.errors.map(error=>`BLOCK ${error.message}`)]);
    process.exitCode=1;return;
  }
  if(opts.check){
    const differences=checkPackExport(result,out);
    report(opts,{command:'pack export',errors:differences.map(file=>({code:'pack-drift',message:file})),warnings:result.warnings,data:{...data,differences}},differences.length?differences.map(file=>`DIFF ${file}`):'PASS generated Pack matches the workspace');
    if(differences.length)process.exitCode=1;
    return;
  }
  if(!opts.yes){
    const preview={command:'pack export',plan:result.plan,warnings:result.warnings,data};
    const args=['pack','export',name,...(opts.repo?['--repo',opts.repo]:[]),'--out',out,...(owner?['--owner',owner]:[]),
      ...['license','allowFindings','denyTerms'].flatMap(key=>opts[key]?[key==='allowFindings'?'--allow-findings':key==='denyTerms'?'--deny-terms':'--license',opts[key]]:[]),...(opts.copyExternal?['--copy-external']:[])];
    report(opts,preview,textPlanLines({...preview,data:{...data,plan_ref:opts.repo?planRef:null}},lines,{args}));
    if(!opts.confirmPreview||!await opts.confirmPreview())return;
    opts={...opts,yes:true,expect:planRef};
  }
  if(opts.expect!==planRef)fail('Pack plan changed or --expect missing; request a fresh preview');
  // Reload source immediately before writing; no caller can apply an old content snapshot.
  const fresh=buildPackExport(root,name,options);
  if(fresh.errors.length||fresh.plan_ref!==result.plan_ref)fail('Pack plan changed; request a fresh preview');
  writePackExport(fresh,root,out);
  const quoted=`"${out}"`;
  const next=[`git -C ${quoted} init`,`git -C ${quoted} add -A`,`git -C ${quoted} commit -m "Initial Pack export"`,`gh repo create ${opts.repo} --public --source ${quoted} --push`];
  report(opts,{command:'pack export',actions:[{type:'write',target:out,result:'exported'}],warnings:result.warnings,data:{...data,next_commands:next}},[`PASS Pack ${name} exported. Review it, commit it, then publish yourself.`,...next]);
}
