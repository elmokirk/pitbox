import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {atomicWriteFile} from '../scripts/lib/concurrency.mjs';
import {removePath} from '../scripts/lib/fs-safe.mjs';
import {writeYaml} from '../scripts/lib/workspace.mjs';

const dirs=[];
afterEach(()=>{
  vi.restoreAllMocks();
  for(const dir of dirs.splice(0))removePath(dir,{recursive:true,force:true});
});

describe('atomicWriteFile failure handling',()=>{
  it('leaves no temp file behind when the final rename fails',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atomic-fail-'));
    dirs.push(dir);
    const target=path.join(dir,'occupied');
    fs.mkdirSync(target);
    expect(()=>atomicWriteFile(target,'x')).toThrow();
    expect(fs.readdirSync(dir)).toEqual(['occupied']);
  });

  it('keeps the previous YAML bytes when replacing the projection fails',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yaml-atomic-'));
    dirs.push(dir);
    const target=path.join(dir,'skills.yaml');
    fs.writeFileSync(target,'skills: []\n');
    vi.spyOn(fs,'renameSync').mockImplementationOnce(()=>{throw new Error('injected rename failure');});
    expect(()=>writeYaml(target,{skills:[{name:'example'}]})).toThrow('injected rename failure');
    expect(fs.readFileSync(target,'utf8')).toBe('skills: []\n');
    expect(fs.readdirSync(dir)).toEqual(['skills.yaml']);
  });
});
