import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {installTargets} from './harness-paths.mjs';

const real=dir=>{try{return fs.realpathSync.native(dir);}catch{return dir;}};
const same=(a,b)=>path.relative(a,b)==='';
const contains=(dir,location)=>{
  const relative=path.relative(dir,location);
  return relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);
};
export const isNetworkPath=location=>/^[\\/]{2}/.test(location);
export const PACK_LOCATION_HINT='Choose a local folder outside the workspace, package, agent folders, AppData, Library '
  +'and hidden home folders. '
  +'Use a folder other than the home folder itself, with no linked ancestors.';

export function isPackExportFolder(dir){
  return fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory()===true
    &&fs.lstatSync(path.join(dir,'skillpack.yaml'),{throwIfNoEntry:false})?.isFile()===true;
}

export function reservedCopyLocation(location,{workspace,packageDir},{allowLegacySystemFolders=false}={}){
  if(isNetworkPath(location))return 'it is on a network or extended device path';
  const home=os.homedir();
  const agentDirs=installTargets().flatMap(entry=>[entry.destination,entry.config_dir]).filter(Boolean);
  const reserved=[
    [workspace,'it lies in the Pitbox workspace'],
    [packageDir,'it lies in the Pitbox package'],
    ...agentDirs.map(dir=>[dir,'it lies in a configured agent folder']),
    ...(!allowLegacySystemFolders?['AppData','Library'].map(dir=>[path.join(home,dir),'it lies in a reserved system folder']):[])
  ];
  return reserved.find(([dir])=>contains(dir,location)||contains(real(dir),location))?.[1];
}

// Check both boundaries: custom agent settings can reserve a Skill folder within an otherwise valid project.
export function projectCopyLocationProblem(project,origin,context,options){
  const home=os.homedir();
  if(same(project,home)||same(project,real(home)))return 'the home folder holds global Skill folders';
  return reservedCopyLocation(origin,context,options);
}

export function packCopyLocationProblem(origin,context,{restore=false}={}){
  const reserved=reservedCopyLocation(origin,context);
  if(reserved)return reserved;
  const home=os.homedir();
  for(const directory of new Set([home,real(home)])){
    if(!contains(directory,origin))continue;
    const relative=path.relative(directory,origin);
    if(!relative||relative.split(path.sep).some(part=>part.startsWith('.')))
      return 'it is the home folder or lies in a hidden folder within it';
    if(restore&&!relative.includes(path.sep)&&!isPackExportFolder(origin))
      return 'a folder directly in your home must already be a Pack export';
  }
  const parent=path.dirname(path.resolve(origin));
  if(!same(real(parent),parent))return 'a link or junction redirects its parent folder';
}
