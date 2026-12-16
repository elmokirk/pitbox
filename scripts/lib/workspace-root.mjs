// Shared workspace discovery for CLI, MCP and the local UI. Never fall back from an explicit root.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function isWorkspace(dir){
  try{return /^product: pitbox\r?$/m.test(fs.readFileSync(path.join(dir,'registry','skills.yaml'),'utf8'));}
  catch{return false;}
}
export const defaultWorkspace=()=>path.join(os.homedir(),'pitbox');
// User-level pointer written by pitbox init, so agents started in any folder find the workspace.
export function defaultPointerFile(env=process.env){
  const dir=env.PITBOX_CONFIG_DIR||path.join(env.XDG_CONFIG_HOME||path.join(os.homedir(),'.config'),'pitbox');
  return path.join(dir,'workspace.json');
}
export function readDefaultPointer(){
  try{
    const root=JSON.parse(fs.readFileSync(defaultPointerFile(),'utf8'))?.workspace;
    return typeof root==='string'&&path.isAbsolute(root)&&isWorkspace(root)?path.resolve(root):null;
  }catch{return null;}
}
export function writeDefaultPointer(root){
  const file=defaultPointerFile();
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temp=`${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp,JSON.stringify({workspace:path.resolve(root)},null,2)+'\n',{mode:0o600});
  fs.renameSync(temp,file);
  return file;
}
export function workspaceSelectionWarning({root,fromDirectory}){
  if(!fromDirectory)return null;
  const preferred=readDefaultPointer();
  const same=process.platform==='win32'?preferred?.toLowerCase()===root.toLowerCase():preferred===root;
  return preferred&&!same?{type:'workspace-not-default',
    message:`Working directory selected "${root}". The default workspace is "${preferred}".`,
    hint:'Run from the intended workspace or set PITBOX_ROOT to select it explicitly.'}:null;
}
export function resolveWorkspace(cwd=process.cwd(),{withSource=false}={}){
  if(process.env.PITBOX_ROOT){
    const given=process.env.PITBOX_ROOT;
    return isWorkspace(given)?{root:path.resolve(given)}:{root:null,error:`PITBOX_ROOT=${given} is not a Pitbox workspace (run pitbox init ${given})`};
  }
  let cur=path.resolve(cwd);
  for(;;){
    if(isWorkspace(cur))return {root:cur,...(withSource&&{fromDirectory:true})};
    const up=path.dirname(cur);
    if(up===cur)break;
    cur=up;
  }
  const pointer=readDefaultPointer();
  if(pointer)return {root:pointer};
  const fallback=defaultWorkspace();
  return {root:isWorkspace(fallback)?fallback:null};
}
