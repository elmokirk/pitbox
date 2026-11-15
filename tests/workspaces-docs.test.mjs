import {it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

it('proves the documented discovery order in an isolated home without touching agent folders',()=>{
  const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-workspace-guide-')));
  const home=path.join(base,'home'),fallback=path.join(home,'pitbox');
  const outer=path.join(base,'work'),nearest=path.join(outer,'nested'),cwd=path.join(nearest,'child');
  const explicit=path.join(base,'explicit'),outside=path.join(base,'outside');
  const mark=dir=>{
    fs.mkdirSync(path.join(dir,'registry'),{recursive:true});
    fs.writeFileSync(path.join(dir,'registry/skills.yaml'),'product: pitbox\n');
  };
  try{
    for(const dir of [fallback,outer,nearest,explicit])mark(dir);
    for(const dir of [cwd,outside])fs.mkdirSync(dir,{recursive:true});
    const moduleUrl=new URL('../scripts/lib/workspace-root.mjs',import.meta.url).href;
    const resolve=(start,override='')=>{
      const result=spawnSync(process.execPath,['--input-type=module','-e',
        `import {resolveWorkspace} from ${JSON.stringify(moduleUrl)};console.log(JSON.stringify(resolveWorkspace()));`],
      {cwd:start,env:{...process.env,HOME:home,USERPROFILE:home,PITBOX_ROOT:override},encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);return JSON.parse(result.stdout);
    };
    expect(resolve(cwd,explicit)).toEqual({root:explicit});
    const invalid=resolve(cwd,outside);
    expect(invalid.root).toBeNull();expect(invalid.error).toContain('is not a Pitbox workspace');
    expect(resolve(cwd)).toEqual({root:nearest});
    fs.writeFileSync(path.join(nearest,'registry/skills.yaml'),'product: another-tool\n');
    expect(resolve(cwd)).toEqual({root:outer});
    expect(resolve(outside)).toEqual({root:fallback});
    fs.unlinkSync(path.join(fallback,'registry/skills.yaml'));
    mark(path.join(home,'.pitbox'));
    expect(resolve(outside)).toEqual({root:null});
  }finally{fs.rmSync(base,{recursive:true,force:true});}
});
