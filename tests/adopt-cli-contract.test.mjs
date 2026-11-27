import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));

describe('adopting one installed ungoverned Skill',()=>{
  it('lists and previews it before copying without changing its installed source',()=>{
    const workspace=createWorkspaceFixture();
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-harness-home-'));
    try{
      const installed=path.join(home,'.agents','skills','ungoverned-example');fs.mkdirSync(installed,{recursive:true});
      fs.writeFileSync(path.join(installed,'SKILL.md'),'---\nname: ungoverned-example\ndescription: Synthetic installed Skill.\n---\n# Example\n');
      const env={...process.env,PITBOX_ROOT:workspace,HOME:home,USERPROFILE:home};
      const invoke=(...args)=>spawnSync(process.execPath,[cli,'adopt',...args],{encoding:'utf8',env,timeout:10000});
      const inventory=invoke('--json');
      expect(inventory.status).toBe(0);
      expect(JSON.parse(inventory.stdout).data.candidates.some(candidate=>candidate.name==='ungoverned-example')).toBe(true);
      const preview=invoke('ungoverned-example','--json');
      expect(preview.status,preview.stdout+preview.stderr).toBe(0);
      expect(JSON.parse(preview.stdout).plan[0].target).toContain('skills/inbox/knowledge/ungoverned-example');
      expect(invoke('ungoverned-example').status).toBe(0);
      const approved=invoke('ungoverned-example','--yes','--json');
      expect(approved.status,approved.stdout+approved.stderr).toBe(0);
      expect(JSON.parse(approved.stdout).actions[0].target).toBe('ungoverned-example');
      expect(fs.existsSync(path.join(workspace,'skills','inbox','knowledge','ungoverned-example','SKILL.md'))).toBe(true);
      expect(fs.readFileSync(path.join(workspace,'skills/inbox/knowledge/ungoverned-example/skill.yaml'),'utf8')).toMatch(/^lifecycle: inbox$/m);
      expect(fs.existsSync(path.join(installed,'SKILL.md'))).toBe(true);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  },20000);
});
