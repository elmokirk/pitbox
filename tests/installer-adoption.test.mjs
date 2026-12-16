import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect,it} from 'vitest';
import {parse} from 'yaml';
import {assertRestorable,bumpWorkspace,captureOrigins,createSandbox,INSTALLER,sameTree} from './helpers/sandbox.mjs';

const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/installer-adoption.json',import.meta.url),'utf8'));
const {name,records}=fixture;
const legacy='1.7.4',current='1.11.0';
const adoption=['adopt',name,'--activate'];
const refresh=['sync',name,'--target','agents','--replace-divergent'];

function materialize(dir,files){
  for(const [file,base64] of Object.entries(files)){
    const target=path.join(dir,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,Buffer.from(base64,'base64'));
  }
  return dir;
}

function recordedInstall(sb,version){
  const {entry,files}=records[version];
  const source=materialize(path.join(sb.sources,'Source Skill \u00c4'),files);
  const target=materialize(sb.installed('agents',name),files);
  fs.writeFileSync(sb.lockFile(),JSON.stringify({version:3,skills:{[name]:{...entry,source,sourceUrl:source}}}));
  return target;
}

function adoptedInstaller(sb){
  return parse(fs.readFileSync(path.join(sb.skillDir(name),'skill.yaml'),'utf8')).provenance_meta.adopted_installer;
}

it.each([legacy,current])('RISK-F7 verifies the captured global lock digest from real skills %s',version=>{
  const sb=createSandbox({name:'recorded-digest',unicode:true});
  try{
    const target=recordedInstall(sb,version);
    const initial=captureOrigins([target]);
    const before=fs.readFileSync(sb.lockFile());
    sb.apply(adoption);
    expect(adoptedInstaller(sb)).toMatchObject({targets:['agents'],digest:expect.stringMatching(/^[a-f0-9]{64}$/)});
    expect(sameTree(target,initial)).toBe(true);
    expect(fs.readFileSync(sb.lockFile())).toEqual(before);
  }finally{sb.cleanup();}
},90000);

const crlfFile='notes/lower.md';
const mutations=[
  ['changed binary byte',false,dir=>{
    const file=path.join(dir,'notes','nested','data.png');
    const bytes=fs.readFileSync(file);
    bytes[bytes.length-1]^=1;
    fs.writeFileSync(file,bytes);
  }],
  ['added file',false,dir=>fs.writeFileSync(path.join(dir,'notes','extra.md'),'An added file.\n')],
  ['removed file',false,dir=>fs.unlinkSync(path.join(dir,'notes','A.md'))],
  ['changed line endings',true,dir=>{
    const file=path.join(dir,crlfFile);
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replaceAll('\r\n','\n'));
  }]
];

it.each(mutations)('RISK-F7 handles a copy with %s and binds adoption to raw bytes',(_kind,verified,mutate)=>{
  const sb=createSandbox({name:'adoption-tamper'});
  try{
    const target=recordedInstall(sb,current);
    const initial=captureOrigins([target]);
    const before=sb.run(adoption).data.plan_ref;
    mutate(target);
    expect(sameTree(target,initial)).toBe(false);
    expect(sb.run(adoption).data.plan_ref).not.toBe(before);
    const stale=sb.exec([...adoption,'--yes','--expect',before]);
    expect(stale.json.errors[0].code).toBe('plan-stale');
    sb.apply(adoption);
    if(verified){
      expect(adoptedInstaller(sb)).toMatchObject({targets:['agents']});
      expect(fs.readFileSync(path.join(sb.skillDir(name),crlfFile),'utf8')).not.toContain('\r\n');
    }else{
      expect(adoptedInstaller(sb)).toBeUndefined();
      bumpWorkspace(sb,name,'Reviewed replacement after adoption.\n');
      const preview=sb.run(refresh);
      expect(preview.plan[0]).toMatchObject({type:'skip',code:'foreign-installer-entry'});
    }
  }finally{sb.cleanup();}
},90000);

it.each([
  ['missing',undefined],
  ['too short','a'.repeat(39)]
])('RISK-F7 leaves the installer entry unverified when its hash is %s',(_kind,hash)=>{
  const sb=createSandbox({name:'invalid-digest'});
  try{
    recordedInstall(sb,current);
    const lock=sb.readLock();
    lock.skills[name].skillFolderHash=hash;
    fs.writeFileSync(sb.lockFile(),JSON.stringify(lock));
    sb.apply(adoption);
    expect(adoptedInstaller(sb)).toBeUndefined();
  }finally{sb.cleanup();}
},90000);

it('RISK-F7 rejects a linked adoption path with a matching installer entry',()=>{
  const sb=createSandbox({name:'linked-adoption'});
  try{
    const target=recordedInstall(sb,current);
    const link=path.join(sb.base,name);
    fs.symlinkSync(target,link,process.platform==='win32'?'junction':'dir');
    const result=sb.exec(['adopt','--path',link,'--yes']);
    expect(result.status).not.toBe(0);
    expect(result.text).toContain('Adoption source changed or is linked');
    expect(sb.skillDir(name)).toBeNull();
  }finally{sb.cleanup();}
},90000);

it('RISK-F7 adopts a real 1.11.0 copy, refreshes it, removes it and restores the exact bytes',()=>{
  const sb=createSandbox({name:'real-adoption-restore',unicode:true});
  try{
    const source=materialize(path.join(sb.sources,'Source Skill \u00c4'),records[current].files);
    fs.writeFileSync(path.join(source,'metadata.json'),'{}\n');
    const installed=spawnSync(process.execPath,[INSTALLER,'add',source,'-g','--skill',name,'-a','codex','--copy','-y','--no-config'],{
      cwd:sb.base,env:sb.env,encoding:'utf8',timeout:45000
    });
    expect(installed.status,installed.error?.message??installed.stdout+installed.stderr).toBe(0);
    const target=sb.installed('agents',name);
    const lock=fs.readFileSync(sb.lockFile());
    expect(sb.readLock().skills[name].skillFolderHash).toBe(records[current].entry.skillFolderHash);
    fs.writeFileSync(path.join(target,'metadata.json'),'{}\n');
    sb.apply(adoption);
    expect(adoptedInstaller(sb)).toMatchObject({targets:['agents']});
    bumpWorkspace(sb,name,'Reviewed replacement after adoption.\n');
    sb.apply(refresh);
    expect(fs.readFileSync(path.join(target,'SKILL.md'))).toEqual(fs.readFileSync(path.join(sb.skillDir(name),'SKILL.md')));
    const removedTrees=captureOrigins([sb.skillDir(name),target]);
    const removed=sb.apply(['remove',name]);
    expect(fs.existsSync(target)).toBe(false);
    expect(assertRestorable(removedTrees,removed,sb)).toHaveLength(2);
    expect(fs.readFileSync(sb.lockFile())).toEqual(lock);
  }finally{sb.cleanup();}
},120000);
