import fs from 'node:fs';
import path from 'node:path';
import {TextDecoder} from 'node:util';
import YAML from 'yaml';
import {loadWorkspace} from './workspace.mjs';
import {isSkillName} from './skill-name.mjs';

const MAX_FILES=512,MAX_DEPTH=8,TEXT_LIMIT=256*1024,IMAGE_LIMIT=1024*1024;
const failure=message=>{throw new Error(message);};
const inside=(base,target)=>{const relative=path.relative(base,target);return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);};
const same=(a,b)=>path.relative(a,b)==='';

export function bundleRelativePath(value){
  if(typeof value!=='string'||!value||value.length>1024||/[\x00-\x1f\x7f:]/.test(value)||value.startsWith('--'))failure('Invalid bundle-relative file path');
  const normalized=value.replaceAll('\\','/');
  if(normalized.startsWith('/')||normalized.split('/').some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))failure('Invalid bundle-relative file path');
  return normalized;
}

// lstat sees Windows junctions as links. Checking every ancestor also blocks
// internal links, not just links whose final realpath escapes the bundle.
function noLinks(base,target){
  if(!inside(base,target))failure('File is outside the canonical bundle');
  const parts=path.relative(base,target).split(path.sep).filter(Boolean);
  let current=base;
  for(let i=0;i<=parts.length;i++){
    const stat=fs.lstatSync(current);
    if(stat.isSymbolicLink())failure('Links and junctions are blocked');
    if(i<parts.length){if(!stat.isDirectory())failure('File ancestor is not a directory');current=path.join(current,parts[i]);}
  }
}

function checked(context,target){
  noLinks(context.workspace,target);
  const real=fs.realpathSync(target);
  if(!inside(context.workspace,real)||!inside(context.bundle,real)||!same(real,target))failure('File is outside the canonical bundle');
  noLinks(context.workspace,target);
  noLinks(context.workspace,real);
  return fs.lstatSync(real);
}

// The registry names each Skill's folder; a live manifest check confirms it before use.
// This avoids a full workspace walk per file read (about a second with 500+ Skills).
let registryCache=null;
function registeredDir(workspace,name){
  try{
    const file=path.join(workspace,'registry','skills.yaml'),stat=fs.statSync(file);
    const key=`${file}:${stat.mtimeMs}:${stat.size}`;
    if(registryCache?.key!==key){
      const paths=new Map();
      for(const skill of YAML.parse(fs.readFileSync(file,'utf8'))?.skills??[])if(typeof skill?.name==='string'&&typeof skill.path==='string')paths.set(skill.name,paths.has(skill.name)?null:skill.path);
      registryCache={key,paths};
    }
    const relative=registryCache.paths.get(name);
    if(!relative)return null;
    const dir=path.resolve(workspace,relative);
    return YAML.parse(fs.readFileSync(path.join(dir,'skill.yaml'),'utf8'))?.name===name?dir:null;
  }catch{return null;}
}

function canonical(root,name,{records}={}){
  if(!isSkillName(name))failure('Invalid skill name');
  try{
    if(fs.lstatSync(root).isSymbolicLink())failure('Linked workspace is blocked');
    const workspace=fs.realpathSync(root);
    const registered=records?null:registeredDir(workspace,name);
    const matches=registered?[{dir:registered}]:(records??loadWorkspace(workspace,{withBundleHashes:false})).filter(record=>record.manifest?.name===name);
    if(matches.length!==1)failure(matches.length?'Skill name is ambiguous':'Skill not found');
    const bundle=path.resolve(matches[0].dir);
    if(!inside(path.join(workspace,'skills'),bundle)||same(path.join(workspace,'skills'),bundle))failure('Skill bundle unavailable');
    const context={workspace,bundle,name};
    if(!checked(context,bundle).isDirectory())failure('Skill bundle unavailable');
    // Metadata links must not confer canonical authority either.
    for(const file of ['skill.yaml','SKILL.md']){const stat=checked(context,path.join(bundle,file));if(!stat.isFile()||stat.nlink!==1)failure('Skill bundle unavailable');}
    return context;
  }catch(error){
    if(['Skill not found','Skill name is ambiguous'].includes(error.message))throw error;
    failure('Canonical skill bundle unavailable');
  }
}

