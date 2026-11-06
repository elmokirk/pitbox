import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {packPlan} from '../scripts/lib/packs.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
function run(root,...args){
  const result=spawnSync(process.execPath,[cli,...args,'--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
  return {status:result.status,body:JSON.parse(result.stdout),stderr:result.stderr};
}

describe('local frontend CLI prerequisites',()=>{
  it('accepts an explicitly empty Pack description and can clear a stored description',()=>{
    const root=createWorkspaceFixture();
    try{
      const preview=run(root,'pack','create','your-pack','--members','sample-skill','--description','');
      expect(preview.status,JSON.stringify(preview.body)).toBe(0);
      expect(preview.body.plan[0].pack.description).toBe('');
      expect(run(root,'pack','create','your-pack','--members','sample-skill','--description','','--expect',preview.body.data.plan_ref,'--yes').status).toBe(0);
      const update=run(root,'pack','update','your-pack','--members','sample-skill','--description','Notes');
      expect(run(root,'pack','update','your-pack','--members','sample-skill','--description','Notes','--expect',update.body.data.plan_ref,'--yes').status).toBe(0);
      const clear=run(root,'pack','update','your-pack','--members','sample-skill','--description','');
      expect(run(root,'pack','update','your-pack','--members','sample-skill','--description','','--expect',clear.body.data.plan_ref,'--yes').status).toBe(0);
      expect(run(root,'pack','show','your-pack').body.data.pack.description).toBe('');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('returns the exact request draft without file-system metadata or another request',()=>{
    const root=createWorkspaceFixture();
    try{
      const dir=path.join(root,'registry','_requests');fs.mkdirSync(dir);
      const draft={id:'req-1',action:'propose',skill:'your-skill',status:'pending',files:[{path:'SKILL.md',content:'exact\nbytes'}],questions:[{q:'Why?'}],answers:['because'],provenance:{origin_tool:'agent'},requested_by:'owner'};
      fs.writeFileSync(path.join(dir,'req-1.json'),JSON.stringify(draft));
      fs.writeFileSync(path.join(dir,'req-2.json'),JSON.stringify({...draft,id:'req-2',files:[{content:'private other'}]}));
      expect(run(root,'requests','show','req-1').body.data.request).toEqual(draft);
      expect(JSON.stringify(run(root,'requests','show','req-1').body)).not.toContain('private other');
      expect(run(root,'requests','show','../req-2').status).not.toBe(0);
      expect(run(root,'requests','show','req-3').status).not.toBe(0);
      fs.writeFileSync(path.join(dir,'wrong.json'),JSON.stringify(draft));
      expect(run(root,'requests','show','wrong').status).not.toBe(0);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('activates only the reviewed governed unit and rejects stale bytes',()=>{
    const root=createWorkspaceFixture();
    try{
      const src=path.join(root,'skills','active','meta','sample-skill');
      const staged=path.join(root,'skills','in-progress','meta','sample-skill');
      fs.mkdirSync(path.dirname(staged),{recursive:true});fs.renameSync(src,staged);
      const manifest=path.join(staged,'skill.yaml');fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('lifecycle: active','lifecycle: in-progress'));
      const plan=run(root,'activate','sample-skill');expect(plan.status).toBe(0);
      fs.appendFileSync(manifest,'\n# changed');
      expect(run(root,'activate','sample-skill','--expect',plan.body.data.plan_ref,'--yes').status).not.toBe(0);
      const fresh=run(root,'activate','sample-skill');
      const applied=run(root,'activate','sample-skill','--expect',fresh.body.data.plan_ref,'--yes');
      expect(applied.status,JSON.stringify(applied.body)).toBe(0);
      expect(fs.existsSync(staged)).toBe(false);
      expect(fs.readFileSync(path.join(root,'skills','active','meta','sample-skill','skill.yaml'),'utf8')).toContain('lifecycle: active');
      expect(fs.readFileSync(path.join(root,'skills','active','meta','sample-helper','skill.yaml'),'utf8')).toContain('lifecycle: active');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('persists explicit Packs with optimistic revision and preserves missing members',()=>{
    const root=createWorkspaceFixture();
    try{
      const flags=['--members','sample-skill,missing-skill','--description','Example'];
      const preview=run(root,'pack','create','your-pack',...flags);
      expect(preview.body.plan[0].missing_members).toEqual(['missing-skill']);
      expect(run(root,'pack','create','your-pack',...flags,'--expect',preview.body.data.plan_ref,'--yes').status).toBe(0);
      expect(run(root,'pack','show','your-pack').body.data.pack.missing_members).toEqual(['missing-skill']);
      expect(run(root,'pack','update','your-pack','--members','sample-helper','--expect',preview.body.data.plan_ref,'--yes').status).not.toBe(0);
      expect(run(root,'pack','create','another-pack','--members','sample-helper,sample-helper').status).not.toBe(0);
      const update=run(root,'pack','update','your-pack','--members','sample-helper');
      const other=run(root,'pack','create','another-pack','--members','sample-helper');
      expect(run(root,'pack','create','another-pack','--members','sample-helper','--expect',other.body.data.plan_ref,'--yes').status).toBe(0);
      expect(run(root,'pack','update','your-pack','--members','sample-helper','--expect',update.body.data.plan_ref,'--yes').status).not.toBe(0);
      const revised=run(root,'pack','update','your-pack','--members','sample-helper');
      expect(run(root,'pack','update','your-pack','--members','sample-helper','--expect',revised.body.data.plan_ref,'--yes').status).toBe(0);
      expect(run(root,'pack','show','your-pack').body.data.pack.members).toEqual(['sample-helper']);
      expect(run(root,'pack','show','another-pack').body.data.pack.members).toEqual(['sample-helper']);
      expect(fs.existsSync(path.join(root,'skills','active','meta','sample-helper','SKILL.md'))).toBe(true);
      const deletion=run(root,'pack','delete','your-pack');
      expect(run(root,'pack','delete','your-pack','--expect',deletion.body.data.plan_ref,'--yes').status).toBe(0);
      expect(run(root,'pack','show','your-pack').status).not.toBe(0);
      expect(fs.existsSync(path.join(root,'skills','active','meta','sample-skill','skill.yaml'))).toBe(true);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('rejects a bundle member selected beside its own root',()=>{
    const root=createWorkspaceFixture();
    try{
      const synthetic=[
        {manifest:{name:'your-library',artifact_type:'library',library:null}},
        {manifest:{name:'your-member',artifact_type:'skill',library:'your-library'}}
      ];
      expect(packPlan(root,'create','your-pack',{members:['your-library'],description:''},synthetic).pack.members).toEqual(['your-library']);
      expect(()=>packPlan(root,'create','your-pack',{members:['your-library','your-member'],description:''},synthetic)).toThrow('overlaps its bundle root');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('scopes sync and deactivation plans to selected names and rejects stale approval',()=>{
    const root=createWorkspaceFixture();
    try{
      const sync=run(root,'sync-all','--skills','sample-skill','--target','agents');
      expect(sync.status,JSON.stringify(sync.body)).toBe(0);
      expect(sync.body.plan.flatMap(p=>p.skills)).toEqual(['sample-skill']);
      expect(run(root,'sync-all','--skills','sample-skill','--target','agents','--expect','stale','--yes').status).not.toBe(0);
      const deactivate=run(root,'deactivate-selected','--skills','sample-skill,sample-helper');
      expect(deactivate.status,JSON.stringify(deactivate.body)).toBe(0);
      expect(deactivate.body.plan.map(p=>p.name)).toEqual(['sample-skill','sample-helper']);
      expect(run(root,'deactivate-selected','--skills','sample-skill,sample-helper','--expect','stale','--yes').status).not.toBe(0);
      expect(fs.existsSync(path.join(root,'private','local','sync-runs'))).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('writes a per-skill deactivation receipt and resumes only unattempted entries',()=>{
    const root=createWorkspaceFixture();
    try{
      const names=['--skills','sample-skill,sample-helper'];
      const preview=run(root,'deactivate-selected',...names);
      const first=run(root,'deactivate-selected',...names,'--max-batches','1','--expect',preview.body.data.plan_ref,'--yes');
      expect(first.status,JSON.stringify(first.body)).toBe(0);
      expect(first.body.data.pending).toBe(1);
      expect(first.body.actions).toMatchObject([{name:'sample-skill',result:'completed'}]);
      const id=first.body.data.run_id;
      expect(run(root,'deactivate-selected','--status',id).body.data.outcomes[1]).toBeNull();
      const second=run(root,'deactivate-selected','--resume',id,'--yes');
      expect(second.status,JSON.stringify(second.body)).toBe(0);
      expect(second.body.data.pending).toBe(0);
      expect(second.body.actions.map(item=>item.name)).toEqual(['sample-skill','sample-helper']);
      expect(fs.readFileSync(path.join(root,'skills','active','meta','sample-helper','skill.yaml'),'utf8')).toContain('lifecycle: in-progress');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('reports a blocked selected deactivation without changing the blocked skill',()=>{
    const root=createWorkspaceFixture();
    try{
      const leftover=path.join(root,'.agents','skills','_disabled-sample-helper');fs.mkdirSync(leftover,{recursive:true});
      const preview=run(root,'deactivate-selected','--skills','sample-skill,sample-helper');
      expect(preview.body.plan[1].skip_reason).toContain('_disabled-');
      const result=run(root,'deactivate-selected','--skills','sample-skill,sample-helper','--expect',preview.body.data.plan_ref,'--yes');
      expect(result.status,JSON.stringify(result.body)).toBe(0);
      expect(result.body.actions.map(a=>a.result)).toEqual(['completed','skipped']);
      expect(fs.readFileSync(path.join(root,'skills','active','meta','sample-helper','skill.yaml'),'utf8')).toContain('lifecycle: active');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('preserves a divergent manual same-name copy during selected deactivation',()=>{
    const root=createWorkspaceFixture();
    try{
      const copy=path.join(root,'.agents','skills','sample-skill');fs.mkdirSync(copy,{recursive:true});
      fs.writeFileSync(path.join(copy,'SKILL.md'),'---\nname: sample-skill\n---\nManual copy');
      const plan=run(root,'deactivate-selected','--skills','sample-skill');
      expect(plan.body.plan[0].skip_reason).toContain('divergent');
      const result=run(root,'deactivate-selected','--skills','sample-skill','--expect',plan.body.data.plan_ref,'--yes');
      expect(result.body.actions[0].result).toBe('skipped');
      expect(fs.readFileSync(path.join(copy,'SKILL.md'),'utf8')).toContain('Manual copy');
      expect(fs.readFileSync(path.join(root,'skills','active','meta','sample-skill','skill.yaml'),'utf8')).toContain('lifecycle: active');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('executes only selected sync skills through a fake installer and records per-skill status',()=>{
    const root=createWorkspaceFixture();
    try{
      const bin=path.join(root,'bin');fs.mkdirSync(bin);
      const file=path.join(bin,process.platform==='win32'?'npx-cli.js':'npx');
      fs.writeFileSync(file,"#!/usr/bin/env node\nconst fs=require('node:fs'),path=require('node:path');const a=process.argv.slice(process.argv[2]==='--prefix'?4:2),src=a[2],names=a.slice(a.indexOf('-s')+1,a.indexOf('-a'));for(const n of names){const dest=path.join(process.env.HOME,'.agents','skills',n);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.cpSync(path.join(src,n),dest,{recursive:true});}\n");
      if(process.platform!=='win32')fs.chmodSync(file,0o755);
      const env={...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root,...(process.platform==='win32'?{PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin}:{PATH:`${bin}${path.delimiter}${process.env.PATH}`})};
      const invoke=(...args)=>{
        const result=spawnSync(process.execPath,[cli,'sync-all','--skills','sample-skill','--target','agents',...args,'--json'],{encoding:'utf8',env});
        return {status:result.status,body:JSON.parse(result.stdout)};
      };
      const preview=invoke();
      const applied=invoke('--expect',preview.body.data.plan_ref,'--yes');
      expect(applied.status,JSON.stringify(applied.body)).toBe(0);
      expect(applied.body.data.skill_results).toMatchObject([{name:'sample-skill',target:'agents',result:'completed'}]);
      expect(fs.existsSync(path.join(root,'.agents','skills','sample-skill','SKILL.md'))).toBe(true);
      expect(fs.existsSync(path.join(root,'.agents','skills','sample-helper'))).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});
