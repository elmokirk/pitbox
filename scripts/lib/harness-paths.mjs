// Harness install directories and the shared directory scan behind harness audit, sync, adopt and search.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {resolveHarnessEnv} from './harness-env.mjs';
import {extractSkillName} from './cli/core.mjs';

// Match the installer's native home resolution on Windows and POSIX.
export const homeDir=()=>os.homedir();

// Installer destinations, not every fallback directory each harness may discover.
// Project paths are recorded for the offline contract; scanning remains global in v0.1.
// `legacy` names pre-universal folders only the audit still reports; the harness-own Skills folders are install targets.
export const HARNESS_PATHS={
  codex:{label:'Codex',reads:[],legacy:'.codex/skills',global:'.agents/skills',project:'.agents/skills',docs_url:'https://developers.openai.com/codex/skills'},
  'claude-code':{label:'Claude Code',reads:[],global:'.claude/skills',project:'.claude/skills',home_env:'CLAUDE_CONFIG_DIR',docs_url:'https://code.claude.com/docs/en/skills'},
  opencode:{label:'OpenCode',reads:['.config/opencode/skills','.claude/skills','.agents/skills'],installer_global:'.config/opencode/skills',global:'.agents/skills',project:'.agents/skills',docs_url:'https://opencode.ai/docs/skills/'},
  pi:{label:'Pi',reads:['.pi/agent/skills'],global:'.agents/skills',project:'.agents/skills',docs_url:'https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md'},
  'github-copilot':{label:'GitHub Copilot',reads:['.copilot/skills','.agents/skills'],installer_global:'.copilot/skills',global:'.agents/skills',project:'.agents/skills',docs_url:'https://docs.github.com/en/copilot/concepts/customizations/agent-skills'},
  cursor:{label:'Cursor',reads:['.cursor/skills','.agents/skills','.claude/skills','.codex/skills'],installer_global:'.cursor/skills',global:'.agents/skills',project:'.agents/skills',docs_url:'https://cursor.com/docs/skills'}
};

// Install targets are folders with stable ids: Claude Code, the
// shared General agents folder, and each harness-own folder. Codex has no own
// global folder and resolves to `agents` (with a one-line note).
export const INSTALL_TARGET_IDS=['claude-code','agents','pi','opencode','cursor','github-copilot'];
export const AGENTS_TARGET_MEMBERS=['codex','cursor','github-copilot','opencode','pi'];
// Own-folder targets: skills path parts under the config folder; OpenCode's config
// folder honours a non-empty XDG_CONFIG_HOME.
const OWN_TARGET_SPECS={
  pi:['.pi','agent','skills'],
  opencode:null,
  cursor:['.cursor','skills'],
  'github-copilot':['.copilot','skills']
};
export const OWN_TARGET_IDS=Object.keys(OWN_TARGET_SPECS);

export function ownTargetConfigDir(id,home=homeDir()){
  if(id==='opencode')return path.join(resolveHarnessEnv().XDG_CONFIG_HOME||path.join(home,'.config'),'opencode');
  return path.join(home,OWN_TARGET_SPECS[id][0]);
}
export function ownTargetDir(id,home=homeDir()){
  return path.join(...(id==='opencode'?[ownTargetConfigDir(id,home),'skills']:[ownTargetConfigDir(id,home),...OWN_TARGET_SPECS[id].slice(1)]));
}
const tildePath=(home,dir)=>{const relative=path.relative(home,dir);return relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)?`~/${relative.replaceAll(path.sep,'/')}`:dir;};

