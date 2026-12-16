import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';
import {backupInstall,pruneInstallBackups,restoreInstall} from '../scripts/lib/target-install.mjs';
import {fsSafeHooks} from '../scripts/lib/fs-safe.mjs';

const roots=[];
afterEach(()=>{vi.restoreAllMocks();for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-backup-'));roots.push(root);
  const installed=path.join(root,'installed');fs.mkdirSync(installed);fs.writeFileSync(path.join(installed,'edit.txt'),'preserve me');
  return {root,installed};
}
it('copies before removing on EXDEV and restores without consuming the backup',()=>{
  const {root,installed}=fixture(),rename=fs.renameSync;
  vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{
    if(from===installed)throw Object.assign(new Error('different device'),{code:'EXDEV'});
    return rename(from,to);
  });
  const backup=backupInstall(root,'sample-skill','pi',installed);
  expect(backup).toMatch(/sample-skill[/\\]pi-\d{14}-[a-f0-9]{6}$/);
  expect(fs.existsSync(installed)).toBe(false);
  expect(fs.readFileSync(path.join(backup,'edit.txt'),'utf8')).toBe('preserve me');
  restoreInstall(installed,backup);
  expect(fs.readFileSync(path.join(installed,'edit.txt'),'utf8')).toBe('preserve me');
  expect(fs.existsSync(backup)).toBe(true);
  expect(fs.readFileSync(path.join(root,'registry/_backups/.gitignore'),'utf8')).toBe('*\n');
});
it('retains three old backups per target and every backup younger than fourteen days',()=>{
  const {root,installed}=fixture();
  const folder=path.join(root,'registry/_backups/sample-skill');fs.mkdirSync(folder,{recursive:true});
  for(let i=1;i<=5;i++)fs.mkdirSync(path.join(folder,`pi-2020010100000${i}-abcdef`));
  fs.mkdirSync(path.join(folder,'cursor-20200101000001-abcdef'));
  for(let i=0;i<4;i++)backupInstall(root,'sample-skill','pi',installed,{copy:true});
  const pruned=pruneInstallBackups(root,'sample-skill','pi');
  expect(pruned).toHaveLength(5);
  expect(fs.readdirSync(folder).filter(name=>name.startsWith('pi-'))).toHaveLength(4);
  expect(fs.readdirSync(folder)).toContain('cursor-20200101000001-abcdef');
  for(const name of fs.readdirSync(folder).filter(name=>name.startsWith('pi-')))fs.rmSync(path.join(folder,name),{recursive:true});
  for(let i=1;i<=5;i++)fs.mkdirSync(path.join(folder,`pi-2020010100000${i}-abcdef`));
  expect(pruneInstallBackups(root,'sample-skill','pi')).toHaveLength(2);
  expect(fs.readdirSync(folder).filter(name=>name.startsWith('pi-'))).toHaveLength(3);
});
it('refuses an escaping backup directory before moving the installed copy',()=>{
  const {root,installed}=fixture(),outside=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-outside-'));roots.push(outside);
  fs.mkdirSync(path.join(root,'registry'));fs.symlinkSync(outside,path.join(root,'registry/_backups'),process.platform==='win32'?'junction':'dir');
  expect(()=>backupInstall(root,'sample-skill','pi',installed)).toThrow('escapes');
  expect(fs.existsSync(path.join(installed,'edit.txt'))).toBe(true);
});
it('leaves the old copy intact when a cross-volume backup copy fails',()=>{
  const {root,installed}=fixture(),rename=fs.renameSync;
  vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{
    if(from===installed)throw Object.assign(new Error('different device'),{code:'EXDEV'});
    return rename(from,to);
  });
  vi.spyOn(fsSafeHooks,'copyPath').mockImplementation(()=>{throw new Error('copy failed');});
  expect(()=>backupInstall(root,'sample-skill','pi',installed)).toThrow('copy failed');
  expect(fs.readFileSync(path.join(installed,'edit.txt'),'utf8')).toBe('preserve me');
  expect(fs.readdirSync(path.join(root,'registry/_backups/sample-skill'))).toHaveLength(0);
});
it('does not back up links',()=>{
  const {root,installed}=fixture(),link=path.join(root,'link');
  fs.symlinkSync(installed,link,process.platform==='win32'?'junction':'dir');
  expect(backupInstall(root,'sample-skill','pi',link,{copy:true})).toBeNull();
  expect(fs.existsSync(path.join(root,'registry/_backups'))).toBe(false);
});

it('restores on the device behind a linked agent skills folder and removes the swap stage',()=>{
  const {root,installed:backup}=fixture();
  const physical=path.join(root,'different-volume'),agent=path.join(root,'agent');
  const skills=path.join(agent,'skills'),destination=path.join(skills,'sample-skill');
  fs.mkdirSync(physical);
  fs.mkdirSync(agent);
  fs.symlinkSync(physical,skills,process.platform==='win32'?'junction':'dir');
  fs.mkdirSync(destination);
  fs.writeFileSync(path.join(destination,'edit.txt'),'replaced bytes');
  const stat=fs.statSync;
  // Simulate the mount boundary while using real directory renames and a real link.
  vi.spyOn(fs,'statSync').mockImplementation((file,options)=>{
    const info=stat(file,options);
    if(!info)return info;
    const real=fs.realpathSync.native(file);
    if(real===physical||real.startsWith(physical+path.sep))info.dev=info.dev+(typeof info.dev==='bigint'?1n:1);
    return info;
  });
  restoreInstall(destination,backup);
  expect(fs.readFileSync(path.join(destination,'edit.txt'),'utf8')).toBe('preserve me');
  expect(fs.readdirSync(physical)).toEqual(['sample-skill']);
});
