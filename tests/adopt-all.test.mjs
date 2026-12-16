import {describe,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {homeEnv} from './fixtures/stranger.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));

const skillMd=(name,body='')=>`---\nname: ${name}\ndescription: Synthetic installed Skill.\n---\n# ${name}\n${body}`;
function install(home,folder,name,content){
  const dir=path.join(home,...folder.split('/'),name);
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'SKILL.md'),content);
  return dir;
}
const invoke=(args,env)=>spawnSync(process.execPath,[cli,...args],{cwd:env.PITBOX_ROOT||env.HOME,encoding:'utf8',env,timeout:120000});

describe('pitbox adopt --all',()=>{
  it('adopts one named Skill from three identical folders with a bound plan',()=>{
    const workspace=createWorkspaceFixture(),home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-named-'));
    const env={...homeEnv(home),PITBOX_ROOT:workspace};
    try{
      const dirs=['.agents/skills','.claude/skills','.pi/agent/skills'].map(folder=>install(home,folder,'identical-skill',skillMd('identical-skill')));
      const preview=invoke(['adopt','identical-skill','--json'],env);
      expect(preview.status,preview.stdout+preview.stderr).toBe(0);
      const plan=JSON.parse(preview.stdout);
      expect(plan.plan[0].source_harnesses).toContain('pi');
      fs.appendFileSync(path.join(dirs[2],'SKILL.md'),'Changed after review.\n');
      const stale=invoke(['adopt','identical-skill','--yes','--expect',plan.data.plan_ref,'--json'],env);
      expect(stale.status).toBe(1);
      fs.writeFileSync(path.join(dirs[2],'SKILL.md'),skillMd('identical-skill'));
      const applied=invoke(['adopt','identical-skill','--yes','--expect',plan.data.plan_ref,'--json'],env);
      expect(applied.status,applied.stdout+applied.stderr).toBe(0);
      for(const dir of dirs)expect(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8')).toBe(skillMd('identical-skill'));
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  },120000);

  it('collapses identical duplicates, skips divergent and governed names, and applies with --expect',()=>{
    const workspace=createWorkspaceFixture();
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-all-home-'));
    const env={...homeEnv(home),PITBOX_ROOT:workspace};
    try{
      const alpha=skillMd('alpha-one');
      install(home,'.agents/skills','alpha-one',alpha);
      install(home,'.claude/skills','alpha-one',alpha);
      install(home,'.agents/skills','split-skill',skillMd('split-skill','one'));
      install(home,'.claude/skills','split-skill',skillMd('split-skill','two'));
      install(home,'.agents/skills','sample-skill',skillMd('sample-skill','installed copy of a governed Skill'));
      const preview=invoke(['adopt','--all','--json'],env);
      expect(preview.status,preview.stdout+preview.stderr).toBe(0);
      const first=JSON.parse(preview.stdout);
      expect(first.command).toBe('adopt --all');
      expect(first.plan.filter(item=>item.type==='adopt')).toHaveLength(1);
      expect(first.plan[0]).toMatchObject({type:'adopt',target:'alpha-one'});
      expect(first.plan[0].source_harnesses).toEqual(expect.arrayContaining(['claude-code','codex']));
      expect(first.data.plan_ref).toMatch(/^[0-9a-f]{64}$/);
      const skipped=new Map(first.data.skipped.map(skip=>[skip.name,skip]));
      expect(skipped.get('split-skill').reason).toBe('divergent-copies');
      expect(skipped.get('split-skill').paths).toHaveLength(2);
      expect(skipped.get('split-skill').hint).toContain('pass the chosen folder to adopt with the --path option');
      expect(skipped.get('sample-skill').reason).toBe('already-governed');
      const applied=invoke(['adopt','--all','--require-plan','--expect',first.data.plan_ref,'--yes','--json'],env);
      expect(applied.status,applied.stdout+applied.stderr).toBe(0);
      const second=JSON.parse(applied.stdout);
      expect(second.actions).toEqual([{type:'adopt',target:'alpha-one',result:'skills/inbox/knowledge/alpha-one'}]);
      expect(second.data.items).toEqual(expect.arrayContaining([
        {skill:'alpha-one',status:'succeeded'},
        expect.objectContaining({skill:'split-skill',status:'skipped',error:expect.objectContaining({
          code:'selection-conflict',hint:expect.stringContaining('with the --path option')
        })}),
        expect.objectContaining({skill:'sample-skill',status:'skipped'})
      ]));
      expect(fs.existsSync(path.join(workspace,'skills','inbox','knowledge','alpha-one','SKILL.md'))).toBe(true);
      // Installed files stay untouched, including the collapsed and skipped copies.
      expect(fs.readFileSync(path.join(home,'.agents','skills','alpha-one','SKILL.md'),'utf8')).toBe(alpha);
      expect(fs.existsSync(path.join(home,'.agents','skills','split-skill','SKILL.md'))).toBe(true);
      expect(fs.existsSync(path.join(workspace,'skills','inbox','knowledge','split-skill'))).toBe(false);
      // A changed installed copy no longer matches the reviewed plan.
      fs.appendFileSync(path.join(home,'.agents','skills','alpha-one','SKILL.md'),'<!-- late edit -->\n');
      const stale=invoke(['adopt','--all','--require-plan','--expect',first.data.plan_ref,'--yes','--json'],env);
      expect(stale.status).toBe(1);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  },120000);

  it.each([false,true])('bounds one run to 500 Skills and reports how many remain (linked tmp root: %s)',async linked=>{
    const workspace=createWorkspaceFixture();
    const parent=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-adopt-bound-'));
    const tmpLink=parent+'-link';
    const candidates=[];
    try{
      if(linked)fs.symlinkSync(os.tmpdir(),tmpLink,process.platform==='win32'?'junction':'dir');
      const base=linked?path.join(tmpLink,path.basename(parent)):parent;
      const workspacePath=linked?path.join(tmpLink,path.basename(workspace)):workspace;
      // The planner binds its workspace at import time, independently of cwd or inherited env.
      vi.stubEnv('PITBOX_ROOT',workspacePath);vi.resetModules();
      const {planAdoptAll}=await import('../scripts/commands/adopt.mjs');
      for(let i=0;i<501;i++){
        const name=`bulk-skill-${i}`;
        const dir=path.join(base,name);
        fs.mkdirSync(dir,{recursive:true});
        fs.writeFileSync(path.join(dir,'SKILL.md'),skillMd(name));
        candidates.push({name,dir,harnesses:['codex']});
      }
      const {plan,skipped,remaining}=planAdoptAll([],candidates);
      expect(plan).toHaveLength(500);
      expect(remaining).toBe(1);
      expect(skipped).toEqual([]);
      expect(new Set(plan.map(unit=>unit.name)).size).toBe(500);
    }finally{vi.unstubAllEnvs();vi.resetModules();if(linked&&fs.existsSync(tmpLink))fs.unlinkSync(tmpLink);fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(parent,{recursive:true,force:true});}
  },120000);
});

describe('pitbox init adoption offer',()=>{
  const prepare=()=>{
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-init-adopt-'));
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-init-adopt-home-'));
    install(home,'.agents/skills','installed-one',skillMd('installed-one'));
    install(home,'.claude/skills','installed-one',skillMd('installed-one'));
    return {base,home,env:homeEnv(home)};
  };
  it('--adopt all stages every installed Skill without prompting',()=>{
    const {base,home,env}=prepare();
    try{
      const result=invoke(['init',path.join(base,'ws'),'--adopt','all','--yes','--json'],env);
      expect(result.status,result.stdout+result.stderr).toBe(0);
      const response=JSON.parse(result.stdout);
      expect(response.data.adopt).toMatchObject({adopted:1,skipped:0});
      const target=path.join(base,'ws');
      expect(fs.existsSync(path.join(target,'skills','inbox','knowledge','installed-one','SKILL.md'))).toBe(true);
      expect(fs.existsSync(path.join(home,'.agents','skills','installed-one','SKILL.md'))).toBe(true);
    }finally{fs.rmSync(base,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  },120000);
  it('defaults to none, never prompts under --json, and points at adopt --all',()=>{
    const {base,home,env}=prepare();
    try{
      const result=invoke(['init',path.join(base,'ws'),'--yes','--json'],env);
      expect(result.status,result.stdout+result.stderr).toBe(0);
      const response=JSON.parse(result.stdout);
      expect(response.data.adopt).toBeUndefined();
      expect(response.data.next_steps).toContain('pitbox adopt --all');
      expect(fs.existsSync(path.join(base,'ws','skills','inbox','knowledge','installed-one'))).toBe(false);
      const none=invoke(['init',path.join(base,'ws'),'--adopt','none','--yes','--json'],env);
      expect(none.status,none.stdout+none.stderr).toBe(0);
      expect(JSON.parse(none.stdout).data.adopt).toBeUndefined();
    }finally{fs.rmSync(base,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  },120000);
  it('refuses an unknown --adopt value',()=>{
    const {base,home,env}=prepare();
    try{
      const result=invoke(['init',path.join(base,'ws'),'--adopt','maybe','--yes','--json'],env);
      expect(result.status).toBe(1);
      expect(JSON.parse(result.stdout).errors[0].message).toContain('--adopt accepts all or none');
      expect(fs.existsSync(path.join(base,'ws'))).toBe(false);
    }finally{fs.rmSync(base,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  },60000);
  it('RISK-F4U-03: declining the terminal offer prints a runnable preview and accepting keeps confirmation enabled',()=>{
    for(const answer of ['n','y']){
      const {base,home,env}=prepare();
      try{
        const target=path.join(base,'ws');
        const script=`
          import cp from 'node:child_process';import readline from 'node:readline/promises';
          import {syncBuiltinESMExports} from 'node:module';
          process.argv=[process.execPath,'init-test','--yes'];process.stdin.isTTY=true;process.stdout.isTTY=true;
          readline.createInterface=()=>({question:async question=>{console.log('QUESTION '+question);return ${JSON.stringify(answer)};},close(){}});
          const original=cp.spawnSync;
          cp.spawnSync=(file,args,opts)=>args.includes('adopt')?(console.log('ADOPT '+JSON.stringify(args)),{status:0}):original(file,args,opts);
          syncBuiltinESMExports();
          const {initCommand}=await import(${JSON.stringify(new URL('../scripts/commands/init.mjs',import.meta.url).href)});
          await initCommand(${JSON.stringify(target)},[],{yes:true});
        `;
        const result=spawnSync(process.execPath,['--input-type=module','-e',script],{cwd:base,env,encoding:'utf8'});
        expect(result.status,result.stdout+result.stderr).toBe(0);
        expect(result.stdout).toContain('Found 1 Skill installed in your agents. Bring them into Inbox now? [y/N]');
        if(answer==='y')expect(result.stdout).toContain('"adopt","--all"]');
        else{
          expect(result.stdout).not.toContain('ADOPT ');
          const later=result.stdout.match(/^Later: (.+)$/m)?.[1];
          expect(later).toBeDefined();
          expect(later).not.toMatch(/<[^>]+>/);
          const command=later.match(/^(pitbox adopt --all)(?=\s+previews\b|$)/)?.[1];
          expect(command).toBeDefined();
          const preview=invoke(command.split(' ').slice(1),{...env,PITBOX_ROOT:target});
          expect(preview.status,preview.stdout+preview.stderr).toBe(0);
          expect(preview.stdout).toContain('installed-one');
        }
        expect(fs.existsSync(path.join(target,'skills/inbox/knowledge/installed-one'))).toBe(false);
      }finally{fs.rmSync(base,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
    }
  },60000);
});
