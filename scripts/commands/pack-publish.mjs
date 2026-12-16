import fs from 'node:fs';
import {removePath} from '../lib/fs-safe.mjs';
import path from 'node:path';
import YAML from 'yaml';
import {writeManifest} from '../lib/manifest.mjs';
import {preserveScanReceipts} from '../lib/scan-state.mjs';
import {refreshProjections} from './registry.mjs';
import {scanReport} from '../lib/scan-report.mjs';
import {root,report,fail,planReference,checkPlanReference,textPlanLines,opsAppend,nowIso,actionLock,records} from '../lib/cli/core.mjs';
import {buildPackExport,memberModes,pitboxCacheDir} from '../lib/pack-export.mjs';
import {hashFileEntries,lfBytes} from '../lib/hashing.mjs';
import {packName,readPacks,recordPublished} from '../lib/packs.mjs';
import {publishHost,validateRepo,git,commitAll} from '../lib/publish-hosts.mjs';
import {readDenyTerms} from './export.mjs';

const USAGE='Usage: pitbox pack publish <name> --repo <owner>/<name> [--host github] [--public] [--license <file>] [--copy-external] [--allow-findings <reason>] [--deny-terms <file>]';
// Files of the managed repository, without Git metadata.
function readTree(dir,prefix='',files=new Map()){
  if(!fs.existsSync(dir))return files;
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    if(!prefix&&entry.name==='.git')continue;
    const abs=path.join(dir,entry.name),rel=prefix+entry.name;
    if(entry.isDirectory())readTree(abs,rel+'/',files);
    else if(entry.isFile())files.set(rel,fs.readFileSync(abs));
  }
  return files;
}
function diffTree(current,next){
  const same=(a,b)=>lfBytes(a).equals(lfBytes(b));
  return {added:[...next.keys()].filter(f=>!current.has(f)).sort(),changed:[...next.keys()].filter(f=>current.has(f)&&!same(current.get(f),next.get(f))).sort(),removed:[...current.keys()].filter(f=>!next.has(f)).sort()};
}
const isRepo=dir=>fs.existsSync(path.join(dir,'.git'));
const headOf=dir=>{try{return isRepo(dir)?git(['rev-parse','--verify','-q','HEAD'],dir):null;}catch{return null;}};
const hasOrigin=dir=>isRepo(dir)&&git(['remote'],dir).split(/\r?\n/).includes('origin');

// The reviewed plan named these Skills; a shareable tree that was pushed or written clears them for sharing (publication: eligible).
export function markShareable(names,warnings){
  if(!names.length)return;
  const lock=actionLock();
  try{
    const chosen=records().filter(record=>names.includes(record.manifest?.name));
    preserveScanReceipts(chosen,()=>{for(const record of chosen)writeManifest(record,{...YAML.parse(record.manifestText),publication:'eligible'});});
  }finally{lock.release();}
  refreshProjections(warnings,{quiet:true});
}
// The managed folder never writes through a link, junction or hard link planted below the Pitbox cache.
function assertCachePath(base,target){
  let current=base;
  for(const part of path.relative(base,target).split(path.sep)){
    current=path.join(current,part);
    const stat=fs.lstatSync(current,{throwIfNoEntry:false});
    if(stat?.isSymbolicLink()||stat?.isFile()&&stat.nlink!==1)throw Object.assign(new Error('The managed publish folder contains a link or junction.'),{code:'unsafe-path',
      hint:'Delete the published folder under the Pitbox cache folder, then preview the publish again.'});
  }
}
export const shareableLine=names=>names.length?[`Will mark as shareable: ${names.join(', ')} (publication: eligible)`]:[];

