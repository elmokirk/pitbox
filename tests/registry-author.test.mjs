import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
describe('local author provenance',()=>{
  it('shows canonical authors and optional handles without inferring ownership from layer',()=>{
    const root=createWorkspaceFixture();
    try{
      const manifest=path.join(root,'skills','active','meta','sample-helper','skill.yaml');
      fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('author: example','author: other-author').replace('layer: external','layer: internal\n  origin: skillify\n  author_handle: public-handle\n  ingested_at: 2026-10-29T18:48:57.381Z'));
      const skill=path.join(root,'skills','active','meta','sample-helper','SKILL.md');
      fs.writeFileSync(skill,fs.readFileSync(skill,'utf8').replace('author: example','author: other-author'));
      const run=spawnSync(process.execPath,[cli,'registry','report','--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
      expect(run.status,run.stderr).toBe(0);
      const rows=JSON.parse(fs.readFileSync(path.join(root,'registry','install-status.json'),'utf8')).skills;
      expect(rows.find(row=>row.name==='sample-skill')).toMatchObject({author:'example',description:'Synthetic fixture skill.',layer:'external',author_handle:null});
      expect(rows.find(row=>row.name==='sample-helper')).toMatchObject({author:'other-author',layer:'internal',author_handle:'public-handle',origin:'skillify',added:'2026-10-29T18:48:57.381Z',origin_url:'https://github.com/example/skills'});
      // Added date and source URL come from provenance; a missing ingest time stays null.
      expect(rows.find(row=>row.name==='sample-skill')).toMatchObject({added:null,origin_url:'https://github.com/example/skills'});
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});
