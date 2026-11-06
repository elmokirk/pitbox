import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {observeInstalledSkill} from '../scripts/lib/install-observation.mjs';

describe('actual harness installations',()=>{
  it('requires a real skill file instead of only a directory',()=>{
    const destination=fs.mkdtempSync(path.join(os.tmpdir(),'installed-skills-'));
    try{
      const installed=path.join(destination,'example');fs.mkdirSync(installed);
      expect(observeInstalledSkill(destination,'example')).toBe('missing');
      fs.writeFileSync(path.join(installed,'SKILL.md'),'# Example');
      expect(observeInstalledSkill(destination,'example')).toBe('copy');
    }finally{fs.rmSync(destination,{recursive:true,force:true});}
  });
  it('does not count a dangling link as installed',()=>{
    const destination=fs.mkdtempSync(path.join(os.tmpdir(),'broken-skills-'));
    try{
      const link=path.join(destination,'example');
      try{fs.symlinkSync(path.join(destination,'gone'),link,process.platform==='win32'?'junction':'dir');}
      catch(e){if(e.code==='EPERM')return;throw e;}
      expect(observeInstalledSkill(destination,'example')).toBe('missing');
    }finally{fs.rmSync(destination,{recursive:true,force:true});}
  });
  it('rejects a SKILL.md symlink escaping the install directory',()=>{
    const destination=fs.mkdtempSync(path.join(os.tmpdir(),'linked-skill-file-'));
    try{
      const installed=path.join(destination,'example');fs.mkdirSync(installed);
      const outside=path.join(destination,'outside.md');fs.writeFileSync(outside,'# Not the installed Skill');
      try{fs.symlinkSync(outside,path.join(installed,'SKILL.md'),'file');}
      catch(error){if(error.code==='EPERM')return;throw error;}
      expect(observeInstalledSkill(destination,'example')).toBe('missing');
    }finally{fs.rmSync(destination,{recursive:true,force:true});}
  });
});
