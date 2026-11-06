import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// PRODUCT.md §9 claims policy: forbidden claims must not appear in user-facing docs.
// PRODUCT.md and planning/ quote the policy and are intentionally not scanned.
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
export const FORBIDDEN=[
  /self[- ]improving skills?/i,
  /skills? improve (themselves|automatically)/i,
  /selbst ?verbessernd/i,
  /systematisch verbessern/i,
  /better (skills )?than (anthropic'?s )?skill-creator/i,
  /besser als (der )?(anthropic )?skill-creator/i,
  /libraries? improve (agent )?quality/i,
  /\b\d{3,}\+ skills\b/i,
];

function markdownFiles(dir){
  if(!fs.existsSync(dir))return [];
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    const p=path.join(dir,e.name);
    return e.isDirectory()?markdownFiles(p):e.name.endsWith('.md')?[p]:[];
  });
}
export function violations(files){
  const out=[];
  for(const f of files){
    const text=fs.readFileSync(f,'utf8');
    for(const re of FORBIDDEN){const m=re.exec(text);if(m)out.push(`${path.relative(root,f)}: "${m[0]}"`);}
  }
  return out;
}

describe('claims policy (PRODUCT.md §9)',()=>{
  it('keeps forbidden claims out of README and product docs',()=>{
    const files=[path.join(root,'README.md'),...markdownFiles(path.join(root,'docs','site')),...markdownFiles(path.join(root,'docs','product'))];
    expect(files.length).toBeGreaterThan(10);
    expect(violations(files)).toEqual([]);
  });
  it('detects an injected forbidden claim',()=>{
    const tmp=path.join(fs.mkdtempSync(path.join(root,'tests','.tmp-claims-')),'x.md');
    try{
      fs.writeFileSync(tmp,'# Launch\nPitbox offers self-improving Skills and 300+ Skills.\n');
      expect(violations([tmp]).length).toBe(2);
    }finally{fs.rmSync(path.dirname(tmp),{recursive:true,force:true});}
  });
});
