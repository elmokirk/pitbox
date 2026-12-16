import {spawnSync} from 'node:child_process';
import {newWorkspaceSettings} from '../lib/settings.mjs';
import fs from 'node:fs';
import {copyPath,removePath} from '../lib/fs-safe.mjs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline/promises';
import {stdin as input,stdout as output} from 'node:process';
import {fileURLToPath} from 'node:url';
import {
  GIT_BIN,PACKAGE_DIR,checkPlanReference,defaultWorkspace,fail,isWorkspace,previewOrConfirm,printWorkspace,report
} from '../lib/cli/core.mjs';
import {assertAcceptedFindings,assertReviewedBytes,exactScanHash,inspectSkill,recordScans} from '../lib/scan-state.mjs';
import {writeManifest} from '../lib/manifest.mjs';
import {atomicWriteFile,withProjectionLock} from '../lib/concurrency.mjs';
import {CATEGORIES,LIFECYCLES,loadWorkspace,recordForDir,registryText,repoMapText} from '../lib/workspace.mjs';
import {scanHarnessSkills} from '../lib/harness-paths.mjs';
import {readDefaultPointer,writeDefaultPointer} from '../lib/workspace-root.mjs';
import {GITATTRIBUTES,NO_HISTORY,commitNotice,commitWrite,enclosingRepository,gitAvailable} from '../lib/history.mjs';

const USAGE='pitbox init [path] [--adopt all|none] [--json] [--yes]';
const CLI=fileURLToPath(new URL('../skillctl.mjs',import.meta.url));
const EXAMPLE_SKILL='skills/active/meta/pitbox';
// Machine-local state stays out of the workspace history. The machine-state names are anchored to the workspace root:
// a file that Pitbox installs and hashes inside a Skill (.env.example, a .log file, .DS_Store) stays versionable.
// node_modules is never installed, so it stays ignored at every depth.
const GITIGNORE=[
  '# Pitbox: machine-local state, never committed',
  'private/','ingest/','registry/pitbox.settings.json','registry/_install-src/',
  'registry/packs.yaml','registry/_requests/','registry/_backups/',
  'registry/operations.jsonl','registry/install-status.json','registry/harness-audit.json','registry/scan-state.json','registry/*.lock',
  '','node_modules/','/*.log','/.env','/.env.*',
  // Operating-system files next to Skill folders; inside a Skill folder every installed file is recorded.
  ...['','skills/','skills/*/','skills/*/*/','registry/']
    .flatMap(dir=>['.DS_Store','Thumbs.db','desktop.ini'].map(name=>`/${dir}${name}`)),''
].join('\n');

async function askPath(opts){
  // PITBOX_ROOT names the workspace for every command, so init without a path creates it there.
  const suggested=process.env.PITBOX_ROOT||defaultWorkspace();
  if(opts.json||!process.stdin.isTTY||!process.stdout.isTTY)return suggested;
  const prompts=await import('@clack/prompts');
  const answer=await prompts.text({message:'Where should the new Pitbox workspace go?',initialValue:suggested,
    validate:value=>String(value||'').trim()?undefined:'Enter a directory path'});
  if(prompts.isCancel(answer))fail('Init cancelled; nothing was written.');
  return String(answer).trim();
}

function nextSteps(target){
  return [
    `cd "${target}"`,
    'pitbox add anthropics/skills/frontend-design --install claude-code'
  ];
}

function adoptionCandidates(target){
  const governed=new Set(loadWorkspace(target,{withBundleHashes:false}).map(record=>record.manifest?.name).filter(Boolean));
  const names=new Set(scanHarnessSkills().filter(candidate=>!governed.has(candidate.name)).map(candidate=>candidate.name));
  return names.size;
}

function adoptArgs(target,interactive){
  return {env:{...process.env,PITBOX_ROOT:target},stdio:interactive?'inherit':['ignore','pipe','pipe'],encoding:interactive?undefined:'utf8',timeout:600000};
}

