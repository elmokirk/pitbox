import {afterAll,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {leakScan} from '../scripts/commands/export.mjs';

const base=fs.mkdtempSync(path.join(os.tmpdir(),'ui-scan-'));
afterAll(()=>fs.rmSync(base,{recursive:true,force:true}));
const scan=(rel,text,options={})=>{
  const abs=path.join(base,'payload.txt');fs.writeFileSync(abs,text);
  return leakScan([{rel,abs}],options).errors.map(error=>error.code);
};
describe('shipped UI leak boundary',()=>{
  it('scans built UI bytes while rejecting every node_modules path',()=>{
    expect(scan('ui/server/api/registry.get.ts','safe')).toEqual([]);
    expect(scan('ui/.output/server/node_modules/example/index.js','safe')).toContain('leak-l2-path');
    expect(scan('ui/node_modules/example/index.js','safe')).toContain('leak-l2-path');
    expect(scan('ui/.output/server/chunks/app.mjs','owner-private-term',{denyTerms:['owner-private-term']})).toContain('leak-deny-term');
  });
  it('confines exact upstream attribution exceptions and still checks secrets and paths',()=>{
    const address=['author','upstream.dev'].join('@');
    const emailAllow=[{glob:'ui/.output/server/chunks/example.mjs',addresses:[address]}];
    expect(scan('ui/.output/server/chunks/example.mjs',address,{emailAllow})).toEqual([]);
    expect(scan('ui/.output/server/chunks/app.mjs',address,{emailAllow})).toContain('leak-email');
    expect(scan('ui/.output/server/chunks/example.mjs',['other','upstream.dev'].join('@'),{emailAllow})).toContain('leak-email');
    expect(scan('ui/.output/server/chunks/example.mjs',['C:','Users','private-owner','secret.txt'].join('\\'),{emailAllow})).toContain('leak-home-path');
  });
});
