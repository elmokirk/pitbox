import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {expect,it} from 'vitest';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {tempDir,removeTemps,runCli} from './fixtures/stranger.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));

it.each([2,20])('retries a busy edit-directory rename and preserves reviewed bytes on failure (%i)',busy=>{
  const root=createWorkspaceFixture(),home=tempDir();
  const args=['edit','sample-skill','--description','Reviewed busy-directory edit'];
  try{
    const preview=runCli(cli,root,[...args,'--json'],home);
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    const ref=JSON.parse(preview.stdout).data.plan_ref,dir=path.join(root,'skills/active/meta/sample-skill');
    const originalSkill=fs.readFileSync(path.join(dir,'SKILL.md'),'utf8'),originalManifest=fs.readFileSync(path.join(dir,'skill.yaml'),'utf8');
    const program=[
      "import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';",
      'const target='+JSON.stringify(dir)+',original=fs.renameSync;let blocked=0;',
      "fs.renameSync=(from,to)=>{if(path.resolve(from)===target&&blocked++<"+busy+")throw Object.assign(new Error('fixture directory busy'),{code:'EPERM'});return original(from,to);};",
      'process.argv='+JSON.stringify([process.execPath,cli,...args,'--yes','--expect',ref,'--json'])+';',
      'await import(pathToFileURL('+JSON.stringify(cli)+').href);'
    ].join('\n');
    const result=spawnSync(process.execPath,['--input-type=module','-e',program],{
      cwd:root,env:{...process.env,HOME:home,USERPROFILE:home,PITBOX_ROOT:root},encoding:'utf8',timeout:60000
    });
    expect(result.status,result.stdout+result.stderr).toBe(busy===2?0:1);
    if(busy===2){
      expect(JSON.parse(result.stdout).ok).toBe(true);
      expect(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8')).toContain('Reviewed busy-directory edit');
      expect(fs.readFileSync(path.join(dir,'skill.yaml'),'utf8')).toContain('version: 1.0.1');
    }else{
      expect(JSON.parse(result.stdout).errors[0].code).toBe('EPERM');
      expect(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8')).toBe(originalSkill);
      expect(fs.readFileSync(path.join(dir,'skill.yaml'),'utf8')).toBe(originalManifest);
    }
    expect(fs.readdirSync(path.join(root,'registry/_edits')).filter(name=>name.startsWith('swap-'))).toEqual([]);
  }finally{fs.rmSync(root,{recursive:true,force:true});removeTemps();}
});