// The six install targets with folder, config folder, availability (own targets
// are offered only when their harness config folder exists) and the harnesses
// that load each folder.
export function installTargets(home=homeDir()){
  const zones=harnessSyncZones(home);
  const targets=[
    {id:'claude-code',label:`Claude Code (${tildePath(home,zones['claude-code'])})`,destination:zones['claude-code'],config_dir:path.dirname(zones['claude-code']),available:true,visible_to:['claude-code']},
    {id:'agents',label:`${tildePath(home,zones.agents)} (General agents)`,destination:zones.agents,config_dir:path.dirname(zones.agents),available:true,visible_to:[...AGENTS_TARGET_MEMBERS]},
    ...OWN_TARGET_IDS.map(id=>({id,label:`${HARNESS_PATHS[id].label} (${tildePath(home,ownTargetDir(id,home))})`,destination:ownTargetDir(id,home),config_dir:ownTargetConfigDir(id,home),available:(()=>{try{return fs.statSync(ownTargetConfigDir(id,home)).isDirectory();}catch{return false;}})(),visible_to:[id]}))
  ];
  const identities=new Map(targets.map(target=>[target.id,directoryIdentity(target.destination)]));
  const links=new Set(targets.filter(target=>{try{return fs.lstatSync(target.destination).isSymbolicLink();}catch{return false;}}).map(target=>target.id));
  // Prefer the two canonical folders, then ordinary own folders, then aliases.
  const priority=target=>!OWN_TARGET_IDS.includes(target.id)?0:links.has(target.id)?2:1;
  const ordered=[...targets].sort((a,b)=>priority(a)-priority(b));
  for(const target of targets.filter(target=>OWN_TARGET_IDS.includes(target.id))){
    const identity=identities.get(target.id);
    const other=ordered.find(other=>other.id!==target.id&&(
      identities.get(other.id)===identity&&ordered.indexOf(other)<ordered.indexOf(target)
      ||links.has(target.id)&&identity.startsWith(identities.get(other.id)+path.sep)
    ));
    if(other)target.linked_to=other.id;
  }
  return targets;
}
// The caller retains its existing lock; resolve again immediately before writing.
export function assertWritableTarget(id,home=homeDir()){
  const targets=installTargets(home),target=targets.find(target=>target.id===id);
  if(target?.linked_to){
    const other=targets.find(other=>other.id===target.linked_to);
    throw Object.assign(new Error(`${target.destination} is the same folder as ${other.label}; manage it there.`),{code:'linked-target'});
  }
}
export function assertUnlinkedSource(source,home=homeDir()){
  const absolute=path.resolve(source);
  for(const target of installTargets(home).filter(target=>target.linked_to)){
    const relative=path.relative(target.destination,absolute);
    if(!relative||!relative.startsWith('..')&&!path.isAbsolute(relative))assertWritableTarget(target.id,home);
  }
}
export const isInstallTargetId=id=>INSTALL_TARGET_IDS.includes(id);
export const isOwnTarget=id=>OWN_TARGET_IDS.includes(id);
export const installTargetInfo=(id,home=homeDir())=>installTargets(home).find(target=>target.id===id);
export const targetDestination=(id,home=homeDir())=>installTargetInfo(id,home)?.destination;

// Folder scope per target id: destination, label and the harnesses whose canonical
// zone points at the same physical folder (falls back to the folder's own readers).
export function targetScopes(targetIds,home=homeDir()){
  const zones=harnessSyncZones(home);
  return [...new Set(targetIds)].flatMap(id=>{
    const target=installTargetInfo(id,home);
    if(!target)return [];
    const shared=Object.entries(zones).filter(([zoneId,dir])=>zoneId!=='agents'&&directoryIdentity(dir)===directoryIdentity(target.destination)).map(([zoneId])=>zoneId);
    return [{target:id,label:target.label,destination:target.destination,real_destination:directoryIdentity(target.destination),shared_with:shared.length?shared:[...target.visible_to],visible_to:target.visible_to}];
  });
}

// Visibility of folder targets: harnesses that load each folder, plus additional readers.
export function targetVisibility(targetIds,home=homeDir()){
  const destinations=targetIds.map(id=>targetDestination(id,home)).filter(Boolean);
  const loads=[...new Set(targetIds.flatMap(id=>installTargetInfo(id,home)?.visible_to||[]))];
  return {loads,also_visible_to:visibleHarnesses(destinations,home).filter(id=>!loads.includes(id))};
}

// Folder target of a declared harness id for default flows (no --target): the
// shared agents group for every universal member, claude-code for Claude Code.
// Custom registry harnesses keep their own installer id.
export function defaultFolderTarget(harnessId){
  if(harnessId==='claude-code')return 'claude-code';
  return AGENTS_TARGET_MEMBERS.includes(harnessId)?'agents':harnessId;
}
// Folder target for shared-zone harness ids (harness sync, update re-sync keep
// zone semantics); custom harness ids without a zone keep their installer id.
export function zoneFolderOf(harnessId,home=homeDir()){
  const zone=harnessSyncZones(home)[harnessId];
  if(!zone)return harnessId;
  return installTargets(home).find(target=>directoryIdentity(target.destination)===directoryIdentity(zone))?.id??harnessId;
}

