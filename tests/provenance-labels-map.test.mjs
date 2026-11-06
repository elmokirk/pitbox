import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const run=(root,...args)=>{const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});return {...result,json:JSON.parse(result.stdout)};};
const labels=(root,name)=>YAML.parse(fs.readFileSync(path.join(root,'skills','active','meta',name,'skill.yaml'),'utf8')).provenance_meta.labels;

describe('provenance set --labels-map',()=>{
  it('binds a single-Skill preview to the actual workspace spelling',()=>{
    const root=createWorkspaceFixture();
    try{
      const preview=run(root,'provenance','set','sample-skill','--labels','design','--json');
      expect(preview.json.plan[0].fields.labels).toBe('design');
      expect(run(root,'provenance','set','sample-helper','--labels','Design','--yes','--json').json.ok).toBe(true);
      const stale=run(root,'provenance','set','sample-skill','--labels','design','--yes','--expect',preview.json.data.plan_ref,'--json');
      expect(stale.json.ok).toBe(false);
      expect(labels(root,'sample-skill')).toBeUndefined();
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('previews per-Skill tags, applies only the reviewed plan and rejects unsafe tags',()=>{
    const root=createWorkspaceFixture();
    try{
      const map=JSON.stringify({'sample-skill':['review',' team a ','review'],'sample-helper':[]});
      const preview=run(root,'provenance','set','--labels-map',map,'--json');
      expect(preview.status,preview.stderr).toBe(0);
      expect(preview.json.plan.filter(item=>item.type==='provenance')).toEqual([{type:'provenance',target:'sample-skill',fields:{labels:['review','team a']}},{type:'provenance',target:'sample-helper',fields:{labels:[]}}]);
      expect(labels(root,'sample-skill')).toBeUndefined();
      expect(run(root,'provenance','set','--labels-map',map,'--yes','--expect','0'.repeat(64),'--json').json.ok).toBe(false);
      const applied=run(root,'provenance','set','--labels-map',map,'--yes','--expect',preview.json.data.plan_ref,'--json');
      expect(applied.json.ok).toBe(true);
      expect(labels(root,'sample-skill')).toEqual(['review','team a']);
      expect(labels(root,'sample-helper')).toEqual([]);
      for(const bad of ['{"sample-skill":["a,b"]}','{"sample-skill":["-x"]}','[]','{"ghost":["x"]}'])expect(run(root,'provenance','set','--labels-map',bad,'--json').json.ok,bad).toBe(false);
      expect(run(root,'provenance','set','--labels-map',map,'--labels','x','--json').json.ok).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});
