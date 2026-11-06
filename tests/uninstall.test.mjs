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

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const SKILLS=['sample-skill','sample-helper'];

describe('uninstall claim (deactivation leaves no harness copy)',()=>{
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
        expect(fs.readFileSync(path.join(workspace,'skills/active/meta',name,'skill.yaml'),'utf8')).toContain('lifecycle: in-progress');
        expect(fs.existsSync(path.join(workspace,'skills/active/meta',name,'SKILL.md'))).toBe(true);
      }
      const dirs=[...harnessAuditDirs(home),...legacyHarnessDirs(home)];
      expect(dirs.length).toBeGreaterThan(6);
      for(const [harness,dir] of dirs)for(const name of SKILLS)expect(fs.existsSync(path.join(dir,name)),`${harness} still holds ${name}`).toBe(false);
      expect(fs.readFileSync(upstreamLock,'utf8')).toBe(upstreamState);
    }finally{fs.rmSync(workspace,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
  },60000);
});