export async function packPublishCommand(name,args,opts){
  if(!name||args.length)fail(USAGE);
  packName(name);
  // S1: validate the destination before any process starts.
  if(opts.repo===undefined)fail(`--repo <owner>/<name> is required.\n${USAGE}`);
  const repo=validateRepo(opts.repo),hostId=opts.host??'github',host=publishHost(hostId),visibility=opts.public?'public':'private';
  const pack=readPacks(root).packs.find(p=>p.name===name);
  if(!pack)throw Object.assign(new Error(`Unknown Pack: ${name}`),{code:'not-found',hint:'Choose a Pack from pitbox pack list, then preview the publish again.'});
  if(opts.denyTerms&&!fs.existsSync(opts.denyTerms))fail('--deny-terms file not found');
  // Pitbox never changes the visibility of an existing repository; a mismatch would make the preview lie.
  const recorded=pack.published?.host===hostId&&pack.published?.repo===repo?pack.published:null;
  if(recorded&&recorded.visibility!==visibility)throw Object.assign(new Error(`${repo} was published as ${recorded.visibility}; this publish asks for ${visibility==='public'?'PUBLIC':'private'}.`),{code:'visibility-mismatch',
    hint:`Open the repository settings on ${host.label} to change its visibility yourself, then preview again with${recorded.visibility==='public'?' --public':'out --public'} to match.`});
  host.check();
  const cache=pitboxCacheDir(),dir=path.join(cache,'published',hostId,...repo.split('/'));
  const relative=path.relative(path.resolve(root),dir);
  if(!relative||!relative.startsWith('..')&&!path.isAbsolute(relative))fail('The Pitbox cache folder must be outside the workspace; set PITBOX_CACHE_DIR to another folder');
  const options={owner:repo.split('/')[0],repo,visibility,license:opts.license,copyExternal:!!opts.copyExternal,allowFindings:opts.allowFindings,denyTerms:opts.denyTerms?readDenyTerms(opts.denyTerms):undefined};
  const result=buildPackExport(root,name,options),head=headOf(dir),first=!hasOrigin(dir),changes=diffTree(readTree(dir),result.files);
  const tree=hashFileEntries(result.files);
  // A repository created by an interrupted publish is pushed to instead of created again.
  const existing=first?host.lookup(repo):null,create=first&&!existing;
  if(existing&&existing.visibility!==visibility)throw Object.assign(new Error(`${repo} already exists as ${existing.visibility}; this publish asks for ${visibility==='public'?'PUBLIC':'private'}.`),{code:'visibility-mismatch',
    hint:`Open the repository settings on ${host.label} to change its visibility yourself, then preview again with${existing.visibility==='public'?' --public':'out --public'} to match.`});
  const changed=first||Object.values(changes).some(list=>list.length)||recorded?.commit!==head;
  // S3: the reference binds the exact tree, destination, visibility and the repository state it builds on.
  const planRef=planReference('pack publish',{pack:name,host:hostId,repo,visibility,tree,content:result.plan_ref,head,first,existing:existing?.url??null});
  const modes=memberModes(result.members);
  const data={pack:name,id:pack.id??null,host:hostId,repo,visibility,url:host.url(repo),mode:create?'create':'push',tree_sha256:tree,changed,
    changes,members:modes,files:result.files.size,plan_ref:changed&&!result.errors.length?planRef:null};
  const steps=[{type:create?'repo-create':'push',target:`${hostId}:${repo}`,detail:`${visibility==='public'?'PUBLIC':'private'} repository`},...modes.map(m=>({type:m.mode==='copied'?'copy':'reference',target:m.name,detail:m.reason})),
    ...result.plan.filter(step=>step.type==='mark-shareable')];
  // One PLAN line for the repository; members and shareable marks are listed once below.
  // The preview runs the same link check as the apply, so a planted link shows before the owner approves.
  if(!opts.yes)try{for(const file of ['.git',...result.files.keys()])assertCachePath(cache,path.join(dir,file));}
  catch(error){if(error.code!=='unsafe-path')throw error;result.warnings.push({type:'unsafe-path',message:error.message,hint:error.hint});}
  const lines=[
    `PLAN ${steps[0].type}: ${repo} on ${host.label}: ${steps[0].detail}`,
    `Visibility: ${visibility==='public'?'PUBLIC (anyone can read this repository)':'private'}`,
    `Destination: ${host.url(repo)} (${create?'new repository':'new commit on the existing repository'})`,
    ...shareableLine(result.shareable),
    ...modes.map(m=>`MEMBER ${m.name}: ${m.mode}. ${m.reason}`),
    ...['added','changed','removed'].filter(kind=>changes[kind].length).map(kind=>`  ${kind}: ${changes[kind].join(', ')}`),
    ...scanReport(result.warnings.filter(w=>w.type==='scan-finding').map(w=>({...w,skill:w.skill?`skills/${w.skill}`:'generated'})),opts).lines,
    ...result.warnings.filter(w=>w.type!=='scan-finding').map(w=>`WARN ${w.message}`)
  ];
  if(result.errors.length){
    report(opts,{command:'pack publish',errors:result.errors,plan:steps,warnings:result.warnings,data},[...lines,...result.errors.map(error=>`BLOCK ${error.message}`)]);
    process.exitCode=1;return;
  }
  if(!changed){
    report(opts,{command:'pack publish',warnings:result.warnings,data},`Pack ${name} is already published at ${host.url(repo)} (commit ${head}). Nothing to publish.`);
    return;
  }
  if(!opts.yes){
    const preview={command:'pack publish',plan:steps,warnings:result.warnings,data};
    const replay=['pack','publish',name,'--repo',repo,...(opts.host?['--host',hostId]:[]),...(opts.public?['--public']:[]),
      ...['license','allowFindings','denyTerms'].flatMap(key=>opts[key]?[{license:'--license',allowFindings:'--allow-findings',denyTerms:'--deny-terms'}[key],opts[key]]:[]),...(opts.copyExternal?['--copy-external']:[])];
    report(opts,preview,textPlanLines(preview,lines,{args:replay}));
    return;
  }
  if(opts.expect===undefined)fail('Apply requires --expect <plan_ref> from a fresh preview');
  // The plan is built from fresh workspace bytes in this process; any change since the preview is stale.
  checkPlanReference(opts,planRef);
  assertCachePath(cache,path.join(dir,'.git'));
  fs.mkdirSync(dir,{recursive:true});
  for(const file of changes.removed){assertCachePath(cache,path.join(dir,file));removePath(path.join(dir,file));}
  for(const [file,bytes] of result.files){const target=path.join(dir,file);assertCachePath(cache,target);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);}
  if(!isRepo(dir))git(['init','-q','-b','main'],dir);
  commitAll(dir,`${first?'Publish':'Update'} Pack ${name}`);
  if(existing)git(['remote','add','origin',existing.url],dir);
  if(create)host.create({repo,visibility,dir});else host.push({dir});
  // Only a tree that reached the host clears its members for sharing; a failed publish changes no manifest.
  markShareable(result.shareable,result.warnings);
  const commit=git(['rev-parse','HEAD'],dir),record={host:hostId,repo,visibility,commit,at:nowIso()};
  const stored=recordPublished(root,name,record);
  opsAppend({command:'pack publish',skill:name,result:0});
  report(opts,{command:'pack publish',actions:[{type:create?'repo-create':'push',target:`${hostId}:${repo}`,result:'published'}],warnings:result.warnings,
    data:{...data,id:stored.id,commit,published:record}},[`PASS Pack ${name} published ${visibility==='public'?'as PUBLIC':'privately'} to ${host.url(repo)} (commit ${commit}).`]);
}
