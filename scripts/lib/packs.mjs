import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {atomicWriteFile,acquireLock} from './concurrency.mjs';
import {sha256 as hash} from './hashing.mjs';

const NAME=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function packName(value){if(!NAME.test(String(value||'')))throw new Error('Pack and member names must be kebab-case');return value;}
function storePath(root){return path.join(root,'registry','packs.yaml');}
export function readPacks(root){
  const file=storePath(root);
  let stat;
  try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return {packs:[],revision:hash('')};throw error;}
  if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Pack store must be a regular file');
  const text=fs.readFileSync(file,'utf8');
  const doc=YAML.parse(text);
  if(doc?.schema_version!==1||!Array.isArray(doc.packs)||doc.packs.some(p=>!p||!NAME.test(p.name)||!Array.isArray(p.members)||p.members.some(m=>!NAME.test(m)))||new Set(doc.packs.map(p=>p.name)).size!==doc.packs.length)throw new Error('Invalid Pack store');
  return {packs:doc.packs,revision:hash(text)};
}
export function packPlan(root,action,name,{members,description}={},records=[]){
  packName(name);
  const current=readPacks(root),existing=current.packs.find(p=>p.name===name);
  if(action==='create'&&existing||action!=='create'&&!existing)throw new Error(action==='create'?'Pack already exists':'Unknown Pack');
  if(action!=='delete'){
    if(!Array.isArray(members)||members.some(m=>typeof m!=='string'||!NAME.test(m)))throw new Error('Supply --members as comma-separated kebab-case names');
    if(new Set(members).size!==members.length)throw new Error('Duplicate Pack members');
    if(typeof description!=='string'||description.length>1000)throw new Error('Pack description must be at most 1000 characters');
    const byName=new Map(records.filter(r=>r.manifest?.name).map(r=>[r.manifest.name,r]));
    for(const member of members){
      const rec=byName.get(member);
      if(rec?.manifest?.library&&members.includes(rec.manifest.library))throw new Error(`Member ${member} overlaps its bundle root ${rec.manifest.library}`);
      if(rec&&!['skill','library','library-root'].includes(rec.manifest.artifact_type))throw new Error(`Member ${member} is not a Skill or bundle root`);
    }
  }
  const missing=(members||[]).filter(m=>!records.some(r=>r.manifest?.name===m));
  const next=action==='delete'?null:{name,description,members};
  const changed=action!=='update'||description!==(existing.description||'')||JSON.stringify([...members].sort())!==JSON.stringify([...existing.members].sort());
  const plan={type:`pack-${action}`,target:name,revision:current.revision,missing_members:missing,...(next?{pack:next}:{}),changed};
  return {...plan,plan_ref:hash(JSON.stringify(plan))};
}
export function applyPack(root,action,name,input,records,expected){
  const lock=acquireLock(path.join(root,'registry','.packs.lock'));
  if(lock.locked)throw new Error(`Pack store busy: ${lock.reason}`);
  try{
    const plan=packPlan(root,action,name,input,records);
    if(!expected||expected!==plan.plan_ref)throw new Error('Pack plan changed; preview again');
    if(!plan.changed)return {pack:plan.pack,revision:plan.revision,changed:false};
    const store=readPacks(root);
    const packs=store.packs.filter(p=>p.name!==name);
    if(action!=='delete')packs.push(plan.pack);
    packs.sort((a,b)=>a.name.localeCompare(b.name));
    atomicWriteFile(storePath(root),YAML.stringify({schema_version:1,packs},{lineWidth:0}));
    return {pack:plan.pack,revision:readPacks(root).revision};
  }finally{lock.release();}
}
