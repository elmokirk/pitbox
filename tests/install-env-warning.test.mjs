// Plan 0.1.1 (F1V-05): sync and project install copy a .env file of a Skill like every other file, and say so with the
// same skill-env-file warning as add and activate, in preview and apply, in text, JSON and brief. What is copied is
// unchanged (an open decision for the owner).
import fs from 'node:fs';
import path from 'node:path';
import {expect,it} from 'vitest';
import {createSandbox} from './helpers/sandbox.mjs';

const envOf=out=>(out.json?.warnings||[]).find(warning=>warning.type==='skill-env-file');
const files={'.env':'TOKEN=x\n','config/.env.local':'TOKEN=y\n','.env.example':'TOKEN=\n'};

it('RISK-F1V-05 project install, sync and sync-all warn about environment files and preserve the copied bytes',()=>{
  const sb=createSandbox({name:'install-env'});
  try{
    sb.apply(['add',sb.source('envs',{files}),'--install','claude-code']);
    sb.apply(['add',sb.source('plain',{files:{'.env.example':'TOKEN=\n'}})]);
    const rel=path.relative(sb.root,sb.skillDir('envs')).split(path.sep).join('/');
    const riskyPaths=[`${rel}/.env`,`${rel}/config/.env.local`];
    const project=['project','install','envs','--target','claude-code','--project-dir',sb.project];
    const preview=sb.exec(project);
    expect(preview.status,preview.stdout).toBe(0);
    expect(envOf(preview).paths).toEqual(riskyPaths);
    expect(envOf(preview).message).toMatch(/copies them into agent or project folders/);
    const brief=JSON.parse(sb.exec([...project,'--brief'],{json:false}).stdout);
    expect(brief.warn).toContain(`Skill files that may hold secrets: ${rel}/.env, ${rel}/config/.env.local`);
    // The brief's next step is the apply command, and it runs as printed.
    expect(brief.next).toMatch(/^pitbox project install envs .*--yes --expect \S+$/);
    const text=sb.exec([...project,'--yes','--expect',preview.json.data.plan_ref],{json:false});
    expect(text.status,text.stdout+text.stderr).toBe(0);
    expect(text.stdout).toMatch(/WARN These Skill files look like environment files and may hold secrets: .*\/\.env/);
    // Nothing changes in what is copied.
    for(const [file,content] of Object.entries(files)){
      expect(fs.readFileSync(path.join(sb.project,'.claude/skills/envs',file),'utf8')).toBe(content);
    }
    const sync=['sync','envs','--target','agents'];
    const syncPreview=sb.exec(sync);
    expect(syncPreview.status,syncPreview.stdout).toBe(0);
    expect(envOf(syncPreview).paths).toEqual(riskyPaths);
    const syncApply=sb.exec([...sync,'--yes','--expect',syncPreview.json.data.plan_ref]);
    expect(syncApply.status,syncApply.stdout).toBe(0);
    expect(envOf(syncApply).paths).toEqual(riskyPaths);
    // A Skill with only example files gets no warning.
    sb.apply(['activate','plain']);
    expect(envOf(sb.exec(['project','install','plain','--target','claude-code','--project-dir',sb.project]))).toBeUndefined();
    fs.mkdirSync(path.join(sb.home,'.pi'),{recursive:true});
    const batch=['sync-all','--skills','envs,plain','--target','pi'];
    const batchPreview=sb.exec(batch);
    expect(batchPreview.status,batchPreview.stdout).toBe(0);
    expect(envOf(batchPreview).paths).toEqual(riskyPaths);
    const applied=sb.exec([...batch,'--yes','--expect',batchPreview.json.data.plan_ref]);
    expect(applied.status,applied.stdout).toBe(0);
    expect(envOf(applied).paths).toEqual(riskyPaths);
    for(const [file,content] of Object.entries(files)){
      expect(fs.readFileSync(path.join(sb.home,'.pi/agent/skills/envs',file),'utf8')).toBe(content);
    }
  }finally{sb.cleanup();}
},300000);
