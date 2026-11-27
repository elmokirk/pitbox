// Proves the uninstall how-to claim: after deactivating every Skill in a
// temp workspace with a temp HOME, no harness folder holds a Pitbox-managed Skill.
import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {harnessAuditDirs,legacyHarnessDirs} from '../scripts/lib/harness-paths.mjs';
import {isolatedCli,writeSkill} from './fixtures/isolated-cli.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const SKILLS=['sample-skill','sample-helper'];

describe('uninstall claim (deactivation leaves no harness copy)',()=>{
  it.each(['inbox','deprecated'])('removes an adopted, never-activated %s Skill through the documented target recipe',lifecycle=>{
    const f=isolatedCli(),name='adopted-tool';
    try{
      const source=path.join(f.home,'.agents/skills',name);
      writeSkill(source,name);
      const original=fs.readFileSync(path.join(source,'SKILL.md'),'utf8');
      f.apply(['init',f.root,'--adopt','none']);
      const adopted=f.apply(['adopt',name,'--require-plan']);
      const record=f.run(['status']).data.skills.find(skill=>skill.name===name);
      expect(record.lifecycle).toBe('inbox');
      const dir=path.join(f.root,adopted.actions.find(a=>a.type==='adopt').result),manifest=path.join(dir,'skill.yaml');
      if(lifecycle==='deprecated')fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('lifecycle: inbox','lifecycle: deprecated'));
      const before=fs.readFileSync(manifest,'utf8');
      const refusal=spawnSync(process.execPath,[cli,'deactivate',name,'--require-plan','--json'],{cwd:f.root,env:f.env,encoding:'utf8'});
      expect(refusal.status,refusal.stdout+refusal.stderr).toBe(1);
      expect(refusal.stdout+refusal.stderr).toContain('Use --harness');
      expect(fs.readFileSync(path.join(source,'SKILL.md'),'utf8')).toBe(original);
      const doc=fs.readFileSync(new URL('../docs/site/how-to/uninstall.md',import.meta.url),'utf8').replaceAll('\r','');
      const block=doc.match(/<!-- e2e:staged-uninstall -->\s*```bash\n([\s\S]*?)```/);
      expect(block,'Documented staged/retired removal pair is required').not.toBeNull();
      let planRef;
      for(const command of block[1].trim().split('\n')){
        const args=command.split(' # ')[0].slice('pitbox '.length).replaceAll('<name>',name).split(' ').map(arg=>arg==='PLAN_REF'?planRef:arg);
        const reply=f.run(args);
        if(!args.includes('--yes')){planRef=reply.data.plan_ref;expect(fs.existsSync(source)).toBe(true);}
        else expect(reply.data.lifecycleChanged).toBe(false);
      }
      expect(fs.existsSync(source)).toBe(false);
      expect(fs.readFileSync(manifest,'utf8')).toBe(before);
      const audit=f.run(['harness','audit']).data.skills.find(skill=>skill.name===name);
      expect(audit.present).toEqual([]);
      expect(audit.registry.lifecycle).toBe(lifecycle);
    }finally{f.cleanup();}
  });
  it('R2.11 removes Claude and shared copies through the documented plan-bound flow',()=>{
    const workspace=createWorkspaceFixture(),home=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-uninstall-home-'));
    try{
      fs.writeFileSync(path.join(workspace,'registry/harnesses.yaml'),'harnesses:\n  codex: {enabled: true}\n  opencode: {enabled: true}\n  claude-code: {enabled: true}\n');
      for(const name of SKILLS){
        const source=path.join(workspace,'skills','active','meta',name),manifest=path.join(source,'skill.yaml');
        fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, claude-code]'));
        for(const folder of ['.agents','.claude']){
          const dest=path.join(home,folder,'skills',name);
          fs.cpSync(source,dest,{recursive:true});
          expect(fs.existsSync(path.join(dest,'SKILL.md')),`${folder}/${name} must start installed`).toBe(true);
        }
      }
      const upstreamLock=path.join(home,'.agents','.skill-lock.json');
      const upstreamState=JSON.stringify({version:3,skills:{'sample-skill':{source:'local'},'unrelated-skill':{source:'local'}},dismissed:{}});
      fs.writeFileSync(upstreamLock,upstreamState);
      const env={...process.env,PITBOX_ROOT:workspace,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:'',XDG_CONFIG_HOME:'',CODEX_HOME:path.join(home,'.codex'),DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1'};
      for(const name of SKILLS){
        const preview=spawnSync(process.execPath,[cli,'deactivate',name,'--require-plan','--json'],{env,encoding:'utf8',timeout:20000});
        expect(preview.status,preview.stdout+preview.stderr).toBe(0);
        const plan=JSON.parse(preview.stdout);
        expect(plan.data.plan_ref).toBeTruthy();
        expect(plan.actions).toEqual([]);
        for(const folder of ['.agents','.claude'])expect(fs.existsSync(path.join(home,folder,'skills',name,'SKILL.md'))).toBe(true);
        const run=spawnSync(process.execPath,[cli,'deactivate',name,'--require-plan','--expect',plan.data.plan_ref,'--yes','--json'],{env,encoding:'utf8',timeout:20000});
        expect(run.status,`${name}: ${run.stdout}${run.stderr}`).toBe(0);
        expect(fs.readFileSync(path.join(workspace,'skills/active/meta',name,'skill.yaml'),'utf8')).toMatch(/enabled: false[\s\S]*lifecycle: active|lifecycle: active[\s\S]*enabled: false/);
        expect(fs.existsSync(path.join(workspace,'skills/active/meta',name,'SKILL.md'))).toBe(true);
      }
      const dirs=[...harnessAuditDirs(home),...legacyHarnessDirs(home)];
      expect(dirs.length).toBeGreaterThan(6);
      for(const [harness,dir] of dirs)for(const name of SKILLS)expect(fs.existsSync(path.join(dir,name)),`${harness} still holds ${name}`).toBe(false);
      expect(fs.readFileSync(upstreamLock,'utf8')).toBe(upstreamState);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  },60000);
});