// Resolve aliases before comparing storage. Missing children still inherit their real parent.
export function directoryIdentity(directory){
  let resolved;
  try{resolved=fs.realpathSync.native(directory);}
  catch(error){
    if(!['ENOENT','ENOTDIR'].includes(error.code))throw error;
    const absolute=path.resolve(directory),parent=path.dirname(absolute);
    resolved=parent===absolute?absolute:path.join(directoryIdentity(parent),path.basename(absolute));
  }
  return ['win32','darwin'].includes(process.platform)?path.normalize(resolved).toLowerCase():path.normalize(resolved);
}
export function harnessReadDirs(home=homeDir()){
  const zones=harnessSyncZones(home);
  return Object.fromEntries(Object.entries(HARNESS_PATHS).map(([id,entry])=>[id,[zones[id],...entry.reads.map(dir=>id==='opencode'&&dir==='.config/opencode/skills'&&process.env.XDG_CONFIG_HOME?path.join(resolveHarnessEnv().XDG_CONFIG_HOME,'opencode','skills'):path.join(home,dir))]]));
}
export function visibleHarnesses(directories,home=homeDir()){
  const identities=new Set(directories.map(directoryIdentity));
  return Object.entries(harnessReadDirs(home)).filter(([,dirs])=>dirs.some(dir=>identities.has(directoryIdentity(dir)))).map(([id])=>id);
}
export function syncVisibility(targets){
  const zones=harnessSyncZones(),destinations=targets.map(id=>zones[id]);
  const identities=new Set(destinations.map(directoryIdentity));
  const loads=Object.keys(HARNESS_PATHS).filter(id=>identities.has(directoryIdentity(zones[id])));
  return {loads,also_visible_to:visibleHarnesses(destinations).filter(id=>!loads.includes(id))};
}
// Group by real storage, so aliases also appear as one destination.
export function storageGroups(home=homeDir()){
  const zones=harnessSyncZones(home),groups=new Map();
  for(const id of Object.keys(HARNESS_PATHS)){
    const key=directoryIdentity(zones[id]);
    if(!groups.has(key))groups.set(key,{id,destination:zones[id],real_destination:key,members:[]});
    groups.get(key).members.push(id);
  }
  return [...groups.values()].map(group=>{
    const id=group.members.length>1?'agents':group.id;
    const relative=path.relative(home,group.destination);
    const location=relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)?`~/${relative.replaceAll(path.sep,'/')}`:group.destination;
    return {...group,id,label:group.members.length===1?`${HARNESS_PATHS[group.members[0]].label} (${location})`:`${location} (General agents)`};
  });
}
export function installationScopes(targets){
  return storageGroups().filter(group=>targets.includes(group.id)||group.members.some(id=>targets.includes(id))).map(group=>({target:group.id,label:group.label,destination:group.destination,real_destination:group.real_destination,shared_with:group.members}));
}
export function visibilityLine(visibility){
  return `Will load in: ${visibility.loads.join(', ')||'none'}. Also visible to: ${visibility.also_visible_to.join(', ')||'none'} (additional read directories).`;
}

export function harnessSyncZones(home=homeDir()){
  return {agents:path.join(home,'.agents','skills'),...Object.fromEntries(Object.entries(HARNESS_PATHS).map(([id,entry])=>{
    const override=entry.home_env==='CLAUDE_CONFIG_DIR'?resolveHarnessEnv().CLAUDE_CONFIG_DIR?.trim():entry.home_env==='XDG_CONFIG_HOME'?resolveHarnessEnv().XDG_CONFIG_HOME:null;
    const location=override?path.join(override,...(id==='opencode'?['opencode','skills']:['skills'])):path.join(home,entry.global);
    return [id,location];
  }))};
}

// Audited harnesses in table-column order, each with its canonical install directory.
export function harnessAuditDirs(home=homeDir()){
  const zones=harnessSyncZones(home);
  return Object.keys(HARNESS_PATHS).map(id=>[id,zones[id]]);
}

