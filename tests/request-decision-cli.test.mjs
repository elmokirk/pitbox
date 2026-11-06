import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));

describe('request decision preserves the original draft',()=>{
  it('blocks legacy removal approval, explains missing targets, and still permits rejection',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-legacy-request-'));
    try{
      const requests=path.join(root,'registry/_requests');fs.mkdirSync(requests,{recursive:true});
      fs.writeFileSync(path.join(root,'registry/skills.yaml'),'product: pitbox\nskills: []\n');
      const file=path.join(requests,'req-legacy.json');
      fs.writeFileSync(file,JSON.stringify({id:'req-legacy',skill:'your-skill',action:'unsync',status:'pending',requested_at:new Date().toISOString()}));
      const invoke=action=>spawnSync(process.execPath,[cli,'requests',action,'req-legacy','--yes','--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
      const approve=invoke('approve');
      expect(approve.status).toBe(1);
      expect(JSON.parse(approve.stdout).errors[0].message).toContain('re-request with targets');
      expect(JSON.parse(fs.readFileSync(file,'utf8')).status).toBe('pending');
      expect(invoke('deny').status).toBe(0);
      expect(JSON.parse(fs.readFileSync(file,'utf8')).status).toBe('denied');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('retains submitted files and questions after CLI approval',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-approval-'));
    try{
      const registry=path.join(root,'registry');
      const requests=path.join(registry,'_requests');
      fs.mkdirSync(requests,{recursive:true});
      fs.writeFileSync(path.join(registry,'skills.yaml'),'product: pitbox\nskills: []\n');
      fs.writeFileSync(path.join(registry,'harnesses.yaml'),'harnesses: {}\n');
      const original={id:'prop-test-1',skill:'new-draft',action:'propose',status:'pending',requested_at:new Date().toISOString(),files:[{path:'SKILL.md',content:'---\nname: new-draft\ndescription: Review synthetic notes.\n---\n'}],questions:[{q:'Who owns this?'}]};
      const file=path.join(requests,original.id+'.json');
      fs.writeFileSync(file,JSON.stringify(original));
      const preview=spawnSync(process.execPath,[cli,'requests','approve',original.id,'--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root}});
      expect(JSON.parse(preview.stdout).plan.map(step=>step.type)).toEqual(['apply','projection','projection']);
      const unconfirmed=spawnSync(process.execPath,[cli,'requests','approve',original.id],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root}});
      expect(unconfirmed.status).toBe(0);
      expect(unconfirmed.stdout).toMatch(/^PLAN apply:/m);
      expect(unconfirmed.stdout).toMatch(/^Next: pitbox requests approve /m);
      expect(JSON.parse(fs.readFileSync(file,'utf8')).status).toBe('pending');
      const result=spawnSync(process.execPath,[cli,'requests','approve',original.id,'--answers','Owner reviewed','--yes','--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root}});
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout).ok).toBe(true);
      const saved=JSON.parse(fs.readFileSync(file,'utf8'));
      expect(saved.status).toBe('approved');
      expect(saved.files).toEqual(original.files);
      expect(saved.questions).toEqual(original.questions);
      expect(saved.answers).toContain('Owner reviewed');
      const invalid=spawnSync(process.execPath,[cli,'requests','approve','../outside','--yes','--json'],{encoding:'utf8',env:{...process.env,PITBOX_ROOT:root}});
      expect(invalid.status).not.toBe(0);
      expect(JSON.parse(invalid.stdout).errors[0].message).toContain('invalid request ID');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});