async function offerAdoptionText(target,adopt){
  const found=adoptionCandidates(target);
  if(!found)return;
  if(adopt==='none')return;
  let run=adopt==='all';
  if(!run){
    if(!process.stdin.isTTY||!process.stdout.isTTY){
      console.log(`Later: ${found} installed Skill${found===1?'':'s'} not in the workspace yet; bring them in with pitbox adopt --all`);
      return;
    }
    const rl=readline.createInterface({input,output});
    try{run=['y','yes'].includes((await rl.question(`Found ${found} Skill${found===1?'':'s'} installed in your agents. Bring them into Inbox now? [y/N] `)).trim().toLowerCase());}
    finally{rl.close();}
  }
  if(!run){
    console.log('Later: pitbox adopt --all previews bringing them in; to bring in one, run pitbox adopt with its name.');
    return;
  }
  const interactive=process.stdin.isTTY&&process.stdout.isTTY;
  if(!interactive){const result=runAdoptionJson(target);if(result.errors?.length)fail(result.errors.map(e=>e.message).join('; '));console.log(`PASS adopted ${result.data?.adopt?.adopted||0} Skill(s).`);return;}
  const child=spawnSync(process.execPath,[CLI,'adopt','--all'],adoptArgs(target,true));
  if(child.status)process.exitCode=child.status;
}

// Discover against the shipped operator Skill before the requested workspace exists.
// The disposable workspace has no timestamps, so its adoption reference is repeatable.
function previewInitAdoption(){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-init-review-'));
  try{
    atomicWriteFile(path.join(temp,'registry/skills.yaml'),'product: pitbox\nskills: []\n');
    copyPath(path.join(PACKAGE_DIR,'examples/skills/pitbox'),path.join(temp,EXAMPLE_SKILL),{recursive:true});
    const result=spawnSync(process.execPath,[CLI,'adopt','--all','--json'],adoptArgs(temp,false));
    if(result.error)fail(result.error.message);
    const preview=JSON.parse(result.stdout);
    if(result.status!==0||!preview.ok)fail(preview.errors.map(error=>error.message).join('; '));
    const text=spawnSync(process.execPath,[CLI,'adopt','--all'],adoptArgs(temp,false));
    if(text.status!==0)fail(text.stderr||'Adoption preview failed');
    return {...preview,lines:text.stdout.trim().split(/\r?\n/).filter(line=>!line.startsWith('Next:')&&!line.startsWith('Workspace: '))};
  }finally{removePath(temp,{recursive:true,force:true});}
}

// JSON never prompts: --adopt all runs the reviewed adopt --all flow and merges its result.
function runAdoptionJson(target,reviewed=null){
  const preview=spawnSync(process.execPath,[CLI,'adopt','--all','--require-plan','--json'],adoptArgs(target,false));
  const first=JSON.parse(preview.stdout);
  if(preview.status!==0||!first.ok)return {errors:first.errors||[{code:'adopt-failed',message:'adopt --all preview failed'}],warnings:first.warnings||[]};
  if(reviewed&&first.data?.plan_ref!==reviewed.data?.plan_ref)fail('Adoption source changed; preview again');
  if(!first.plan.length||first.data.plan_ref===undefined)return {data:{adopt:{adopted:0,skipped:first.data?.skipped?.length||0,remaining:first.data?.remaining||0}},warnings:first.warnings||[]};
  const applied=spawnSync(process.execPath,[CLI,'adopt','--all','--require-plan','--expect',first.data.plan_ref,'--yes','--json'],adoptArgs(target,false));
  const second=JSON.parse(applied.stdout);
  return {
    errors:second.errors||[],
    warnings:[...first.warnings,...second.warnings],
    applied:second.data?.adopted,
    actions:second.actions,
    data:{adopt:{adopted:second.data?.adopted??0,skipped:first.data.skipped.length,remaining:first.data.remaining}}
  };
}