// Legacy directories stay visible but never count as canonical installs.
// The harness-own Skills folders are install targets now, so only
// ~/.codex/skills and the old ~/.opencode/skills remain legacy.
// A legacy location whose real path equals, or lies inside, a managed
// destination only aliases that storage (e.g. ~/.opencode junction to
// ~/.agents), so it is not a separate copy and never blocks a command.
export function legacyHarnessDirs(home=homeDir()){
  const managed=[...new Set([...Object.values(harnessSyncZones(home)),...installTargets(home).map(target=>target.destination)].map(directoryIdentity))];
  const aliasesManaged=dir=>managed.some(zone=>{const identity=directoryIdentity(dir);return identity===zone||identity.startsWith(zone+path.sep);});
  return Object.entries(HARNESS_PATHS).filter(([,entry])=>entry.legacy).map(([id,entry])=>[`${id}-legacy`,path.join(home,entry.legacy)])
    .concat([['opencode-old-legacy',path.join(home,'.opencode','skills')]])
    .filter(([,dir])=>!aliasesManaged(dir));
}

// Directories scanned for adoption candidates, labelled with the harness name users know.
// Harness-own target folders join the scan under their harness id.
export function adoptionScanDirs(home=homeDir()){
  return [...harnessAuditDirs(home),...legacyHarnessDirs(home),...installTargets(home).filter(target=>isOwnTarget(target.id)&&!target.linked_to).map(target=>[target.id,target.destination])];
}

// Every directory or link entry in the given [harness, dir] list; realpath is null for a dangling link.
export function* harnessEntries(dirs,names){
  for(const [harness,dir] of dirs){
    if(!fs.existsSync(dir))continue;
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      if(entry.name.startsWith('.')||names&&!names.includes(entry.name)||!entry.isDirectory()&&!entry.isSymbolicLink())continue;
      const location=path.join(dir,entry.name);
      let realpath=null;
      try{realpath=fs.realpathSync(location);}catch{/* dangling junction or link */}
      yield {harness,dir,name:entry.name,isLink:entry.isSymbolicLink(),location,realpath};
    }
  }
}

// name -> {perHarness:{id:{kind,realpath}}, realpaths:Set} over the given
// [id, dir] list; the id keys the scan (harness ids or install target ids).
function scanInstallations(dirs,names){
  const map=new Map();
  for(const item of harnessEntries(dirs,names)){
    if(!map.has(item.name))map.set(item.name,{perHarness:{},realpaths:new Set()});
    const entry=map.get(item.name);
    // a dangling junction/link is VISIBLE as kind 'broken', never skipped.
    if(!item.realpath){
      entry.perHarness[item.harness]={kind:'broken',realpath:null};
      continue;
    }
    let kind=item.isLink?'junction':'copy';
    // Keep incomplete folders in the scan: governed destinations still need review.
    // lstat rejects linked SKILL.md files without following them.
    try{if(!fs.lstatSync(path.join(item.realpath,'SKILL.md')).isFile())kind='invalid';}
    catch{kind='invalid';}
    entry.perHarness[item.harness]={kind,realpath:item.realpath};
    entry.realpaths.add(item.realpath);
  }
  return map;
}

// The harness view over audited, legacy and extra directories, keyed by harness id.
export function scanHarnessInstallations(extraDirs=[],home=homeDir()){
  return scanInstallations([...harnessAuditDirs(home),...legacyHarnessDirs(home),...extraDirs]);
}

// The install-target view over the six target folders, keyed by target id.
export function scanTargetInstallations(home=homeDir(),names){
  return scanInstallations([...installTargets(home).filter(target=>!target.linked_to).map(target=>[target.id,target.destination]),...legacyHarnessDirs(home)],names);
}

export function scanHarnessSkills(){
  const seen=new Map();
  const out=[];
  for(const {harness,name:dirBase,realpath} of harnessEntries(adoptionScanDirs())){
    if(!realpath)continue;
    let st;
    try{st=fs.statSync(realpath);}catch{continue;}
    if(!st.isDirectory())continue;
    if(!fs.existsSync(path.join(realpath,'SKILL.md')))continue;
    let name='';
    try{name=extractSkillName(realpath);}catch{continue;}
    if(!name)continue;
    const key=directoryIdentity(realpath);
    if(!seen.has(key))seen.set(key,{name,dir:realpath,dirBase,harnesses:new Set()});
    seen.get(key).harnesses.add(harness);
  }
  for(const s of seen.values())out.push({name:s.name,dir:s.dir,dirBase:s.dirBase,harnesses:[...s.harnesses].sort()});
  out.sort((a,b)=>a.name.localeCompare(b.name));
  return out;
}
