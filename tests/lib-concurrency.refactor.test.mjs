import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,describe,expect,it} from 'vitest';
import {atomicWriteFile} from '../scripts/lib/concurrency.mjs';

const dirs=[];
afterEach(()=>{for(const dir of dirs.splice(0))fs.rmSync(dir,{recursive:true,force:true});});

describe('atomicWriteFile failure handling',()=>{
  it('leaves no temp file behind when the final rename fails',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atomic-fail-'));
    dirs.push(dir);
    const target=path.join(dir,'occupied');
    fs.mkdirSync(target);
    expect(()=>atomicWriteFile(target,'x')).toThrow();
    expect(fs.readdirSync(dir)).toEqual(['occupied']);
  });
});