function writeWorkspace(target){
  for(const lifecycle of LIFECYCLES){
    for(const category of CATEGORIES){
      const directory=path.join(target,'skills',lifecycle,category);
      fs.mkdirSync(directory,{recursive:true});
      fs.writeFileSync(path.join(directory,'.gitkeep'),'');
    }
  }
  for(const stage of ['raw','processed'])fs.mkdirSync(path.join(target,'ingest',stage),{recursive:true});
  fs.mkdirSync(path.join(target,'registry'),{recursive:true});
  fs.writeFileSync(path.join(target,'.gitignore'),GITIGNORE);
  fs.writeFileSync(path.join(target,'.gitattributes'),GITATTRIBUTES);
  // New workspaces keep history: one commit per write command (existing workspaces stay off).
  const settings=newWorkspaceSettings();
  fs.writeFileSync(path.join(target,'registry','pitbox.settings.json'),JSON.stringify(settings,null,2)+'\n');
  const prepared=fs.mkdtempSync(path.join(target,'registry','.pitbox-seed-'));
  let seed=path.join(target,EXAMPLE_SKILL),seedError;
  try{
    copyPath(path.join(PACKAGE_DIR,'examples','skills','pitbox'),prepared,{recursive:true});
    withProjectionLock(path.join(target,'private/local/ui-actions.lock'),()=>{
      const record=recordForDir(target,prepared,{withBundleHashes:false});
      writeManifest(record,record.manifest);
      const reviewedHash=exactScanHash(prepared);
      try{assertAcceptedFindings(prepared,'pitbox',{expectedHash:reviewedHash,workspaceRoot:target});}
      catch(error){
        if(error.code!=='scan-high')throw error;
        seedError={code:error.code,skill:error.skill,message:error.message,hint:error.hint};
        seed=path.join(target,'skills/inbox/meta/pitbox');
        const current=recordForDir(target,prepared,{withBundleHashes:false});
        writeManifest(current,{...current.manifest,lifecycle:'inbox'},undefined,{stamp:false});
      }
      if(!seedError)assertReviewedBytes(prepared,'pitbox',reviewedHash);
      fs.renameSync(prepared,seed);
    });
  }finally{removePath(prepared,{recursive:true,force:true});}
  atomicWriteFile(path.join(target,'registry','skills.yaml'),registryText(target,loadWorkspace(target)));
  atomicWriteFile(path.join(target,'REPO_MAP.md'),repoMapText(target,loadWorkspace(target)));
  recordScans([inspectSkill(seed,'pitbox')],{workspaceRoot:target});
  return {seed,seedError};
}

// Init deletes only what it writes: its Git folder, its top-level files, the folder skeleton with its .gitkeep files,
// the seed Skill, its registry files and its machine-local folders. A file that appeared meanwhile stays, with every
// folder above it, and is returned so the error can name it.
const INIT_NAMES=['.git','.gitattributes','.gitignore','REPO_MAP.md','ingest','private','registry','skills'];
const INIT_OWNED=[/^\.git(\/|$)/,/^(\.gitattributes|\.gitignore|REPO_MAP\.md)$/,/^(ingest|private)\//,
  /^skills\/[^/]+\/[^/]+\/\.gitkeep$/,/^skills\/(active|inbox)\/meta\/pitbox\//,
  /^registry\/(skills\.yaml|pitbox\.settings\.json|scan-state\.json|operations\.jsonl|[^/]+\.lock|\.pitbox-seed-[^/]+\/.+)$/];
// Without name: the whole run, returning the kept files. With name (one entry, recursive): true when it is gone.
export function discardFailedInit(target,existed,name=null,kept=[]){
  if(name===null){
    for(const top of INIT_NAMES)discardFailedInit(target,existed,top,kept);
    if(!existed&&!fs.readdirSync(target).length)fs.rmdirSync(target);
    return kept;
  }
  const stat=fs.lstatSync(path.join(target,name),{throwIfNoEntry:false});
  if(!stat)return true;
  const owned=INIT_OWNED.some(pattern=>pattern.test(name));
  if(stat.isDirectory()&&!stat.isSymbolicLink()&&!(owned&&name==='.git')){
    const gone=fs.readdirSync(path.join(target,name)).map(child=>discardFailedInit(target,existed,`${name}/${child}`,kept));
    if(!gone.every(Boolean))return false;
  }else if(!owned){
    kept.push(name);
    return false;
  }
  removePath(path.join(target,name),{recursive:true,force:true});
  return true;
}

