import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
function audit(root){
  const run=spawnSync(process.execPath,[cli,'duplicate-audit','--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
  return {status:run.status,body:JSON.parse(run.stdout)};
}

describe('exact duplicate evidence',()=>{
  it('separates shared upstream sources from equal normalized bodies and never mutates source',()=>{
    const root=createWorkspaceFixture();
    try{
      const before=audit(root);
      expect(before.status).toBe(0);
      expect(before.body.data.exact).toEqual([]);
      expect(before.body.data.shared_sources).toHaveLength(1);
      const helper=path.join(root,'skills','active','meta','sample-helper','SKILL.md');
      const other=fs.readFileSync(path.join(root,'skills','active','meta','sample-skill','SKILL.md'),'utf8');
      fs.writeFileSync(helper,other.replace(/^name: sample-skill$/m,'name: sample-helper'));
      const after=audit(root);
      expect(after.status).toBe(0);
      expect(after.body.data.exact.map(group=>group.skills.map(s=>s.name))).toEqual([['sample-helper','sample-skill']]);
      expect(after.body.actions).toEqual([]);
      expect(fs.readFileSync(helper,'utf8')).toContain('sample-helper');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});
