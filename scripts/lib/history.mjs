// Workspace history (plan 0.1.1, "Nothing gets lost"): one local commit per write command, never a push,
// never the user's staged or unstaged changes, never an ignored file, never an empty commit.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {isInstalledFile} from './copy-set.mjs';
import {removePath} from './fs-safe.mjs';
import {readSettingsFile} from './settings.mjs';
import YAML from 'yaml';
import {LIFECYCLES,loadWorkspace,relationErrors,validateWorkspace} from './workspace.mjs';

const FALLBACK_IDENTITY=['-c','user.name=Pitbox','-c','user.email=pitbox@localhost.invalid'];
const SET_IDENTITY='In the workspace folder, use git config --local user.name with your name and git config --local user.email '+
  'with your email address.';
export const NO_HISTORY='no history, backups only';
// Byte-preserving history: Git never rewrites line endings in this workspace, whatever core.autocrlf says.
export const GITATTRIBUTES='# Pitbox: keep every byte as written, whatever core.autocrlf says\n* -text\n';

const GIT_BUFFER=256*1024*1024;
function git(cwd,args,{input,env}={}){
  const r=spawnSync('git',['-c','core.quotepath=off',...args],{cwd,encoding:'utf8',input,timeout:60000,windowsHide:true,
    maxBuffer:GIT_BUFFER,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0',...env}});
  return {ok:!r.error&&r.status===0,missing:r.error?.code==='ENOENT',stdout:r.stdout||'',stderr:(r.stderr||r.error?.message||'').trim()};
}
const same=(a,b)=>{
  const real=p=>{try{return fs.realpathSync.native(p);}catch{return path.resolve(p);}};
  const [x,y]=[real(a),real(b)];
  return process.platform==='win32'?x.toLowerCase()===y.toLowerCase():x===y;
};

export function gitAvailable(){return !git(process.cwd(),['--version']).missing;}

/** Where the workspace stands with history: {git, repository, toplevel, inside_larger, auto_commit, reason}. */
export function autoCommitOn(root){
  try{return readSettingsFile(root,'global').settings.preferences?.history?.auto_commit===true;}catch{return false;}
}
// One process asks Git once per workspace where it stands; the setting is read on every call.
const repositoryStates=new Map();
export function historyState(root){
  const base={auto_commit:autoCommitOn(root)},key=path.resolve(root);
  // Only a found repository is remembered: init or the user may create one later in the same process.
  const state=repositoryStates.get(key)??repositoryState(root);
  if(state.repository)repositoryStates.set(key,state);
  return {...base,...state};
}
export function workspaceHistoryNeedsFirstCommit(root){
  return !historyState(root).reason&&!git(root,['rev-parse','-q','--verify','HEAD^{commit}']).ok;
}
function repositoryState(root){
  const base={};
  const top=git(root,['rev-parse','--show-toplevel']);
  if(top.missing&&!gitAvailable())return {...base,git:false,repository:false,reason:`Git is not installed: ${NO_HISTORY}.`};
  if(!top.ok)return {...base,git:true,repository:false,reason:`The workspace is not a Git repository: ${NO_HISTORY}.`};
  const toplevel=path.resolve(top.stdout.trim());
  if(!same(toplevel,root)){
    return {...base,git:true,repository:true,toplevel,inside_larger:true,
      reason:`The workspace sits inside a larger Git repository (${toplevel}); Pitbox makes no commits there.`};
  }
  return {...base,git:true,repository:true,toplevel,inside_larger:false};
}

/** The containing repository of a folder that may not exist yet, or null. */
export function enclosingRepository(dir){
  let probe=path.resolve(dir);
  while(!fs.existsSync(probe)){const up=path.dirname(probe);if(up===probe)return null;probe=up;}
  const top=git(probe,['rev-parse','--show-toplevel']);
  return top.ok?path.resolve(top.stdout.trim()):null;
}

function hasIdentity(root){
  const config=git(root,['config','-z','--get-regexp','^user\\.(name|email)$']);
  if(!config.ok)return false;
  const values=new Map(config.stdout.split('\0').filter(Boolean).map(entry=>{
    const nl=entry.indexOf('\n');
    return nl<0?[entry,'']:[entry.slice(0,nl),entry.slice(nl+1).trim()];
  }));
  return Boolean(values.get('user.name')&&values.get('user.email'));
}

/**
 * Snapshot of the versionable state of the workspace: path -> status and content digest, for every path that
 * differs from HEAD. Ignored paths are not rows; the same Git call lists them in `rows.ignored` (a folder that a
 * pattern ignores as a whole ends with /). Two snapshots tell which paths one command wrote or deleted.
 */
export function workspaceSnapshot(root,{readMarked=true}={}){
  const r=git(root,['status','--porcelain=v1','-z','--untracked-files=all','--ignored=matching','--no-renames','--ignore-submodules']);
  if(!r.ok)return null;
  const rows=new Map(),ignored=new Set();
  rows.ignored=ignored;
  for(const entry of r.stdout.split('\0').filter(Boolean)){
    const rel=entry.slice(3),file=path.join(root,...rel.split('/'));
    if(entry.startsWith('!!')){ignored.add(rel);continue;}
    rows.set(rel,`${entry.slice(0,2)}:${digestOf(file)}`);
  }
  rows.hidden=new Map();
  try{rows.marked=readMarked?markedIndex(root):new Map();}catch{return null;}
  for(const [rel,{mode,id,flags}] of rows.marked){
    const file=path.join(root,...rel.split('/'));
    if(matchesIndexBlob(file,mode,id))continue;
    rows.hidden.set(rel,flags);
    if(!rows.has(rel))rows.set(rel,` M:${digestOf(file)}`);
  }
  return rows;
}
function markedIndex(root){
  const entries=gitOutput(root,['ls-files','-v','--stage','-z']).split('\0');
  const marked=new Map();
  for(const entry of entries){
    if(!/^[a-zS] /.test(entry))continue;
    const tab=entry.indexOf('\t'),[flag,mode,id,stage]=entry.slice(0,tab).split(' ');
    if(stage!=='0')continue;
    const rel=entry.slice(tab+1);
    const bits=[...(flag===flag.toLowerCase()?['assume-unchanged']:[]),...(/^s$/i.test(flag)?['skip-worktree']:[])];
    marked.set(rel,{mode,id,flags:bits.join(' and ')});
  }
  return marked;
}
export const changedPaths=(before,after)=>[...after].filter(([rel,state])=>before.get(rel)!==state).map(([rel])=>rel).sort();

function gitOutput(root,args,options){
  const result=git(root,args,options);
  if(!result.ok)throw new Error(result.stderr.split('\n')[0]||`Git could not finish the ${args[0]} step`);
  return result.stdout;
}

// Validate exactly the candidate Git tree, without reading the user's worktree or staging area.
function checkOut(root,scratch,options,files){
  const checkout=path.join(scratch,'tree');
  fs.mkdirSync(checkout);
  const prefix=checkout.split(path.sep).join('/')+'/';
  gitOutput(root,['checkout-index','--ignore-skip-worktree-bits','--stdin','-z',`--prefix=${prefix}`],{...options,input:files});
  return checkout;
}
const REGISTRY_FILES=['registry/harnesses.yaml','registry/skills.yaml'];

// The gate of an automatic commit (plan 0.1.1): it judges only what the commit changes, so a Pitbox commit never makes
// HEAD worse and is never refused because HEAD was already imperfect. G1: every Skill with a changed file and every
// Skill whose registry row changes passes the per-Skill checks on the candidate tree (its row equals what its bytes give;
// plan 0.1.1 K1-01). G2: the relation errors between Skills (duplicate names, missing dependencies, cycles) of the
// candidate are a subset of the parent's (K1-02). G3: errors the parent already has elsewhere do not block; the whole
// workspace is judged by pitbox validate and doctor.
// Read on first use: the local UI bundles this module where package.json is not next to it; the manifest cache is keyed
// by it.
let packageVersion;
const pitboxVersion=()=>packageVersion??=(()=>{
  try{return JSON.parse(fs.readFileSync(new URL('../../package.json',import.meta.url),'utf8')).version;}
  catch{return `unknown-${process.pid}`;}
})();
const readText=file=>{try{return fs.readFileSync(file,'utf8');}catch{return '';}};
function registryRows(text){
  const [header,...rows]=text.split(/^ {2}- /m);
  return {header,rows:new Set(rows)};
}
// The contents of several Git objects in one process, as UTF-8 text; a missing object reads as ''.
function catObjects(root,names,options){
  const out=spawnSync('git',['cat-file','--batch'],{cwd:root,input:names.join('\n')+'\n',maxBuffer:GIT_BUFFER,windowsHide:true,
    env:{...process.env,...options.env},timeout:60000});
  if(out.status!==0)throw new Error('git cat-file failed');
  let at=0;
  return names.map(()=>{
    const end=out.stdout.indexOf(10,at),header=out.stdout.subarray(at,end).toString().split(' ');
    if(header[1]==='missing'){at=end+1;return '';}
    const size=Number(header[2]),body=out.stdout.subarray(end+1,end+1+size).toString('utf8');
    at=end+1+size+1;
    return body;
  });
}
// Rows are compared one by one; a changed header changes no Skill check, so it does not make every row a target (G3).
function changedRegistryPaths(root,parentTree,tree,options){
  const names=[parentTree,tree].map(at=>`${at}:registry/skills.yaml`);
  const [before,after]=catObjects(root,names,options).map(registryRows);
  return [...after.rows].filter(row=>!before.rows.has(row)).map(row=>YAML.parse('  - '+row)?.[0]?.path);
}
// The cache is keyed by the Pitbox version and written best effort: rows of another version, or a file that cannot be
// read or written, only cost a re-read.
function manifestRows(root,cacheFile,blobs,options){
  let cache={};
  try{
    const saved=JSON.parse(readText(cacheFile)||'{}');
    if(saved?.version===pitboxVersion()&&saved.rows&&typeof saved.rows==='object')cache=saved.rows;
  }catch{/* rebuilt below */}
  const missing=[...new Set(blobs.values())].filter(blob=>!Object.hasOwn(cache,blob));
  if(missing.length){
    const bodies=catObjects(root,missing,options);
    for(const [index,blob] of missing.entries()){
      const body=bodies[index];
      let manifest=null;
      try{manifest=YAML.parse(body);}catch{/* an invalid manifest has no relations */}
      cache[blob]=manifest?.name?{name:manifest.name,dependencies:manifest.dependencies}:null;
    }
  }
  const kept=Object.fromEntries([...new Set(blobs.values())].map(blob=>[blob,cache[blob]]));
  if(missing.length||Object.keys(cache).length!==Object.keys(kept).length){
    try{
      fs.mkdirSync(path.dirname(cacheFile),{recursive:true});
      fs.writeFileSync(cacheFile,JSON.stringify({version:pitboxVersion(),rows:kept}));
    }catch{/* best effort */}
  }
  return kept;
}
// Manifest blobs of a tree's Skill folders: dir -> blob, and every listed path.
function skillListing(root,tree,options){
  const args=['ls-tree','-r','-z','--full-tree',tree,'--','skills/',...REGISTRY_FILES];
  const listing=gitOutput(root,args,options).split('\0').filter(Boolean);
  const dirs=new Set(),manifests=new Map(),paths=[];
  for(const line of listing){
    const tab=line.indexOf('\t'),file=line.slice(tab+1),name=path.posix.basename(file),dir=path.posix.dirname(file);
    paths.push(file);
    if(!LIFECYCLES.includes(file.split('/')[1])||!['skill.yaml','SKILL.md'].includes(name))continue;
    dirs.add(dir);
    if(name==='skill.yaml')manifests.set(dir,line.slice(0,tab).split(' ')[2]);
  }
  return {dirs,manifests,paths};
}
function checkChangedTree(root,scratch,options,pitboxDir,parentTree,tree){
  const parent=parentTree||EMPTY_TREE;
  // One diff gives the changed paths and, for each, its blob before (raw -z: ":mode mode old new status\0path\0").
  const raw=gitOutput(root,['diff-tree','-r','-z','--no-renames',parent,tree],options).split('\0');
  const changed=[],oldBlobs=new Map();
  for(let i=0;i+1<raw.length;i+=2){
    const meta=raw[i].split(' '),file=raw[i+1];
    if(!file)continue;
    changed.push(file);
    oldBlobs.set(file,/^0+$/.test(meta[2])?null:meta[2]);
  }
  const {dirs,manifests,paths}=skillListing(root,tree,options);
  const touched=new Set();
  for(const dir of dirs)if(changed.some(file=>file.startsWith(dir+'/')))touched.add(dir);
  // A changed row may enter the commit only with the Skill files it describes (plan 0.1.1, K1-01): a row whose folder
  // holds no Skill in the candidate is an error naming that folder, so G4 keeps the generated files out and names it.
  const orphans=[];
  if(changed.includes('registry/skills.yaml')){
    for(const dir of changedRegistryPaths(root,parent,tree,options)){
      if(dirs.has(dir))touched.add(dir);else if(dir)orphans.push(`${dir}: registry row without its files in this commit`);
    }
  }
  const prefixes=[...touched].map(dir=>dir+'/');
  const files=paths.filter(file=>REGISTRY_FILES.includes(file)||prefixes.some(prefix=>file.startsWith(prefix)));
  const checkout=checkOut(root,scratch,options,files.map(file=>file+'\0').join('')),records=touched.size?loadWorkspace(checkout):[];
  // registry/harnesses.yaml is judged only when this commit changes it: an error the parent already has there (G3)
  // never blocks; no history command writes that file.
  const harness=changed.includes('registry/harnesses.yaml');
  const errors=[...validateWorkspace(checkout,records,{checkDependencies:false}).errors
    .filter(error=>harness||!/^harnesses unreadable/.test(error)),...orphans];
  const changedManifests=changed.filter(file=>path.posix.basename(file)==='skill.yaml');
  if(changedManifests.length){
    // The parent's manifests: the candidate's, with each changed manifest put back as it was (or removed if new).
    const before=new Map(manifests);
    for(const file of changedManifests){
      const dir=path.posix.dirname(file);
      if(oldBlobs.get(file))before.set(dir,oldBlobs.get(file));else before.delete(dir);
    }
    const loaded=new Map(records.filter(record=>record.manifest?.name&&!record.invalid).map(record=>[record.relDir,record]));
    // One cache lookup (one cat-file at most) for both trees.
    const wanted=new Map([...[...manifests].filter(([dir])=>!loaded.has(dir)),
      ...(parentTree?[...before].map(([dir,blob])=>[`parent:${dir}`,blob]):[])]);
    const cached=manifestRows(root,path.join(pitboxDir,'manifest-rows.json'),wanted,options);
    const rowsOf=(list,known=new Map())=>[...known.values(),...[...list].filter(([dir])=>!known.has(dir)&&cached[list.get(dir)])
      .map(([dir,blob])=>({relDir:dir,manifest:cached[blob]}))];
    const parentKeys=parentTree?relationKeys(rowsOf(before)):new Map();
    errors.push(...[...relationKeys(rowsOf(manifests,loaded))].filter(([key])=>!parentKeys.has(key)).map(([,message])=>message));
  }
  return errors;
}

// G2 compares relation errors by what they are about, not by their text (which depends on order and paths): a
// duplicate by its name and number of Skills, a missing dependency by the Skill's name and the dependency, a cycle by
// its set of names. A move of a Skill inside an inherited error keeps the key; a new Skill in it changes the key.
function relationKeys(rows){
  const keys=new Map(),byName=new Map();
  for(const row of rows)byName.set(row.manifest.name,[...(byName.get(row.manifest.name)||[]),row.relDir]);
  for(const [name,dirs] of byName)if(dirs.length>1)keys.set(`duplicate ${name} ${dirs.length}`,`${dirs.join(', ')}: duplicate ${name}`);
  for(const row of rows){
    for(const dependency of Array.isArray(row.manifest.dependencies)?row.manifest.dependencies:[]){
      if(dependency?.skill&&!dependency.optional&&!byName.has(dependency.skill)){
        keys.set(`${row.manifest.name} requires ${dependency.skill}`,`${row.relDir}: missing required dependency ${dependency.skill}`);
      }
    }
  }
  for(const error of relationErrors(rows).filter(error=>error.startsWith('required dependency cycle: '))){
    const names=[...new Set(error.slice('required dependency cycle: '.length).split(' -> '))].sort();
    keys.set(`cycle ${names.join(' ')}`,error);
  }
  return keys;
}

const PATHSPEC=['--pathspec-from-file=-','--pathspec-file-nul'];
// The candidate tree: HEAD plus the listed paths as they are now, in a separate index; force adds ignored files.
function candidateTree(root,options,head,listed,force=''){
  gitOutput(root,['read-tree',head||'--empty'],options);
  gitOutput(root,['--literal-pathspecs','add','-A',...PATHSPEC],{...options,input:listed});
  if(force)gitOutput(root,['--literal-pathspecs','add','-f',...PATHSPEC],{...options,input:force});
  return gitOutput(root,['write-tree'],options).trim();
}
function checkTree(root,scratch,options,{parentTree,pitboxPath},tree){
  return checkChangedTree(root,scratch,options,path.resolve(root,pitboxPath),parentTree,tree);
}

// The pending record is Pitbox's own file under the Git directory; an empty record means nothing is pending.
const dropPending=file=>{try{if(fs.existsSync(file))fs.writeFileSync(file,'');}catch{/* best effort */}};
// force: files inside recorded Skill folders that a .gitignore names; they are installed with the Skill, so recorded.
function commitScopedTree(root,scratch,ids,listed,message,fallback,force=''){
  const {head,parentTree,pitboxPath}=ids;
  const options={env:{GIT_INDEX_FILE:path.join(scratch,'index')}};
  const tree=candidateTree(root,options,head,listed,force);
  if(head&&tree===parentTree)return null;
  const errors=checkTree(root,scratch,options,ids,tree);
  if(errors.length)throw Object.assign(new Error(`the commit would fail pitbox validate: ${errors[0]}`),{errors});

  const identity=fallback?FALLBACK_IDENTITY:[];
  const commit=gitOutput(root,[...identity,'-c','commit.gpgsign=false','commit-tree',tree,...(head?['-p',head]:[]),
    '-m',message]).trim();
  // Move HEAD only if it still names the validated parent; only then update the selected real index entries, so a run
  // that loses a race on HEAD never touches the user's index. The pending record proves an interrupted index update
  // to the next run (a lock or a crash right after HEAD moved); it is removed once the index is updated.
  const pending=path.join(path.resolve(root,pitboxPath),'index-pending');
  try{
    fs.mkdirSync(path.dirname(pending),{recursive:true});
    fs.writeFileSync(pending,`${commit}\n${listed}${force}`);
  }catch{/* best effort: without it an interruption is named, not repaired */}
  try{gitOutput(root,['update-ref','-m',`commit: ${message}`,'HEAD',commit,head||'0'.repeat(commit.length)]);}
  catch(error){dropPending(pending);throw error;}
  let indexError=null;
  try{
    gitOutput(root,['--literal-pathspecs','reset','-q',tree,...PATHSPEC],{input:listed+force});
    dropPending(pending);
  }catch(error){indexError=error.message;}
  return {commit,indexError};
}

function headIds(root){
  const ids=git(root,['rev-parse','--git-path','pitbox','HEAD','HEAD^{tree}','--symbolic-full-name','HEAD']);
  const [pitboxPath,head='',parentTree='',symbolic='']=ids.ok?ids.stdout.trim().split('\n')
    :[gitOutput(root,['rev-parse','--git-path','pitbox']).trim()];
  return {pitboxPath,head,parentTree,detached:Boolean(head)&&symbolic==='HEAD'};
}
// Would a commit of HEAD plus the listed paths as they are now (plus the ignored files in force) pass pitbox validate?
// Returns {reason} or {files}: every path that commit would change.
function checkScopedTree(root,scratch,ids,listed,force){
  // Previewing a command for the user must never leave their blobs in the workspace object store.
  const objects=path.join(scratch,'objects');
  fs.mkdirSync(objects);
  const main=path.resolve(root,gitOutput(root,['rev-parse','--git-path','objects']).trim());
  const alternates=[JSON.stringify(main),process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES].filter(Boolean).join(path.delimiter);
  const options={env:{GIT_INDEX_FILE:path.join(scratch,'index'),GIT_OBJECT_DIRECTORY:objects,
    GIT_ALTERNATE_OBJECT_DIRECTORIES:alternates}};
  const tree=candidateTree(root,options,ids.head,listed,force);
  if(ids.head&&tree===ids.parentTree)return {reason:'nothing to commit'};
  const reason=checkTree(root,scratch,options,{...ids,pitboxPath:scratch},tree)[0];
  if(reason)return {reason};
  const files=gitOutput(root,['diff-tree','-r','-z','--no-renames','--name-only',ids.parentTree||EMPTY_TREE,tree],options);
  return {files:files.split('\0').filter(Boolean).sort()};
}
const EMPTY_TREE='4b825dc642cb6eb9a060e54bf8d69288fbee4904';
/** {files} (every path the commit would change) when a commit of HEAD plus `scopes` as they are now would pass
 * pitbox validate, else {reason}. */
export function checkCandidate(root,scopes,{force=[]}={}){
  const result=commitWrite(root,scopes,'',{check:{force}});
  return result.status==='valid'?{files:result.files}:{reason:result.reason||result.warning||'nothing to commit'};
}

/**
 * Commits exactly `paths` (workspace-relative or absolute) with `message`. Returns {status, ...}:
 * committed {commit, identity}, skipped {reason} or failed {warning}. Never throws: a commit failure is a warning.
 * Gate: preferences.history.auto_commit is true and the workspace is its own repository top level (force skips the
 * setting, for init). The candidate tree uses a separate index and is validated before HEAD moves.
 */
export function commitWrite(root,paths,message,{force=false,fromStatus=false,check=null,forceAdd=[]}={}){
  try{
    const state=historyState(root);
    if(!state.git||!state.repository||state.inside_larger)return {status:'skipped',reason:state.reason};
    if(!force&&!state.auto_commit)return {status:'skipped',reason:'preferences.history.auto_commit is off.'};
    const rels=[...new Set(paths.map(p=>(path.isAbsolute(p)?path.relative(root,p):p).split(path.sep).join('/')))]
      .filter(rel=>rel&&!rel.startsWith('../')&&rel!=='..');
    if(!rels.length)return {status:'skipped',reason:'nothing to commit'};
    // Only paths Git knows or that exist; ignored ones never enter a commit. Git lists what it knows once.
    let tracked;
    const knows=rel=>{
      tracked??=new Set([...git(root,['ls-files','-z']).stdout.split('\0'),
        ...git(root,['ls-tree','-r','-z','--name-only','HEAD']).stdout.split('\0')].filter(Boolean));
      return tracked.has(rel)||[...tracked].some(file=>file.startsWith(rel+'/'));
    };
    // Paths from git status (fromStatus) are known to Git and never ignored.
    let known=fromStatus?rels:rels.filter(rel=>fs.existsSync(path.join(root,rel))||knows(rel));
    if(!fromStatus){
      const check=git(root,['check-ignore','--stdin','-z','--no-index'],{input:known.join('\0')+'\0'});
      const ignored=new Set(check.stdout.split('\0').filter(Boolean));
      known=known.filter(rel=>!ignored.has(rel));
    }
    if(!known.length)return {status:'skipped',reason:'nothing to commit'};
    const listed=known.join('\0')+'\0';
    const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-history-'));
    const fallback=!check&&!hasIdentity(root),ids=headIds(root);
    let made;
    try{
      // check: validate the candidate only (no commit), for commands Pitbox prints.
      const forced=(check?check.force||[]:forceAdd).map(file=>file+'\0').join('');
      if(check){
        const result=checkScopedTree(root,scratch,ids,listed,forced);
        return result.reason?{status:'invalid',reason:result.reason}:{status:'valid',files:result.files};
      }
      made=commitScopedTree(root,scratch,ids,listed,message,fallback,forced);
    }finally{removePath(scratch,{recursive:true,force:true});}
    if(!made)return {status:'skipped',reason:'nothing to commit'};
    // On a detached HEAD, say whether a rebase is running (the commit then joins the rebased branch).
    const detached=ids.detached?{detached:true,rebase:rebaseRunning(root)}:{};
    return {status:'committed',commit:made.commit,message,identity:fallback?'fallback':'user',...detached,
      ...(made.indexError?{index_error:made.indexError,root,index_paths:[...known,...forceAdd]}:{})};
  }catch(error){
    return {status:'failed',warning:`Pitbox could not commit its change: ${error.message}`,...(error.errors?{errors:error.errors}:{})};
  }
}

/** The warning or note an envelope carries for a commit result, or null. The hint names the real cause. */
export function commitNotice(result){
  if(result?.status==='failed'){
    const cause=result.warning||'';
    const hint=/would fail pitbox validate/.test(cause)
      ?'Pitbox checks only what this commit changes. Run pitbox validate; if it passes, the error sits in files that are '+
        'on disk but not committed: commit them (git status lists them), and the next Pitbox write commits again.'
      :/index\.lock/.test(cause)?'Another Git process holds .git/index.lock. Once no Git command runs, delete that file; '+
        'the next Pitbox write commits again.'
      :/cannot lock ref|but expected/.test(cause)?'Another commit moved HEAD while Pitbox committed. Run git status in the '+
        'workspace to see the files this run changed.'
      :'Run git status in the workspace to see what Git reports about the files this run changed.';
    return {type:'commit-failed',message:`${cause} The applied change stays uncommitted.`,hint};
  }
  if(result?.status==='committed'&&result.index_error){
    const specs=[...new Set(result.index_paths.map(file=>folderOf(file)||file))].sort();
    const command=scopedCommand(result.root,'status',specs);
    return {type:'commit-index-stale',
      message:`Committed as ${result.commit.slice(0,12)}, but Pitbox could not update the Git index for its `+
        `${result.index_paths.length} path(s): ${result.index_error}`,
      hint:'Run git status to inspect the index. The next Pitbox write repairs its entries and keeps changes you staged meanwhile.',
      paths:result.index_paths,commands:command?[command]:[]};
  }
  if(result?.status==='committed'&&result.identity==='fallback')return {type:'git-identity-fallback',
    message:'Committed with a local fallback identity (Pitbox <pitbox@localhost.invalid>) because Git has no user.name or user.email.',
    hint:SET_IDENTITY};
  return null;
}

/** The note for a commit made on a detached HEAD, or null. */
export function detachedNotice(result){
  if(result?.status!=='committed'||!result.detached)return null;
  return result.rebase?{type:'history-detached-head',
    message:`Committed as ${result.commit.slice(0,12)} while a rebase is in progress.`,
    hint:'The commit becomes part of the rebased branch when you continue the rebase and is '+
      'dropped if you abort it.'}
    :{type:'history-detached-head',message:`Committed as ${result.commit.slice(0,12)} on a detached HEAD: the commit is on no branch.`,
      hint:'Create a branch at this commit to keep it.'};
}
function rebaseRunning(root){
  const where=git(root,['rev-parse','--git-path','rebase-merge','--git-path','rebase-apply']).stdout.trim().split('\n');
  return where.some(file=>file&&fs.existsSync(path.resolve(root,file)));
}

// Git blob id of raw bytes, the way HEAD stores a file that was committed without line-ending filters.
const blobId=(bytes,algorithm='sha1')=>createHash(algorithm).update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
function matchesIndexBlob(file,mode,id){
  try{
    const stat=fs.lstatSync(file);
    const bytes=mode==='120000'&&stat.isSymbolicLink()?fs.readlinkSync(file,{encoding:'buffer'})
      :stat.isFile()?fs.readFileSync(file):null;
    return bytes!==null&&blobId(bytes,id.length===64?'sha256':'sha1')===id;
  }catch{return false;}
}

/**
 * The commit that holds `dir` byte for byte (checked without Git's line-ending filters), or null.
 * Used only for a sentence; the restore step of a delete is always a verified backup.
 */
export function committedCopy(root,dir){
  const state=historyState(root);
  if(!state.repository||state.inside_larger)return null;
  const rel=path.relative(root,dir).split(path.sep).join('/');
  if(!rel||rel.startsWith('..'))return null;
  const tree=git(root,['--literal-pathspecs','ls-tree','-r','-z','HEAD','--',rel]);
  if(!tree.ok)return null;
  const committed=new Map(tree.stdout.split('\0').filter(Boolean).map(line=>{
    const [meta,file]=line.split('\t');
    return [file,meta.split(' ')[2]];
  }));
  if(!committed.size)return null;
  const present=new Map();
  const walk=abs=>{
    for(const entry of fs.readdirSync(abs,{withFileTypes:true})){
      const child=path.join(abs,entry.name);
      if(entry.isDirectory())walk(child);
      else if(entry.isFile())present.set(path.relative(root,child).split(path.sep).join('/'),blobId(fs.readFileSync(child)));
      else present.set(path.relative(root,child),'link');
    }
  };
  try{walk(dir);}catch{return null;}
  if(present.size!==committed.size)return null;
  for(const [file,id] of present)if(committed.get(file)!==id)return null;
  return git(root,['rev-parse','HEAD']).stdout.trim()||null;
}

// ---- One commit per write command (AC-A2) ----
// The router arms a session for a listed command; its before-snapshot is taken when this process takes the workspace
// write lock (concurrency.mjs calls historyLockTaken), so a run that never held the lock commits nothing. The shared
// write helpers record every path they write, move or delete (recordWrite), file by file with the state they left:
// the bytes' digest, or absent. A commit holds exactly the changed paths whose current state is still the recorded
// one. Nothing a command merely reports widens it, and a file the user saves later stays out; a Skill folder with such
// a file stays out as a whole, so HEAD never holds a Skill version that never existed. Changed paths outside the scope
// are named as left out.
// A commit holds only bytes Pitbox wrote on paths that were clean before the run: when a path the run writes, moves,
// replaces or deletes (or a file inside such a folder) was not clean in the before-snapshot, the run makes no commit
// and leaves the real index alone (plan 0.1.1, own changes). A generated file the user staged is left out instead.
const fresh=()=>({root:null,label:null,before:null,written:new Map(),deleted:new Set(),touched:new Set(),moves:[],repaired:null,
  ignoredBefore:new Set()});
const session=fresh();
const projections=new Set(['registry/skills.yaml','REPO_MAP.md']);
const isSkillPath=file=>file.startsWith('skills/');
// A file inside a Skill folder (skills/<lifecycle>/<category>/<skill>/...); an operating-system file next to Skill
// folders is never a Skill change.
const isSkillFile=file=>/^skills\/[^/]+\/[^/]+\/[^/]+\/./.test(file);
const folderOf=file=>(file+'/').match(/^skills\/[^/]+\/[^/]+\/[^/]+(?=\/)/)?.[0]||null;
export function armHistory(root,label){Object.assign(session,fresh(),{root,label});}
export function historyArmed(){return Boolean(session.label);}
export function historyLockTaken(lockFile){
  if(!session.label||session.before!==null||path.basename(lockFile)!=='ui-actions.lock')return;
  if(!same(path.resolve(lockFile,'..','..','..'),session.root))return;
  // Git is asked only once the run writes: a command refused before its lock never runs Git.
  const state=historyState(session.root);
  if(!state.repository||state.inside_larger){Object.assign(session,fresh());return;}
  session.repaired=repairInterruptedCommit(session.root);
  session.before=workspaceSnapshot(session.root)||false;
}
// The Git directory of a workspace that is its own repository top level (.git is a folder, or a file naming it).
function gitDirOf(root){
  const dotGit=path.join(root,'.git');
  try{
    if(fs.statSync(dotGit).isDirectory())return dotGit;
    const named=fs.readFileSync(dotGit,'utf8').match(/^gitdir:\s*(.+)$/m)?.[1]?.trim();
    return named?path.resolve(root,named):dotGit;
  }catch{return dotGit;}
}
const entryMap=lines=>new Map(lines.map(line=>{
  const tab=line.indexOf('\t'),[mode,a,b]=line.slice(0,tab).split(' ');
  return [line.slice(tab+1),`${mode} ${/^[0-9a-f]{40,64}$/.test(a)?a:b}`];
}));
// Pitbox's own leftover, proven by its pending record: HEAD is the commit the record names, and its index update did
// not happen (a lock or a crash right after HEAD moved). Only entries that still equal the parent commit, path by path,
// are brought in line with HEAD; anything else is the user's and stays. Nothing happens during a Git operation.
// Paths never travel as arguments (a long commit exceeds the command-line limit): Git lists everything, Pitbox filters.
// When Pitbox cannot prove an entry is its own, it changes nothing and names the paths.
function repairInterruptedCommit(root){
  const file=path.join(gitDirOf(root),'pitbox','index-pending'),text=readText(file);
  if(!text)return null;
  const nl=text.indexOf('\n'),commit=text.slice(0,nl),paths=text.slice(nl+1).split('\0').filter(Boolean);
  try{
    if(operationInProgress(root))return null;
    if(gitOutput(root,['rev-parse','HEAD']).trim()!==commit||!paths.length){dropPending(file);return null;}
    const want=new Set(paths);
    const only=lines=>lines.split('\0').filter(Boolean).filter(line=>want.has(line.slice(line.indexOf('\t')+1)));
    const index=entryMap(only(gitOutput(root,['ls-files','-s','-z'])));
    const parent=entryMap(only(gitOutput(root,['ls-tree','-r','-z','HEAD^'])));
    const now=entryMap(only(gitOutput(root,['ls-tree','-r','-z','HEAD'])));
    // Pitbox's leftover: the commit changed the path, and the index still holds the state before it.
    const leftover=paths.filter(rel=>now.get(rel)!==parent.get(rel)&&index.get(rel)===parent.get(rel));
    const kept=paths.filter(rel=>now.get(rel)!==parent.get(rel)&&index.get(rel)!==parent.get(rel)&&index.get(rel)!==now.get(rel));
    if(leftover.length)gitOutput(root,['--literal-pathspecs','reset','-q','HEAD',...PATHSPEC],{input:leftover.join('\0')+'\0'});
    dropPending(file);
    return leftover.length||kept.length?{commit,paths:leftover,kept}:null;
  }catch(error){return {commit,paths:[],kept:[],failed:error.message};}
}
const digestOf=file=>{try{return createHash('sha256').update(fs.readFileSync(file)).digest('hex');}catch{return 'absent';}};
function relOf(root,p){
  const rel=path.relative(root,path.resolve(root,p)).split(path.sep).join('/');
  return rel&&!rel.startsWith('../')&&rel!=='..'&&!path.isAbsolute(rel)?rel:null;
}
function walkFiles(abs,rel,visit){
  let st;try{st=fs.lstatSync(abs);}catch{return;}
  if(st.isDirectory()&&!st.isSymbolicLink()){
    for(const name of fs.readdirSync(abs))walkFiles(path.join(abs,name),`${rel}/${name}`,visit);
  }else visit(abs,rel);
}
/**
 * The one recording function of the shared write helpers. root: the workspace (null means the armed session's);
 * target: the written, moved or deleted path; kind: 'write' (record what is there now, file by file), 'delete' (the
 * path and everything below it is gone), or 'move' with from (the files now at target were at from: target is
 * recorded as written, from as deleted). Does nothing when no run holds the lock or the path lies outside the
 * workspace; never throws.
 */
export function recordWrite(root,target,kind='write',from){
  try{
    if(!session.before||(root&&!same(root,session.root)))return;
    const base=session.root;
    const rel=relOf(base,target),fromRel=kind==='move'&&from?relOf(base,from):null;
    for(const scope of [rel,fromRel])if(scope)session.touched.add(scope);
    if(rel&&fromRel)session.moves.push([fromRel,rel]);
    if(kind==='delete'){if(rel)session.deleted.add(rel);return;}
    walkFiles(path.resolve(base,target),rel||'',(abs,sub)=>{
      if(rel)session.written.set(sub,digestOf(abs));
      if(fromRel)session.written.set(fromRel+sub.slice(rel?rel.length:0),'absent');
    });
    if(!rel&&fromRel)session.deleted.add(fromRel);
  }catch{/* recording never breaks a write */}
}

const gitList=(root,args,input)=>git(root,args,{input}).stdout.split('\0').filter(Boolean);
// The run's folders and files as pathspecs for the printed commands: outermost first, only Skill folders that exist on
// disk or in Git (a scratch folder the run removed is gone). Asked only when a notice needs pathspecs.
function runScopes(root,touched){
  const list=[...touched].filter(scope=>isSkillPath(scope)).map(scope=>folderOf(scope)||scope).sort();
  const top=[...new Set(list)].filter(scope=>!list.some(other=>scope.startsWith(other+'/')));
  const gone=top.filter(scope=>!fs.existsSync(path.join(root,...scope.split('/'))));
  if(!gone.length)return top;
  const known=gitList(root,['ls-files','-z','--cached','--with-tree=HEAD']);
  return top.filter(scope=>!gone.includes(scope)||known.some(file=>file.startsWith(scope+'/')));
}
const existing=(root,folders)=>[...new Set(folders.filter(Boolean))].filter(dir=>fs.existsSync(path.join(root,...dir.split('/'))));
// Installed Skill files that a .gitignore (the workspace's, the Skill's own or a global one) names, in these folders,
// from the ignored paths of a snapshot (a folder ignored as a whole is listed with a trailing / and walked).
function ignoredSkillFiles(root,folders,ignored){
  const found=[];
  for(const entry of ignored){
    const dir=folderOf(entry);
    if(!dir||!folders.includes(dir))continue;
    if(entry.endsWith('/'))walkFiles(path.join(root,...entry.slice(0,-1).split('/')),entry.slice(0,-1),(_abs,rel)=>found.push(rel));
    else found.push(entry);
  }
  // The manifest is not installed but belongs to the Skill's versioned files.
  const versioned=file=>{const inner=file.slice(folderOf(file).length+1);return inner==='skill.yaml'||isInstalledFile(inner);};
  return [...new Set(found)].filter(versioned).sort();
}
// Files that look like environment files with values (not the usual example names), in these folders.
const ENV_FILE=/^\.env(\..+)?$/,ENV_EXAMPLE=/^\.env\.(example|sample|template)$/i;
function envFiles(root,folders){
  const found=[];
  for(const dir of folders){
    let names=[];
    try{names=fs.readdirSync(path.join(root,...dir.split('/')),{recursive:true});}catch{/* gone */}
    for(const name of names.map(String)){
      const base=path.basename(name),rel=`${dir}/${name.split(path.sep).join('/')}`;
      if(ENV_FILE.test(base)&&!ENV_EXAMPLE.test(base)&&isInstalledFile(rel.slice(dir.length+1)))found.push(rel);
    }
  }
  return found.sort();
}

/**
 * Ends the session. Returns null when the run never held the lock, else {root, label, paths (eligible for the
 * commit), force (recorded Skill files a .gitignore names: added with -f), left_out, withheld (generated files kept
 * out), own (paths that were not clean before the run, at their current place: no commit), ownIgnored (those of them
 * Git ignores), scopes() (the run's pathspecs, with foreign and foreignFiles: other Skill folders with uncommitted
 * changes), partial (Skill folders kept out as a whole), staged (generated files the user staged), env (environment
 * files in the run's Skill folders), repaired (an interrupted earlier commit Pitbox finished)}.
 */
export function finishHistorySession(){
  const {root,label,before,written,deleted,touched,moves,repaired}=session;
  // Not yet holding the lock (a preview receipt before a terminal confirmation): keep the session armed.
  if(!label||before===null)return null;
  Object.assign(session,fresh());
  if(!before)throw new Error('Git could not inspect the workspace before the write.');
  // Follow any flags already present before the write. A manual recovery candidate checks the current flags anew.
  const after=workspaceSnapshot(root,{readMarked:before.marked.size>0});
  if(!after)throw new Error('Git could not inspect the workspace after the write.');
  // Git reports paths with the index's case, the run records the file system's: compare by the file system's rule.
  const fold=['win32','darwin'].includes(process.platform)?file=>file.toLowerCase():file=>file;
  const recorded=new Map([...written].map(([file,digest])=>[fold(file),{file,digest}]));
  const within=(file,dirs)=>{const key=fold(file);return dirs.some(dir=>key===fold(dir)||key.startsWith(fold(dir)+'/'));};
  const touchedList=[...touched];
  const touchedFolders=[...new Set(touchedList.map(folderOf).filter(Boolean))];
  const dirty=[...before.keys()].filter(file=>recorded.has(fold(file))||within(file,touchedList)).sort();
  // A generated file differs from HEAD only in the worktree after an earlier run left it out: that is Pitbox's own
  // write, so it may be committed. One the user staged (index column set) stays out with its index entry.
  const staged=dirty.filter(file=>projections.has(file)&&written.has(file)&&!/^[ ?]/.test(before.get(file)));
  const generated=[...projections].filter(file=>written.has(file)&&!staged.includes(file));
  const folders=existing(root,touchedList.map(folderOf));
  // An ignored installed file this run wrote is recorded (added with -f). One that was there before the run (at its
  // place before the run's moves) or that the run did not write is the user's.
  const ignoredBefore=before.ignored||new Set(),afterIgnored=after.ignored||new Set();
  const ignored=ignoredSkillFiles(root,folders,afterIgnored);
  const origin=file=>{
    let was=file;
    for(const [from,to] of [...moves].reverse())if(within(was,[to]))was=from+was.slice(to.length);
    return was;
  };
  const wasIgnored=file=>[file,origin(file)]
    .some(rel=>ignoredBefore.has(rel)||[...ignoredBefore].some(dir=>dir.endsWith('/')&&rel.startsWith(dir)));
  const mine=file=>recorded.get(fold(file))?.digest===digestOf(path.join(root,...file.split('/')))&&!wasIgnored(file);
  const force=ignored.filter(mine),ownIgnored=ignored.filter(file=>!mine(file));
  const foreignChanges=dirs=>{
    const ignoredFolders=existing(root,[...afterIgnored].map(folderOf)).filter(dir=>!within(dir,dirs)&&isSkillFolder(root,dir));
    return [...new Set([...after.keys(),...ignoredSkillFiles(root,ignoredFolders,afterIgnored)])]
      .filter(file=>isSkillFile(file)&&!within(file,dirs)).sort();
  };
  // The pathspecs of the run and the other Skill folders with uncommitted changes, asked for only by a notice.
  let scopeCache;
  const scopes=()=>scopeCache??=(()=>{
    const list=runScopes(root,touched);
    const foreignFiles=foreignChanges(list);
    return {list,foreignFiles,foreign:[...new Set(foreignFiles.map(folderOf))].sort()};
  })();
  // Files on disk but not in history in these Skill folders: changed or untracked rows, and ignored installed files.
  const gaps=dirs=>[...new Set([...[...after.keys()].filter(file=>within(file,dirs)),
    ...ignoredSkillFiles(root,existing(root,dirs),afterIgnored)])].sort();
  const base={root,label,paths:[],force,left_out:[],withheld:[],own:[],ownIgnored,scopes,gaps,afterIgnored,generated,
    foreign:[],foreignFiles:[],partial:[],staged,env:envFiles(root,folders),repaired};
  // Name each file where it is now: follow the run's moves.
  const place=file=>{
    let now=file;
    for(const [from,to] of moves)if(within(now,[from]))now=to+now.slice(from.length);
    return fs.existsSync(path.join(root,...now.split('/')))?now:file;
  };
  // A file the user kept out of Git before the run, in a Skill folder the run touched, stays the user's own state:
  // also when the run moved it where no rule ignores it any more, or deleted it (then it is in the backup).
  const keptOut=[...ignoredBefore].map(entry=>entry.replace(/\/$/,'')).filter(entry=>folderOf(entry)&&within(entry,touchedFolders))
    .map(place);
  const hidden=dirty.filter(file=>before.hidden.has(file)&&!staged.includes(file));
  const own=[...dirty.filter(file=>!projections.has(file)),...hidden,...keptOut];
  if(own.length||ownIgnored.length){
    const present=keptOut.filter(file=>fs.existsSync(path.join(root,...file.split('/'))));
    return {...base,own:[...new Set([...own.map(place),...ownIgnored])].sort(),
      hidden:hidden.map(file=>`${place(file)} (${before.hidden.get(file)})`),
      ownIgnored:[...new Set([...ownIgnored,...present])].sort()};
  }
  const changed=changedPaths(before,after),paths=[],left=[];
  for(const file of changed){
    const now=digestOf(path.join(root,...file.split('/'))),entry=recorded.get(fold(file));
    // A recorded path with another case (a case-only rename) is not what Git will store: left out.
    const ok=entry?entry.file===file&&entry.digest===now
      :now==='absent'&&[...deleted].some(dir=>within(file,[dir]));
    (ok?paths:left).push(file);
  }
  // A Skill folder with a changed file this run did not write stays out as a whole.
  const partial=[...new Set(left.map(folderOf).filter(dir=>dir&&paths.some(file=>folderOf(file)===dir)))].sort();
  const kept=paths.filter(file=>!partial.includes(folderOf(file)));
  left.push(...paths.filter(file=>partial.includes(folderOf(file))));
  // Any other changed Skill file (also an untracked one next to the run's own files) keeps the generated files out.
  const others=foreignChanges([...kept.filter(isSkillPath),...force]);
  const keepProjections=kept.some(isSkillPath)&&!others.length;
  const withheld=kept.filter(file=>projections.has(file)&&(!keepProjections||staged.includes(file)));
  return {...base,paths:kept.filter(file=>!withheld.includes(file)),force:force.filter(file=>!partial.includes(folderOf(file))),
    left_out:[...new Set([...left,...withheld])].sort(),withheld,foreign:[...new Set(others.map(folderOf))].sort(),
    foreignFiles:others,partial};
}

/**
 * G4: the commit failed only because a generated file's rows need bytes of Skills outside this run that are not in the
 * history. Returns the scope without the generated files (to commit the run's own paths) and those Skills named as
 * left out, or null when the failure lies in the run's own Skills.
 */
export function withoutConflictingRows(scope,result){
  const rows=scope.paths.filter(file=>projections.has(file));
  if(result?.status!=='failed'||!result.errors?.length||!rows.length)return null;
  const runFolders=scope.paths.map(folderOf).filter(Boolean);
  const named=result.errors.map(error=>String(error).match(/^(skills\/[^:\s]+):/)?.[1]).map(dir=>dir&&folderOf(dir+'/x'));
  if(named.some(dir=>!dir||runFolders.includes(dir)))return null;
  const foreign=[...new Set(named)].sort();
  return {...scope,paths:scope.paths.filter(file=>!projections.has(file)),withheld:[...scope.withheld,...rows],
    left_out:[...new Set([...scope.left_out,...rows])].sort(),foreign,foreignFiles:scope.gaps(foreign),conflict:true};
}

// Double quotes keep a path with spaces or non-ASCII characters one argument in PowerShell, cmd.exe and Git Bash;
// a value those shells would still expand gets no printed command.
const shellQuoted=value=>/["“”$`%!\\\r\n]/.test(value)?null:`"${value}"`;
const listed=files=>files.map(file=>file.replace(/\r/g,'\\r').replace(/\n/g,'\\n')).join(', ');
// No printed command is longer than this: cmd.exe refuses longer lines (plan 0.1.1).
const MAX_COMMAND=2000;
const literalPath=file=>!/^[:-]/.test(file)&&!/[*?]/.test(file)&&!file.includes('[');
// One git command in the workspace limited to `paths` (no `--`: Windows PowerShell may drop it), or null when a value
// cannot be quoted for every shell or the line would be too long.
function scopedCommand(root,verb,paths,extra=''){
  if(verb!=='show'&&!paths.every(literalPath))return null;
  const dir=shellQuoted(root.split(path.sep).join('/')),specs=paths.map(shellQuoted);
  if(!dir||!paths.length||specs.includes(null))return null;
  const command=`git -C ${dir} ${verb}${extra} ${specs.join(' ')}`;
  return command.length<=MAX_COMMAND?command:null;
}
// Why scopedCommand printed nothing, in words.
const quotable=(root,values)=>[root.split(path.sep).join('/'),...values].every(value=>shellQuoted(value)!==null);
const NO_COMMANDS='The workspace path or a file name cannot be passed literally in every shell, so no command is printed: '+
  'run git status in the workspace folder to inspect the named paths.';
const TOO_LONG=`The commands would be longer than ${MAX_COMMAND} characters, too long for the shell, so none is printed: `+
  'run git status in the workspace folder to inspect the named paths.';
const MAX_FILES=30;
// A merge, rebase, cherry-pick, revert or bisect in progress (the marker files, or unmerged entries).
function operationInProgress(root){
  const marks=['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','BISECT_LOG','rebase-merge','rebase-apply'];
  const where=gitOutput(root,['rev-parse',...marks.flatMap(mark=>['--git-path',mark])]).trim().split('\n');
  return where.some(file=>file&&fs.existsSync(path.resolve(root,file)))||gitOutput(root,['ls-files','-z','-u']).length>0;
}
// An operation in progress or a detached HEAD: the reason, or null.
function gitOperation(root){
  if(operationInProgress(root))return 'A merge, rebase, cherry-pick, revert or bisect is in progress, so Pitbox prints no '+
    'command that changes the Git index. Finish or abort it first; the next Pitbox write prints the commands again.';
  if(!git(root,['symbolic-ref','-q','HEAD']).ok)return 'HEAD is detached, so Pitbox prints no command that changes the '+
    'Git index. Switch to a branch first; the next Pitbox write prints the commands again.';
  return null;
}
const inScopes=(file,dirs)=>dirs.some(dir=>file===dir||file.startsWith(dir+'/'));
const stagedIn=(root,paths)=>paths.length?gitOutput(root,['diff','--cached','--no-renames','-z','--name-only'])
  .split('\0').filter(file=>file&&inScopes(file,paths)):[];
/**
 * The step for the user. Index-changing commands only in the safe case: no Git operation in progress, HEAD on a branch,
 * nothing staged in the paths, an identity configured, a commit that passes the gate and changes at most 30 files, all of them named
 * (commits), every command at most 2,000 characters. Otherwise only a read-only git status, and the reason in words.
 * needIgnored: installed files a .gitignore names that the commit needs; they get git add -f.
 */
function resume(scope,{list:scopes,foreign,foreignFiles},subject,needIgnored=[]){
  const {root,generated}=scope;
  const list=foreign.length?scopes:[...scopes,...generated];
  const status=scopedCommand(root,'status',list);
  const foreignStatus=scopedCommand(root,'status --ignored=matching',foreign);
  const foreignNote=foreign.length?` The generated files stay out while other Skill folders have uncommitted changes: `+
    `${listed(foreignFiles)}.`:'';
  const inspect=[status,foreignStatus].filter(Boolean);
  const blocked=(hint,note='')=>({commands:inspect,commits:[],note:note+foreignNote,
    hint:status||!scopes.length?hint:`${hint} ${quotable(root,scopes)&&scopes.every(literalPath)?TOO_LONG:NO_COMMANDS}`});
  const operation=gitOperation(root);
  if(operation)return blocked(operation);
  if(!hasIdentity(root))return blocked(`Git needs both user.name and user.email for this workspace. ${SET_IDENTITY} `+
    'The commands appear on the next run that touches these Skills once your identity is set.');
  const stagedFiles=stagedIn(root,list);
  if(stagedFiles.length)return blocked('Review and keep the staged versions before settling these paths. The next Pitbox write '+
    'that touches these folders checks them again.',` These files have staged changes: ${listed(stagedFiles)}.`);
  const flags=markedIndex(root);
  const marked=[...flags].filter(([file])=>inScopes(file,list)).map(([file,{flags}])=>`${file} (${flags})`);
  if(marked.length)return blocked('Inspect the named files and clear the listed index flags when ready to stage their changes.',
    ` These Git index entries carry flags that can hide edits: ${listed(marked)}.`);
  const ignored=ignoredSkillFiles(root,existing(root,list.map(folderOf)),scope.afterIgnored);
  const forcedFiles=[...new Set([...needIgnored,...ignored])]
    .filter(file=>inScopes(file,list)).sort();
  const check=checkCandidate(root,list,{force:forcedFiles});
  if(check.reason)return blocked(`Committing these files now would not pass Pitbox's check (${check.reason}), so Pitbox prints `+
    'no command that changes the Git index. Review the changes with git status. The next Pitbox write checks them again.');
  if(check.files.length>MAX_FILES)return blocked(`A commit of these folders would change more than ${MAX_FILES} files, too `+
    'many to name here, so Pitbox prints no command that changes the Git index. Review them with git status.');
  const forcedChanges=check.files.filter(file=>forcedFiles.includes(file));
  const plain=check.files.filter(file=>!forcedFiles.includes(file));
  const add=plain.length?scopedCommand(root,'add',plain,' -A'):'';
  const commit=scopedCommand(root,'commit',check.files,` -m ${shellQuoted(subject)}`);
  const forced=forcedChanges.length?scopedCommand(root,'add',forcedChanges,' -f'):'';
  if(add===null||!commit||forced===null||!status||!shellQuoted(subject)){
    return blocked(quotable(root,[...list,...check.files,subject])&&check.files.every(literalPath)?TOO_LONG:NO_COMMANDS);
  }
  const ignoredNote=forcedChanges.length?` A .gitignore names ${listed(forcedChanges)}; the commands add it with -f, because `+
    'Pitbox installs every file of a Skill.':'';
  return {commands:[...inspect,...(add?[add]:[]),...(forced?[forced]:[]),commit],commits:check.files,
    note:`${foreignNote} The commands commit exactly these files: ${listed(check.files)}.${ignoredNote}`,hint:''};
}
const PRIVATE='To keep a listed file out of the history, do not run them: move the file out of the workspace instead; the next '+
  'Pitbox write that touches this Skill prints the commands again.';

/**
 * The warning of a run that made no commit (history-not-committed), or null: the run touched files that were not
 * clean before it. Commands commit only the named files, and only in the safe case.
 */
export function notCommittedNotice(scope,subject){
  const {root,own,ownIgnored,force,hidden}=scope;
  if(!own.length)return null;
  const scopes=scope.scopes();
  const status=scopedCommand(root,'status',scopes.list);
  const readOnly=(hint,note='')=>{
    const foreign=scopedCommand(root,'status --ignored=matching',scopes.foreign);
    if(scopes.foreign.length)note+=` Other Skill folders have uncommitted changes: ${listed(scopes.foreignFiles)}.`;
    return {commands:[status,foreign].filter(Boolean),commits:[],note,hint};
  };
  const step=hidden?.length
    ?readOnly('Inspect the named files and clear the listed index flags when you are ready for Git to see the edits.',
      ` Git status can hide edits on these index entries: ${listed(hidden)}.`)
    :scope.staged.length?readOnly('Review the staged generated files before settling the named Skill changes.')
      :resume(scope,scopes,`${subject} with own changes`,[...new Set([...ownIgnored,...force])].sort());
  return {type:'history-not-committed',
    message:'The change is applied, but nothing was committed to the workspace history: these files had uncommitted '+
      `changes before this run (yours, or from an earlier Pitbox run that was not committed): ${listed(own)}.${step.note}`,
    hint:step.commits.length?'The commands commit only the files named here; your other changes stay uncommitted, and the '+
      `next Pitbox write commits again. ${PRIVATE}`:step.hint,
    paths:own,commits:step.commits,commands:step.commands};
}

const stagedProjectionHint='The file on disk has already been rewritten by this run. Your staged version now exists only in the Git '+
  'index. Pitbox leaves it there and skips recording this generated file until you deal with the staged version. Use the diff '+
  'to inspect the staged change. The show command prints the staged version; redirect it into a file to keep it.';
function stagedProjectionCommands(root,files){
  return files.flatMap(file=>[scopedCommand(root,'diff --cached --',[file]),scopedCommand(root,'show',[`:${file}`])]).filter(Boolean);
}

/** The note for a run that left changed paths out (history-left-out), or null. */
export function leftOutNotice(scope){
  const {left_out:left,foreign,foreignFiles,partial,staged,withheld}=scope;
  if(!left.length)return null;
  const start=scope.own.length?'Generated files withheld from history':'Left out of the history commit';
  const parts=[`${start}: ${listed(left)}.`];
  if(partial.length)parts.push('These Skill folders stay out as a whole, because a file in them is not the one this run '+
    `wrote (changed outside the run, or renamed only in letter case): ${listed(partial)}.`);
  if(foreign.length&&withheld.length){
    const files=listed(foreignFiles.length?foreignFiles:foreign);
    parts.push(scope.conflict?`The registry rows of these Skill folders need files that are on disk but not in the history: `+
      `${files}.`:`Skill folders with uncommitted changes keep the generated files out: ${files}.`);
  }
  if(staged.length)parts.push(`Your staged change of ${listed(staged)} is why it is left out.`);
  const list=[...new Set([...foreign,...partial])].sort();
  const status=scopedCommand(scope.root,'status --ignored=matching',list);
  const inspections=stagedProjectionCommands(scope.root,staged);
  return {type:'history-left-out',message:parts.join(' '),
    hint:staged.length?stagedProjectionHint:'Inspect the named changes with git status. If other Skills held up the registry, '+
      'the next Pitbox write records it once you have settled their changes.',
    paths:[...new Set([...left,...foreignFiles])].sort(),commits:[],commands:[...(status?[status]:[]),...inspections]};
}

/** The warning for environment files in the Skill folders this run recorded, or null. */
export function envNotice(scope){
  return envWarning(scope.env,'Pitbox installs them into agent folders with the Skill and records them in the workspace '+
    'history.','Pitbox never pushes the history.');
}
/**
 * The same warning for a command that copies Skill folders (absolute paths) into agent or project folders without a
 * history record (sync, sync-all, project install), or null. Nothing changes in what is copied.
 */
export function installEnvWarning(root,dirs){
  const folders=dirs.map(dir=>path.relative(root,dir).split(path.sep).join('/')).filter(dir=>dir&&!dir.startsWith('..'));
  return envWarning(envFiles(root,[...new Set(folders)]),'This command copies them into agent or project folders with the '+
    'Skill.','');
}
function envWarning(paths,does,tail){
  return paths.length?{type:'skill-env-file',
    message:`These Skill files look like environment files and may hold secrets: ${listed(paths)}. ${does}`,
    hint:`Keep secrets out of Skill folders: ship an example file such as .env.example instead.${tail?' '+tail:''}`,paths}:null;
}

/** The note for an interrupted earlier commit that this run finished, or null. */
export function repairNotice(scope){
  const repaired=scope.repaired;
  if(!repaired)return null;
  if(repaired.failed)return {type:'history-index-repaired',
    message:`Pitbox could not check its interrupted commit ${repaired.commit.slice(0,12)} (${repaired.failed}); it changed no `+
      'entry of the Git index. The next Pitbox write tries again.',paths:[]};
  const kept=repaired.kept.length?` These entries stay as they are, because they hold a version staged after that commit: `+
    `${listed(repaired.kept)}.`:'';
  return {type:'history-index-repaired',
    message:`Pitbox finished its interrupted commit ${repaired.commit.slice(0,12)}: the Git index now matches it for `+
      `${repaired.paths.length} path(s).${kept}`,paths:repaired.paths,kept:repaired.kept};
}

const isSkillFolder=(root,dir)=>fs.existsSync(path.join(root,...dir.split('/'),'SKILL.md'));
/**
 * The history checks of `pitbox doctor` (plan 0.1.1); no other command runs them. Returns [] when the workspace is not
 * its own repository or has no commit, else rows {id, status, message, hint, paths?, commands?}:
 * - skill-files-ignored: installed Skill files (and skill.yaml) that a .gitignore names and that Git does not hold.
 * - last-commit: a checkout of HEAD, made with a scratch index into a scratch folder, does not pass validate.
 *   The step names files on disk that are missing from the history and offers a status check for those paths.
 */
export function doctorHistoryChecks(root){
  const state=historyState(root);
  if(!state.repository||state.inside_larger)return [];
  const head=git(root,['rev-parse','-q','--verify','HEAD^{commit}']);
  const snapshot=head.ok?workspaceSnapshot(root):null;
  if(!snapshot)return [];
  const rows=[],ignored=snapshot.ignored;
  const ignoredFolders=existing(root,[...ignored].map(folderOf)).filter(dir=>isSkillFolder(root,dir));
  const ignoredFiles=ignoredSkillFiles(root,ignoredFolders,ignored);
  rows.push(ignoredFiles.length?{id:'skill-files-ignored',status:'warn',paths:ignoredFiles,
    message:`${ignoredFiles.length} Skill file(s) that a .gitignore names are not in the workspace history: `+
      `${ignoredFiles.slice(0,5).join(', ')}${ignoredFiles.length>5?` and ${ignoredFiles.length-5} more`:''}`,
    hint:'Pitbox installs these files with the Skill. The next Pitbox write that touches the Skill records them, '+
      'or names them with the step to record them; no .gitignore change is needed.'}
    :{id:'skill-files-ignored',status:'pass',message:'Every installed Skill file is versionable',
      hint:'The next write that touches the Skill records its files covered by a .gitignore.'});
  const errors=lastCommitErrors(root,head.stdout.trim());
  if(!errors.length){
    rows.push({id:'last-commit',status:'pass',message:'The last commit passes validate',
      hint:'pitbox validate judges the files on disk; this check judges the last commit.'});
    return rows;
  }
  const folders=[...new Set(errors.map(error=>String(error).match(/^(skills\/[^:\s]+):/)?.[1]).filter(Boolean)
    .map(dir=>folderOf(dir+'/x')).filter(Boolean))].sort();
  const harness=errors.some(error=>/^harnesses unreadable/.test(error));
  const gaps=[...new Set([...[...snapshot.keys()].filter(file=>folders.some(dir=>file.startsWith(dir+'/'))),
    ...ignoredSkillFiles(root,existing(root,folders),ignored)])].sort();
  const disk=[...gaps,...(harness?['registry/harnesses.yaml']:[])];
  const live=existing(root,folders);
  const status=gaps.length?scopedCommand(root,'status --ignored=matching',live):null;
  const first=errors.slice(0,3).join('; ')+(errors.length>3?`; and ${errors.length-3} more`:'');
  const where=disk.length?` Files on disk that the last commit does not hold: ${listed(disk.slice(0,20))}`+
    `${disk.length>20?` and ${disk.length-20} more`:''}.`:'';
  const harnessStep=harness?' Repair registry/harnesses.yaml and commit it with git.':'';
  rows.push({id:'last-commit',status:'warn',message:`The last commit does not pass validate: ${first}.${where}`,
    hint:(gaps.length?'Review the files named here with git status.':'The files on disk of these Skills equal the '+
        'last commit, so they carry the same error: fix it there (pitbox validate shows it); the next Pitbox write that '+
        'touches the Skill commits the fix.')+harnessStep,
    paths:disk,commands:status?[status]:[]});
  return rows;
}
// validate on a checkout of the commit's skills/ and registry/ files, from a scratch index into a scratch folder.
function lastCommitErrors(root,head){
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-doctor-'));
  try{
    const options={env:{GIT_INDEX_FILE:path.join(scratch,'index')}};
    gitOutput(root,['read-tree',head],options);
    const files=gitOutput(root,['ls-files','-z','--','skills','registry'],options);
    const checkout=checkOut(root,scratch,options,files);
    return validateWorkspace(checkout,loadWorkspace(checkout)).errors;
  }catch(error){return [`the last commit could not be checked out (${error.message})`];}
  finally{removePath(scratch,{recursive:true,force:true});}
}