// Internal callers may reuse a complete inventory only within one held action
// lock. Paths and file bytes are still checked live; omit it for a fresh identity check.
export function skillFiles(root,name,options){
  const context=canonical(root,name,options),files=[],warnings=[];
  let truncated=false,visited=0;
  const warn=(type,message)=>{if(!warnings.some(warning=>warning.type===type))warnings.push({type,message});};
  function walk(directory,depth){
    let handle;
    try{
      if(!checked(context,directory).isDirectory())failure('Not a directory');
      handle=fs.opendirSync(directory);
      let entry;
      while((entry=handle.readSync())){
        // Bound empty-directory fanout as well as returned file entries.
        if(files.length>=MAX_FILES||++visited>2048){truncated=true;warn('file-limit','Partial tree: enumeration limit reached (512 files or 2048 entries).');break;}
        const target=path.join(directory,entry.name),relative=path.relative(context.bundle,target).replaceAll(path.sep,'/');
        try{
          bundleRelativePath(relative);
          const stat=checked(context,target);
          if(stat.isDirectory()){
            if(depth>=MAX_DEPTH){truncated=true;warn('depth-limit','Partial tree: directory depth limit of 8 reached.');}
            else walk(target,depth+1);
          }else if(stat.isFile()&&stat.nlink===1)files.push({path:relative,kind:'file',size:stat.size});
          else{files.push({path:relative,kind:'blocked',size:0,reason:'Not a regular unlinked file'});warn('blocked-entry','Some entries are blocked and were not read.');}
        }catch{
          files.push({path:relative.slice(0,1024),kind:'blocked',size:0,reason:'Linked, unsafe or unreadable entry'});
          warn('blocked-entry','Some entries are blocked and were not read.');
        }
        if(truncated&&(files.length>=MAX_FILES||visited>2048))break;
      }
      checked(context,directory);
    }catch{truncated=true;warn('unreadable-directory','Partial tree: a directory is unavailable or changed during enumeration.');}
    finally{handle?.closeSync();}
  }
  walk(context.bundle,0);
  files.sort((a,b)=>a.path.localeCompare(b.path));
  return {data:{name:context.name,files,truncated},warnings};
}

const imageTypes={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'};
const blockedExtensions=new Set(['.exe','.dll','.com','.bin','.msi','.scr','.lnk','.url','.desktop','.wasm']);
function imageMagic(bytes,mime){
  if(mime==='image/png')return bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(mime==='image/jpeg')return bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  if(mime==='image/gif')return ['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii'));
  return bytes.length>=12&&bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP';
}

export function skillFile(root,name,file,options){
  const relative=bundleRelativePath(file),context=canonical(root,name,options),target=path.join(context.bundle,...relative.split('/'));
  const extension=path.extname(relative).toLowerCase(),mime=imageTypes[extension];
  let fd;
  try{
    const before=checked(context,target);
    if(!before.isFile()||before.nlink!==1)failure('Only regular unlinked files may be read');
    const data={name:context.name,path:relative,kind:'unsupported',size:before.size};
    const unsupported=reason=>({...data,reason});
    if(blockedExtensions.has(extension))return unsupported('Executable and URL shortcut files are not previewed');
    const limit=mime?IMAGE_LIMIT:TEXT_LIMIT;
    if(before.size>limit)return unsupported(mime?'Image exceeds 1 MiB preview limit':'Text exceeds 256 KiB preview limit');
    fd=fs.openSync(target,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
    const opened=fs.fstatSync(fd);
    const unchanged=stat=>stat.isFile()&&stat.nlink===1&&stat.dev===opened.dev&&stat.ino===opened.ino&&stat.size===opened.size&&stat.mtimeMs===opened.mtimeMs&&stat.ctimeMs===opened.ctimeMs;
    if(!unchanged(before)||!unchanged(checked(context,target)))failure('File changed during read');
    const bytes=Buffer.alloc(limit+1);
    let length=0,count;
    while(length<bytes.length&&(count=fs.readSync(fd,bytes,length,bytes.length-length,null)))length+=count;
    if(!unchanged(fs.fstatSync(fd))||!unchanged(checked(context,target))||length!==opened.size)failure('File changed during read');
    const content=bytes.subarray(0,length);
    if(mime)return imageMagic(content,mime)?{...data,kind:'image',mime,imageBase64:content.toString('base64')}:unsupported('Image signature does not match its file type');
    if(content.subarray(0,2).toString('ascii')==='MZ'||content.subarray(0,4).equals(Buffer.from([127,69,76,70]))||content.subarray(0,4).equals(Buffer.from([0,97,115,109])))return unsupported('Executable bytes are not previewed');
    if(content.some(byte=>byte<32&&![9,10,13].includes(byte)||byte===127))return unsupported('Binary content is not previewed');
    let text;
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(content);}catch{return unsupported('Invalid UTF-8 content is not previewed');}
    // HTML and SVG are raw text. The consumer must escape all text content.
    return {...data,kind:['.md','.markdown'].includes(extension)?'markdown':'text',content:text};
  }catch{failure('Skill file unavailable: missing, unsafe, linked or changed during read');}
  finally{if(fd!==undefined)fs.closeSync(fd);}
}
