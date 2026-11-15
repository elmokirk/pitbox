import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import {extractZipSafe,ZipExtractError,isZipMagic} from '../scripts/lib/zip.mjs';

import {buildZip} from './fixtures/zip.mjs';

let tmp;
beforeEach(()=>{tmp=fs.mkdtempSync(path.join(os.tmpdir(),'zip-test-'));});
afterEach(()=>{fs.rmSync(tmp,{recursive:true,force:true});});

describe('extractZipSafe',()=>{
  it('rejects Unix symlink entries instead of importing their link target as text',()=>{
    const zip=path.join(tmp,'link.skill');
    fs.writeFileSync(zip,buildZip([{name:'SKILL.md',data:'outside',symlink:true}]));
    expect(()=>extractZipSafe(zip,path.join(tmp,'out'))).toThrow(/symlink/i);
  });
  it('refuses compressed input above the default 50 MiB bound before reading it',()=>{
    const zip=path.join(tmp,'large.zip');
    fs.writeFileSync(zip,buildZip([{name:'SKILL.md',data:'fixture'}]));
    fs.truncateSync(zip,50*1024*1024+1);
    expect(()=>extractZipSafe(zip,path.join(tmp,'out'))).toThrow(/52428800 byte input limit/);
  });
  it('extracts a simple stored zip',()=>{
    const zip=path.join(tmp,'a.zip');
    fs.writeFileSync(zip,buildZip([{name:'SKILL.md',data:'---\nname: x\n---\n'},{name:'lib/readme.txt',data:'hi'}]));
    const dest=path.join(tmp,'out');
    const made=extractZipSafe(zip,dest);
    expect(made).toBe(2);
    expect(fs.readFileSync(path.join(dest,'SKILL.md'),'utf8')).toContain('name: x');
    expect(fs.readFileSync(path.join(dest,'lib','readme.txt'),'utf8')).toBe('hi');
  });

  it('REGRESSION: backslash entry names create directories, not backslash-named files',()=>{
    // Real bug: Windows-produced zips carry "dir\\sub\\" directory entries with
    // backslashes; before the fix these could surface as files named with '\\'.
    const zip=path.join(tmp,'bs.zip');
    fs.writeFileSync(zip,buildZip([
      {name:'my-tools-v2/skills/'},
      {name:'my-tools-v2/skills/SKILL.md',data:'---\nname: t\n---\n'},
      {name:'my-tools-v2/assets/data.json',data:'{}'}
    ]),{useBackslashes:true});
    const dest=path.join(tmp,'out-bs');
    extractZipSafe(zip,dest);
    // SKILL.md must land INSIDE the nested directory
    expect(fs.statSync(path.join(dest,'my-tools-v2','skills','SKILL.md')).isFile()).toBe(true);
    expect(fs.statSync(path.join(dest,'my-tools-v2','assets','data.json')).isFile()).toBe(true);
    // no file/dir named with a literal backslash anywhere
    const walk=(d)=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>{
      if(e.name.includes('\\'))throw new Error(`backslash-named entry: ${e.name}`);
      const p=path.join(d,e.name);
      return e.isDirectory()?walk(p):[p];
    });
    expect(walk(dest).length).toBe(2);
  });

  it('REGRESSION: backslash directory entry "my-tools-v2\\skills\\" creates a DIRECTORY',()=>{
    const zip=path.join(tmp,'bsdir.zip');
    fs.writeFileSync(zip,buildZip([
      {name:'my-tools-v2/skills/'},
      {name:'my-tools-v2/skills/SKILL.md',data:'---\nname: t\n---\n'}
    ]),{useBackslashes:true});
    const dest=path.join(tmp,'out-bsdir');
    extractZipSafe(zip,dest);
    expect(fs.statSync(path.join(dest,'my-tools-v2','skills')).isDirectory()).toBe(true);
    expect(fs.statSync(path.join(dest,'my-tools-v2','skills','SKILL.md')).isFile()).toBe(true);
  });

  it('rejects zip-slip traversal entries',()=>{
    const zip=path.join(tmp,'evil.zip');
    fs.writeFileSync(zip,buildZip([{name:'../evil.txt',data:'nope'}]));
    const dest=path.join(tmp,'out-slip');
    expect(()=>extractZipSafe(zip,dest)).toThrow(ZipExtractError);
    expect(fs.existsSync(path.join(tmp,'evil.txt'))).toBe(false);
    expect(fs.existsSync(path.join(dest,'evil.txt'))).toBe(false);
  });

  it('rejects absolute path entries',()=>{
    const zip=path.join(tmp,'abs.zip');
    fs.writeFileSync(zip,buildZip([{name:'C:/Windows/evil.txt',data:'nope'}]));
    const dest=path.join(tmp,'out-abs');
    // 'C:' fails the safe-name character gate -> filtered -> no extractable entries
    expect(()=>extractZipSafe(zip,dest)).toThrow(ZipExtractError);
  });

  it('skips __MACOSX and ._ resource entries',()=>{
    const zip=path.join(tmp,'mac.zip');
    fs.writeFileSync(zip,buildZip([
      {name:'SKILL.md',data:'---\nname: x\n---\n'},
      {name:'__MACOSX/SKILL.md._metadata',data:'junk'},
      {name:'lib/._icon.png',data:'junk'},
      {name:'lib/icon.png',data:'png'}
    ]));
    const dest=path.join(tmp,'out-mac');
    const made=extractZipSafe(zip,dest);
    expect(made).toBe(2);
    expect(fs.existsSync(path.join(dest,'__MACOSX'))).toBe(false);
    expect(fs.readdirSync(path.join(dest,'lib'))).toEqual(['icon.png']);
  });

  it('fails on non-zip content',()=>{
    const zip=path.join(tmp,'fake.zip');
    fs.writeFileSync(zip,'this is not a zip');
    expect(()=>extractZipSafe(zip,path.join(tmp,'o'))).toThrow(ZipExtractError);
  });

  it('enforces entry cap (zip-bomb guard, RT2-17 partial)',()=>{
    const zip=path.join(tmp,'many.zip');
    fs.writeFileSync(zip,buildZip(Array.from({length:5},(_,i)=>({name:`f${i}.txt`,data:'x'}))));
    expect(()=>extractZipSafe(zip,path.join(tmp,'o2'),{maxEntries:2})).toThrow(ZipExtractError);
  });

  it('isZipMagic detects PK header',()=>{
    const zip=path.join(tmp,'m.zip');
    fs.writeFileSync(zip,buildZip([{name:'a.txt',data:'x'}]));
    expect(isZipMagic(zip)).toBe(true);
    const fake=path.join(tmp,'fake.zip');
    fs.writeFileSync(fake,'this is not a zip');
    expect(isZipMagic(fake)).toBe(false);
  });
});
