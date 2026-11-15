import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
describe('registry load failures',()=>{
  it.each([
    ['skill.yaml','name: [\nsecret-content: PRIVATE_BODY\n','invalid-manifest','Invalid YAML in skill.yaml.'],
    ['SKILL.md','---\nname: [\nsecret-content: PRIVATE_BODY\n---\n','invalid-frontmatter','Invalid frontmatter in SKILL.md.'],
    ['skill.yaml','x'.repeat(1024*1024+1),'scan-limit','skill.yaml exceeds the 1 MiB read limit.'],
    ['SKILL.md','x'.repeat(1024*1024+1),'scan-limit','SKILL.md exceeds the 1 MiB read limit.']
  ])('reports %s failure case %# alongside healthy Skills',(file,content,code,message)=>{
    const root=createWorkspaceFixture();
    try{
      fs.writeFileSync(path.join(root,'skills/active/meta/sample-helper',file),content);
      const run=spawnSync(process.execPath,[cli,'registry','report','--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
      expect(run.status,run.stderr).toBe(0);
      const report=JSON.parse(run.stdout);
      const projection=JSON.parse(fs.readFileSync(path.join(root,'registry/install-status.json'),'utf8'));
      const failures={total:1,items:[{name:'sample-helper',path:'skills/active/meta/sample-helper',code,message}],truncated:false};
      expect(report.data.load_failures).toEqual(failures);
      expect(projection.load_failures).toEqual(failures);
      expect(projection.skills.find(s=>s.name==='sample-skill')).toMatchObject({name:'sample-skill',version:'1.0.0',description:'Synthetic fixture skill.'});
      expect(JSON.stringify(failures)).not.toContain(root);
      expect(JSON.stringify(projection.load_failures)).not.toContain('PRIVATE_BODY');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });

  it('bounds failures and clears them after a repair',()=>{
    const root=createWorkspaceFixture();
    try{
      for(let i=0;i<55;i++){
        const dir=path.join(root,'skills/active/meta',`broken-${i}`);
        fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'skill.yaml'),'name: [\n');
      }
      const run=()=>spawnSync(process.execPath,[cli,'registry','report','--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
      const first=run();expect(first.status,first.stderr).toBe(0);
      const failures=JSON.parse(first.stdout).data.load_failures;
      expect(failures).toMatchObject({total:55,truncated:true});
      expect(failures.items).toHaveLength(50);
      for(const item of failures.items){expect(item.message.length).toBeLessThanOrEqual(200);expect(item.name.length).toBeLessThanOrEqual(128);expect(item.path.length).toBeLessThanOrEqual(512);}
      for(let i=0;i<55;i++)fs.rmSync(path.join(root,'skills/active/meta',`broken-${i}`),{recursive:true});
      expect(JSON.parse(run().stdout).data.load_failures).toEqual({total:0,items:[],truncated:false});
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});
