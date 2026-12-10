import {scanReport} from '../lib/scan-report.mjs';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {root,report,fail,planReference,textPlanLines} from '../lib/cli/core.mjs';
import {packName} from '../lib/packs.mjs';
import path from 'node:path';
import {buildPackExport,writePackExport,checkPackExport,packExportTarget,memberModes,pitboxCacheDir} from '../lib/pack-export.mjs';
import {readDenyTerms} from './export.mjs';
import {markShareable,shareableLine} from './pack-publish.mjs';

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
  if(!name||args.length)fail('Usage: pitbox pack export <name> --repo <owner>/<name> [--out <dir>] [--owner <name>] [--license <file>] [--copy-external] [--check]');
  opts=await promptPackExport(name,opts);
  // Without --out the export goes to a managed Pitbox folder outside the workspace that each export replaces.
  const managed=!opts.out;
  if(managed){packName(name);opts={...opts,out:path.join(pitboxCacheDir(),'exports',name)};fs.mkdirSync(path.dirname(opts.out),{recursive:true});}
  if(opts.check&&(opts.yes||opts.expect))fail('--check is read-only; omit --yes and --expect');
  if(opts.yes&&!opts.repo)fail('--repo <owner>/<name> is required with --yes');
  const out=packExportTarget(root,opts.out,{check:!!opts.check,replace:managed});
  if(/["`$%\r\n]/.test(out))fail('Output path contains shell expansion characters; choose a simple output path');
  if(opts.denyTerms&&!fs.existsSync(opts.denyTerms))fail('--deny-terms file not found');
  const owner=opts.owner??opts.repo?.split('/')[0]??spawnSync('git',['-C',root,'config','user.name'],{encoding:'utf8',shell:false,timeout:5000}).stdout?.trim();
  const options={owner,repo:opts.repo,license:opts.license,copyExternal:!!opts.copyExternal,allowFindings:opts.allowFindings,denyTerms:opts.denyTerms?readDenyTerms(opts.denyTerms):undefined};
  const result=buildPackExport(root,name,options);
  const planRef=planReference('pack export',{out,content:result.plan_ref});
  const modes=memberModes(result.members);
  const data={pack:name,out:managed?null:out,managed_folder:managed,plan_ref:planRef,members:result.members.map((member,i)=>({...member,...modes[i]})),files:result.files.size};
  const lines=[...shareableLine(result.shareable),...result.plan.map(item=>`PLAN ${item.type}: ${item.target}`),...modes.map(m=>`MEMBER ${m.name}: ${m.mode}. ${m.reason}`),...scanReport(result.warnings.filter(w=>w.type==='scan-finding').map(w=>({...w,skill:w.skill?`skills/${w.skill}`:'generated'})),opts).lines,...result.warnings.filter(w=>w.type!=='scan-finding').map(w=>`WARN ${w.message}`)];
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
    const args=['pack','export',name,...(opts.repo?['--repo',opts.repo]:[]),...(managed?[]:['--out',out]),...(owner?['--owner',owner]:[]),
      ...['license','allowFindings','denyTerms'].flatMap(key=>opts[key]?[key==='allowFindings'?'--allow-findings':key==='denyTerms'?'--deny-terms':'--license',opts[key]]:[]),...(opts.copyExternal?['--copy-external']:[])];
    report(opts,preview,textPlanLines({...preview,data:{...data,plan_ref:opts.repo?planRef:null}},lines,{args}));
    if(!opts.confirmPreview||!await opts.confirmPreview())return;
    opts={...opts,yes:true,expect:planRef};
  }
  if(opts.expect!==planRef)fail('Pack plan changed or --expect missing; request a fresh preview');
  // Reload source immediately before writing; no caller can apply an old content snapshot.
  const fresh=buildPackExport(root,name,options);
  if(fresh.errors.length||fresh.plan_ref!==result.plan_ref)fail('Pack plan changed; request a fresh preview');
  writePackExport(fresh,root,out,{replace:managed});
  // The written tree is shareable; its members are marked only after the write succeeded.
  markShareable(fresh.shareable,result.warnings);
  // Publishing is private by default; --public must be asked for explicitly.
  const next=[`pitbox pack publish ${name} --repo ${opts.repo}`];
  report(opts,{command:'pack export',actions:[{type:'write',target:managed?'managed export folder':out,result:'exported'}],warnings:result.warnings,data:{...data,next_commands:next}},[`PASS Pack ${name} exported${managed?` to ${out}`:''}. Review it, then publish it privately with:`,...next]);
}
