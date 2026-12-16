import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
function run(root,home,...args){
  const response=spawnSync(process.execPath,[cli,...args,'--json'],{encoding:'utf8',timeout:25000,env:{...process.env,PITBOX_ROOT:root,HOME:home,USERPROFILE:home}});
  return {status:response.status,body:JSON.parse(response.stdout),stderr:response.stderr};
}
const ref=result=>result.body.data.plan_ref;
function archive(body){
  const name=Buffer.from('your-skill/SKILL.md'),data=Buffer.from(body);
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(name.length,26);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(name.length,28);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+data.length,16);
  return Buffer.concat([local,name,data,central,name,end]);
}

describe('UI-bound legacy command plans',()=>{
  it('binds single sync to source bytes, target and installed state before invoking an installer',()=>{
    const root=createWorkspaceFixture();
    try{
      const args=['sync','sample-skill','--target','agents','--require-plan'];
      const preview=run(root,root,...args);
      expect(preview.status).toBe(0);
      expect(ref(preview)).toMatch(/^[0-9a-f]{64}$/);
      const missing=run(root,root,...args,'--yes');expect(missing.status).not.toBe(0);
      const malformed=run(root,root,...args,'--expect','bad','--yes');expect(malformed.status).not.toBe(0);
      const skillFile=path.join(root,'skills','active','meta','sample-skill','SKILL.md');fs.appendFileSync(skillFile,'\nChanged after preview');
      const stale=run(root,root,...args,'--expect',ref(preview),'--yes');
      expect(stale.status).not.toBe(0);
      expect(stale.body.errors[0].message).toContain('Plan changed');
      expect(fs.existsSync(path.join(root,'.agents','skills','sample-skill'))).toBe(false);
      const clean=run(root,root,...args);
      const manual=path.join(root,'.agents','skills','sample-skill');fs.mkdirSync(manual,{recursive:true});
      fs.writeFileSync(path.join(manual,'SKILL.md'),'---\nname: sample-skill\n---\nManual copy');
      expect(run(root,root,...args,'--expect',ref(clean),'--yes').status).not.toBe(0);
      expect(fs.readFileSync(path.join(manual,'SKILL.md'),'utf8')).toContain('Manual copy');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('binds global deactivation to manifest and installation contents',()=>{
    const root=createWorkspaceFixture();
    try{
      const args=['deactivate','sample-skill','--require-plan'];
      const preview=run(root,root,...args);
      expect(ref(preview)).toMatch(/^[0-9a-f]{64}$/);
      expect(run(root,root,...args,'--yes').status).not.toBe(0);
      const mf=path.join(root,'skills','active','meta','sample-skill','skill.yaml');fs.appendFileSync(mf,'\n# concurrent edit');
      expect(run(root,root,...args,'--expect',ref(preview),'--yes').status).not.toBe(0);
      expect(fs.readFileSync(mf,'utf8')).toContain('lifecycle: active');
      const manual=path.join(root,'.agents','skills','sample-skill');fs.mkdirSync(manual,{recursive:true});
      fs.writeFileSync(path.join(manual,'SKILL.md'),'---\nname: sample-skill\n---\nManual copy');
      const blocked=run(root,root,...args);
      expect(blocked.status).not.toBe(0);
      expect(fs.readFileSync(path.join(manual,'SKILL.md'),'utf8')).toContain('Manual copy');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it.each(['sync','sync-all'])('executes %s with its reviewed selection and keeps the installer source',command=>{
    const root=createWorkspaceFixture();
    try{
      const bin=path.join(root,'fake-bin');fs.mkdirSync(bin);
      const file=path.join(bin,'npx-cli.js');
      fs.writeFileSync(file,String.raw`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');
const args=process.argv.slice(process.argv[2]==='--prefix'?4:2);
const source=args[2],name=args[args.indexOf('--skill')+1],home=process.env.HOME;
fs.writeFileSync(path.join(home,'argv.json'),JSON.stringify(args));
const destination=path.join(home,'.agents','skills',name);
fs.mkdirSync(path.dirname(destination),{recursive:true});
fs.cpSync(source,destination,{recursive:true});
const lock={version:3,skills:{[name]:{source,sourceType:'local'}}};
fs.writeFileSync(path.join(home,'.agents','.skill-lock.json'),JSON.stringify(lock));
`);
      const env={...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root,PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin};
      const invoke=(...args)=>{
        const selection=command==='sync'?['sample-skill','--require-plan']:['--skills','sample-skill'];
        const result=spawnSync(process.execPath,[cli,command,...selection,'--target','agents',...args,'--json'],{encoding:'utf8',env});
        return {status:result.status,body:JSON.parse(result.stdout)};
      };
      const preview=invoke();
      const snapshot=path.join(root,'registry','_install-src','sample-skill');
      expect(fs.existsSync(snapshot)).toBe(false);
      const applied=invoke('--expect',ref(preview),'--yes');
      expect(applied.status,JSON.stringify(applied.body)).toBe(0);
      const invocation=command==='sync'?preview.body.data.invocation:preview.body.plan[0].invocation;
      const argv=JSON.parse(fs.readFileSync(path.join(root,'argv.json'),'utf8'));
      expect(argv).toEqual(invocation.slice(1));
      expect(argv[2]).toBe(snapshot);
      const reviewed=fs.readFileSync(path.join(root,'skills','active','meta','sample-skill','SKILL.md'));
      expect(fs.readFileSync(path.join(snapshot,'SKILL.md'))).toEqual(reviewed);
      expect(fs.readFileSync(path.join(root,'.agents','skills','sample-skill','SKILL.md'))).toEqual(reviewed);

      if(command==='sync')expect(applied.body.actions[0].target).toBe('sample-skill');
      expect(fs.existsSync(path.join(root,'.agents','skills','sample-skill','SKILL.md'))).toBe(true);
      expect(fs.existsSync(path.join(root,'.agents','skills','sample-helper'))).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('executes an approved global deactivation without installing anything',()=>{
    const root=createWorkspaceFixture();
    try{
      const args=['deactivate','sample-skill','--require-plan'];
      const preview=run(root,root,...args);
      const applied=run(root,root,...args,'--expect',ref(preview),'--yes');
      expect(applied.status,JSON.stringify(applied.body)).toBe(0);
      expect(applied.body.data.enabledChanged).toBe(true);
      expect(fs.readFileSync(path.join(root,'skills','active','meta','sample-skill','skill.yaml'),'utf8')).toContain('enabled: false');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('binds request decisions to every draft byte, action and answers',()=>{
    const root=createWorkspaceFixture();
    try{
      const dir=path.join(root,'registry','_requests');fs.mkdirSync(dir);
      const file=path.join(dir,'req-1.json');
      fs.writeFileSync(file,JSON.stringify({id:'req-1',skill:'your-skill',action:'propose',status:'pending',files:[{path:'SKILL.md',content:'---\nname: your-skill\ndescription: Test.\n---\nfirst'}],questions:[{q:'Ready?'}]}));
      const args=['requests','approve','req-1','--answers','yes','--require-plan'];
      const preview=run(root,root,...args);
      expect(ref(preview)).toMatch(/^[0-9a-f]{64}$/);
      expect(run(root,root,...args,'--yes').status).not.toBe(0);
      expect(run(root,root,...args,'--expect','wrong','--yes').status).not.toBe(0);
      fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('first','second'));
      expect(run(root,root,...args,'--expect',ref(preview),'--yes').status).not.toBe(0);
      expect(JSON.parse(fs.readFileSync(file,'utf8')).status).toBe('pending');
      const fresh=run(root,root,...args);
      expect(run(root,root,'requests','deny','req-1','--answers','yes','--require-plan','--expect',ref(fresh),'--yes').status).not.toBe(0);
      const accepted=run(root,root,...args,'--expect',ref(fresh),'--yes');
      expect(accepted.status,JSON.stringify(accepted.body)).toBe(0);
      expect(accepted.body.data.request.files[0].content).toContain('second');
      expect(run(root,root,...args,'--expect',ref(fresh),'--yes').status).not.toBe(0);
      fs.writeFileSync(path.join(dir,'req-2.json'),JSON.stringify({id:'req-2',skill:'your-skill',action:'sync',status:'pending',files:[{content:'keep'}]}));
      const deny=run(root,root,'requests','deny','req-2','--require-plan');
      const denied=run(root,root,'requests','deny','req-2','--require-plan','--expect',ref(deny),'--yes');
      expect(denied.status,JSON.stringify(denied.body)).toBe(0);
      expect(JSON.parse(fs.readFileSync(path.join(dir,'req-2.json'),'utf8')).status).toBe('denied');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('binds local ingest to a copy of the source and refuses stale or missing approval without staging',()=>{
    const root=createWorkspaceFixture(),source=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-source-'));
    try{
      const unit=path.join(source,'your-skill');fs.mkdirSync(unit);
      const skillMd=path.join(unit,'SKILL.md');fs.writeFileSync(skillMd,'---\nname: your-skill\ndescription: Synthetic.\n---\n# One\n');
      const args=['ingest-from',source,'--require-plan'];
      const preview=run(root,root,...args);
      expect(preview.status,JSON.stringify(preview.body)).toBe(0);
      expect(ref(preview)).toMatch(/^[0-9a-f]{64}$/);
      expect(run(root,root,...args,'--yes').status).not.toBe(0);
      fs.appendFileSync(skillMd,'Changed after preview\n');
      const stale=run(root,root,...args,'--expect',ref(preview),'--yes');
      expect(stale.status).not.toBe(0);
      expect(fs.existsSync(path.join(root,'skills','inbox','knowledge','your-skill'))).toBe(false);
      expect(fs.existsSync(path.join(root,'ingest','raw'))).toBe(false);
      const fresh=run(root,root,...args);
      const applied=run(root,root,...args,'--expect',ref(fresh),'--yes');
      expect(applied.status,JSON.stringify(applied.body)).toBe(0);
      expect(fs.readFileSync(path.join(root,'skills','inbox','knowledge','your-skill','SKILL.md'),'utf8')).toContain('Changed after preview');
    }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
  });
  it('stages a renamed ingest whose original name collides with the registry',()=>{
    const root=createWorkspaceFixture(),source=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-source-'));
    try{
      const unit=path.join(source,'sample-skill');fs.mkdirSync(unit);
      fs.writeFileSync(path.join(unit,'SKILL.md'),'---\nname: sample-skill\ndescription: Synthetic.\n---\n# Renamed\n');
      const args=['ingest-from',source,'--rename','renamed-skill','--require-plan'];
      const preview=run(root,root,...args);
      expect(preview.status,JSON.stringify(preview.body)).toBe(0);
      const applied=run(root,root,...args,'--expect',ref(preview),'--yes');
      expect(applied.status,JSON.stringify(applied.body)).toBe(0);
      expect(fs.existsSync(path.join(root,'skills','inbox','knowledge','renamed-skill','SKILL.md'))).toBe(true);
    }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(source,{recursive:true,force:true});}
  });
  it('binds named adoption to the unique installed source and stages only a verified snapshot',()=>{
    const root=createWorkspaceFixture(),home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-home-'));
    try{
      const installed=path.join(home,'.agents','skills','your-skill');fs.mkdirSync(installed,{recursive:true});
      const source=path.join(installed,'SKILL.md');fs.writeFileSync(source,'---\nname: your-skill\ndescription: Synthetic.\n---\n# First\n');
      const args=['adopt','your-skill','--require-plan'];
      const preview=run(root,home,...args);
      expect(preview.status,JSON.stringify(preview.body)).toBe(0);
      expect(run(root,home,...args,'--yes').status).not.toBe(0);
      fs.appendFileSync(source,'Changed');
      expect(run(root,home,...args,'--expect',ref(preview),'--yes').status).not.toBe(0);
      expect(fs.existsSync(path.join(root,'skills','inbox','knowledge','your-skill'))).toBe(false);
      const fresh=run(root,home,...args);
      const accepted=run(root,home,...args,'--expect',ref(fresh),'--yes');
      expect(accepted.status,JSON.stringify(accepted.body)).toBe(0);
      expect(fs.readFileSync(path.join(root,'skills','inbox','knowledge','your-skill','SKILL.md'),'utf8')).toContain('Changed');
      expect(fs.readFileSync(source,'utf8')).toContain('Changed');
    }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  });
  it('checks uploaded .skill archive bytes before staging and never writes ingest/raw on stale approval',()=>{
    const root=createWorkspaceFixture();
    try{
      const raw=path.join(root,'ingest','raw');fs.mkdirSync(raw,{recursive:true});
      const file=path.join(raw,'your-skill.skill');
      fs.writeFileSync(file,archive('---\nname: your-skill\ndescription: Synthetic.\n---\n# First\n'));
      const args=['ingest-from',file,'--require-plan'];
      const preview=run(root,root,...args);
      expect(preview.status,JSON.stringify(preview.body)).toBe(0);
      fs.writeFileSync(file,archive('---\nname: your-skill\ndescription: Synthetic.\n---\n# Changed\n'));
      const stale=run(root,root,...args,'--expect',ref(preview),'--yes');
      expect(stale.status).not.toBe(0);
      expect(fs.readdirSync(raw)).toEqual(['your-skill.skill']);
      expect(fs.existsSync(path.join(root,'skills','inbox','knowledge','your-skill'))).toBe(false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});
