import { describe, expect, it } from 'vitest';
import {requireOwnerTerms,assertUiEntry,reportLeakFindings,parsePackManifest} from '../scripts/lib/pack-ui-checks.mjs';
import {leakScan} from '../scripts/commands/export.mjs';
import fs from 'node:fs';
import {runtimeDependencyGuard} from '../ui/scripts/runtime-dependency-guard.mjs';

describe('npm pack manifest',()=>{
  const packed={name:'@pitbox/cli',filename:'pitbox-cli-0.1.0.tgz',size:100,unpackedSize:200,files:[{path:'package.json',size:50}]};
  for(const format of ['array','map']){
    const wrap=manifest=>JSON.stringify(format==='array'?[manifest]:{'@pitbox/cli':manifest});
    it(`accepts exactly one Pitbox manifest in the npm ${format}`,()=>{
      expect(parsePackManifest(wrap(packed))).toEqual(packed);
      // The caller still receives sizes and every path for budget/content/leak checks.
      const large={...packed,size:6000000,files:[...packed.files,{path:'private/fixture.txt',size:1}]};
      expect(parsePackManifest(wrap(large))).toEqual(large);
    });
    it.each([
      {name:'another-package'}, {filename:'../pitbox.tgz'}, {filename:'bad\nname.tgz'},
      {size:undefined}, {size:-1}, {unpackedSize:'200'}, {unpackedSize:null},
      {files:undefined}, {files:{}}, {files:[]}, {files:[null]}, {files:[{}]},
      {files:[{path:'package.json',size:-1}]}, {files:[{path:'package.json',size:'50'}]},
      ...['','/absolute','../outside','a/../outside','a\\outside','a//b','a/./b','C:outside','bad\npath'].map(file=>({files:[{path:file,size:1}]})),
      {files:[...packed.files,...packed.files]}
    ])(`rejects malformed fields in the npm ${format}: %j`,change=>{
      expect(()=>parsePackManifest(wrap({...packed,...change}))).toThrow(/npm pack manifest/);
    });
  }
  it.each(['not json','null','"pitbox"','[]','{}',JSON.stringify([packed,packed]),
    JSON.stringify({other:packed}),JSON.stringify({'@pitbox/cli':packed,other:packed}),JSON.stringify(packed)
  ])('rejects invalid, empty, foreign or ambiguous output: %s',json=>{
    expect(()=>parsePackManifest(json)).toThrow();
  });
});

describe('UI release checks',()=>{
  it('uses exact product attribution policy instead of a whole-license exception',()=>{
    const pack=fs.readFileSync(new URL('../scripts/pack-ui.mjs',import.meta.url),'utf8');
    expect(pack).toContain('productAttribution:true');
    expect(pack).not.toMatch(/scanAllow\s*:/);
  });
  it('R3.2 emits only rule codes and counts for mixed-case private findings',()=>{
    for(const term of ['mixed-private','MIXED-PRIVATE','mIxEd-PrIvAtE']){
      const messages=[],scan=leakScan([{rel:`dist/${term}.js`,bytes:Buffer.from(`contact@${term}.test`)}],{denyTerms:['Mixed-Private']});
      reportLeakFindings(scan.errors,message=>messages.push(message));
      expect(messages).toEqual(['leak-deny-term: 2 finding(s)']);
      expect(messages.join()).not.toMatch(/mixed-private/i);
    }
    const pack=fs.readFileSync(new URL('../scripts/pack-ui.mjs',import.meta.url),'utf8');
    expect(pack).toContain('reportLeakFindings(scan.errors)');
    expect(pack).not.toContain('error.message');
  });
  it('fails closed without owner terms for publish or explicit release, but warns locally',()=>{
    for(const env of [{npm_command:'publish'},{PITBOX_RELEASE:'1'}])expect(()=>requireOwnerTerms([],env)).toThrow(/Owner deny terms/);
    expect(()=>requireOwnerTerms(['private-term'],{npm_command:'publish'})).not.toThrow();
    const messages=[];
    requireOwnerTerms([],{},message=>messages.push(message));
    expect(messages.join()).toMatch(/Owner deny terms unavailable/);
  });
  it('refuses an incomplete build before npm pack can inspect it',()=>{
    expect(()=>assertUiEntry('/missing/ui-output')).toThrow(/UI entry/);
  });
  it.each(['node-forge','listhen','braces','micromatch','esbuild','deepmerge'])('rejects %s in client or server bundle modules, including minified output',name=>{
    const guard=runtimeDependencyGuard();
    const bundle={'opaque.js':{type:'chunk',code:'a()',modules:{[`/node_modules/${name}/index.js`]:{renderedLength:3}}}};
    expect(()=>guard.generateBundle({},bundle)).toThrow(name);
    expect(()=>guard.generateBundle({},{'safe.js':{type:'chunk',modules:{'/node_modules/vue/index.js':{renderedLength:3}}}})).not.toThrow();
  });
});
