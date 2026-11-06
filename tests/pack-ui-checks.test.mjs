import { describe, expect, it } from 'vitest';
import {requireOwnerTerms,assertUiEntry,reportLeakFindings} from '../scripts/lib/pack-ui-checks.mjs';
import {leakScan} from '../scripts/commands/export.mjs';
import fs from 'node:fs';
import {runtimeDependencyGuard} from '../ui/scripts/runtime-dependency-guard.mjs';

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