// A fresh workspace is its own Git repository with one commit, unless Git is missing or a larger repository holds it.
function startHistory(target,{git,outer}){
  if(!git)return {result:'skipped',warnings:[{type:'git-unavailable',message:`Git is not installed: ${NO_HISTORY}.`,
    hint:'Install Git, then run git init and a first commit in the workspace to keep history.'}]};
  if(outer)return {result:'skipped',warnings:[{type:'git-outer-repository',
    message:`The workspace sits inside the Git repository ${outer}; Pitbox makes no commits there: ${NO_HISTORY}.`,
    hint:'Create the workspace outside other repositories to keep its own history.'}]};
  const init=spawnSync(GIT_BIN,['init','-q'],{cwd:target,encoding:'utf8',windowsHide:true});
  if(init.status!==0)throw new Error(`git init failed: ${(init.stderr||init.error?.message||'').trim()}`);
  const paths=fs.readdirSync(target).filter(name=>name!=='.git');
  const commit=commitWrite(target,paths,'pitbox init',{force:true});
  const notice=commitNotice(commit);
  return {result:commit.status==='committed'?'committed':'initialized',commit:commit.commit,warnings:notice?[notice]:[]};
}

export async function initCommand(given,extra,opts){
  if(extra.length)fail(`Too many arguments. Usage: ${USAGE}`);
  const adopt=String(opts.adopt||'').trim().toLowerCase();
  if(adopt&&!['all','none'].includes(adopt))fail(`--adopt accepts all or none. Usage: ${USAGE}`);
  const requested=given||await askPath(opts);
  // A quoted "~" or "~/x" means home; "~\x" only on Windows, where "\" is a separator.
  const home=process.platform==='win32'?/^~(?:$|[\\/])/:/^~(?:$|\/)/;
  const target=path.resolve(home.test(requested)?path.join(os.homedir(),requested.slice(2)):requested);
  if(!opts.json)printWorkspace(target);
  if(fs.existsSync(target)){
    if(!fs.statSync(target).isDirectory())fail(`${target} is a file. Usage: ${USAGE}`);
    if(isWorkspace(target)){
      // Re-running init on an existing workspace makes it the default, so agents in any folder find it.
      const pointer=writeDefaultPointer(target);
      report(opts,{command:'init',data:{path:target,already_workspace:true,default_workspace:target,pointer,next_steps:nextSteps(target)}},
        [`${target} is already a workspace; its Skills did not change.`,'Set as the default workspace: Pitbox and your agents find it from any folder.']);
      return;
    }
    if(fs.readdirSync(target).length)fail(`${target} is not empty. Choose a new or empty directory, or an existing Pitbox workspace.`);
  }
  const files=['.gitattributes','.gitignore','registry/scan-state.json','registry/pitbox.settings.json',
  `${EXAMPLE_SKILL}/`,'registry/skills.yaml','REPO_MAP.md'];
  const outer=enclosingRepository(target),git=gitAvailable();
  const previous=readDefaultPointer();
  const repointed=previous&&path.resolve(previous).toLowerCase()!==target.toLowerCase()?previous:null;
  const gitDetail=!git?`skipped: Git is not installed (${NO_HISTORY})`
    :outer?`skipped: the folder sits inside the Git repository ${outer}; Pitbox makes no commits there (${NO_HISTORY})`
      :'git init and a first commit of the new workspace';
  const plan=[
    {type:'create',target,detail:`skills/active/<${CATEGORIES.join('|')}>/, ${files.join(', ')}`},
    {type:'git-init',target,detail:gitDetail},
    ...(repointed?[{type:'default-workspace',target,detail:`re-points the default workspace from ${repointed}`}]:[])
  ];
  const adoption=adopt==='all'?previewInitAdoption():null;
  if(adoption)checkPlanReference(opts,adoption.data?.plan_ref);
  const repointLine=repointed?`This re-points the default workspace from ${repointed} to ${target}.`:null;
  const lines=['No harness is touched.',...(repointLine?[repointLine]:[]),...(adoption?.lines||[])];
  if(await previewOrConfirm(opts,{command:'init',plan:[...plan,...(adoption?.plan||[])],warnings:adoption?.warnings||[],data:{path:target,...(adoption?.data?.plan_ref?{plan_ref:adoption.data.plan_ref}:{})}},'Create this workspace?',lines)!=='apply')return;

  // A failed init leaves no half-written folder behind, so the retry does not refuse it as "not empty".
  const existed=fs.existsSync(target);
  if(existed&&fs.readdirSync(target).length)fail(`${target} is no longer empty. Choose a new or empty directory.`);
  let seedError,history;
  try{
    ({seedError}=writeWorkspace(target));
    history=startHistory(target,{git,outer});
  }catch(error){
    try{
      const kept=discardFailedInit(target,existed);
      if(kept.length)error.message+=` These files appeared during init and stay in ${target}: ${kept.join(', ')}.`;
    }catch(cleanup){error.message+=` Pitbox could not clean up ${target} (${cleanup.message}); delete it before you retry.`;}
    throw error;
  }
  writeDefaultPointer(target);
  const gitResult=history.result;
  const warnings=[...history.warnings,...(repointLine?[{type:'default-repointed',message:repointLine,
    hint:'One workspace manages the global agent folders; run pitbox init <path> on the other workspace to point back.'}]:[])];
  const actions=[{type:'create',target,result:'created'},{type:'git-init',target,result:gitResult}];
  const steps=nextSteps(target);
  if(seedError){
    report(opts,{command:'init',actions,warnings,errors:[seedError],data:{path:target,git:gitResult}},
      ['Workspace created. The pitbox Skill stays in the Inbox.',`pitbox: ${seedError.message}`,`TIP: ${seedError.hint} (${seedError.code})`]);
    process.exitCode=1;
    return;
  }
  if(opts.json){
    let adoptErrors=[],adoptWarnings=[],adoptData=null,adoptActions=[];
    if(adopt==='all'){
      const result=runAdoptionJson(target,adoption);
      adoptErrors=result.errors||[];
      adoptWarnings=result.warnings||[];
      adoptData=result.data||null;
      adoptActions=result.actions||[];
    }else if(adoptionCandidates(target))steps.push('pitbox adopt --all');
    const lines=[
      `PASS workspace created at ${target}${gitResult==='committed'?' with a first Git commit':''}`,...warnings.map(w=>`WARN ${w.message}`),
      'Default workspace: Pitbox and your agents find it from any folder.','Next steps:',...steps.map(step=>`  ${step}`)
    ];
    report(opts,{command:'init',actions:[...actions,...adoptActions],errors:adoptErrors,warnings:[...warnings,...adoptWarnings],data:{path:target,git:gitResult,default_workspace:target,next_steps:steps,...(adoptData||{})}},lines);
    if(adoptErrors.length)process.exitCode=1;
    return;
  }
  const done=[
    `PASS workspace created at ${target}${gitResult==='committed'?' with a first Git commit':''}`,...warnings.map(w=>`WARN ${w.message}`),
    'Default workspace: Pitbox and your agents find it from any folder.','Next steps:',...steps.map(step=>`  ${step}`)
  ];
  report(opts,{command:'init',actions,warnings,data:{path:target,git:gitResult,default_workspace:target,next_steps:steps}},done);
  if(adoption){
    const result=runAdoptionJson(target,adoption);
    if(result.errors?.length)fail(result.errors.map(error=>error.message).join('; '));
    console.log('PASS adopted '+(result.data?.adopt?.adopted||0)+' Skill(s).');
  }else await offerAdoptionText(target,adopt);
}
