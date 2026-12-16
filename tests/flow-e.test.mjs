import {afterEach,beforeEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
let workspace,canonical,copy;
beforeEach(()=>{
  workspace=createWorkspaceFixture();
  canonical=path.join(workspace,'skills/active/meta/sample-skill');
  copy=path.join(workspace,'.agents/skills/sample-skill');
  fs.mkdirSync(copy,{recursive:true});
  fs.copyFileSync(path.join(canonical,'SKILL.md'),path.join(copy,'SKILL.md'));
});
afterEach(()=>fs.rmSync(workspace,{recursive:true,force:true}));
function invoke(args){return spawnSync(process.execPath,[cli,...args,'--json'],{encoding:'utf8',timeout:20000,env:{...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace}});}
function staged(){
  const file=path.join(canonical,'skill.yaml');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('lifecycle: active','lifecycle: inbox'));
}
function json(result){expect(result.status,result.stdout+result.stderr).toBe(0);return JSON.parse(result.stdout);}

describe('F3 and F6 installed copy recovery',()=>{
  it('previews and applies an installed update with diff, expect, lifecycle and rescan',()=>{
    staged();
    fs.appendFileSync(path.join(copy,'SKILL.md'),'\nReviewed installed instructions.\n');
    const args=['update','sample-skill','--from',copy,'--no-sync'];
    const preview=json(invoke(args));
    expect(preview.plan[0].files.changed).toContain('SKILL.md');
    expect(preview.plan[0].skill_md_diff).toContain('+Reviewed installed instructions.');
    // Plan 0.1.1 AC-C1: an equal-version content difference warns as content-diverged.
    expect(preview.warnings.some(w=>w.type==='content-diverged')).toBe(true);
    expect(invoke([...args,'--yes']).status).not.toBe(0);
    expect(invoke([...args,'--yes','--expect','0'.repeat(64)]).status).not.toBe(0);
    const result=json(invoke([...args,'--yes','--expect',preview.data.plan_ref]));
    expect(result.actions[0].result).toBe('updated');
    expect(fs.readFileSync(path.join(canonical,'skill.yaml'),'utf8')).toContain('lifecycle: inbox');
    expect(fs.readFileSync(path.join(canonical,'skill.yaml'),'utf8')).toContain('version: 1.1.0');
    expect(fs.readFileSync(path.join(canonical,'SKILL.md'),'utf8')).toContain('Reviewed installed instructions.');
    expect(JSON.parse(fs.readFileSync(path.join(workspace,'registry/scan-state.json'),'utf8')).skills['sample-skill']).toMatch(/^[a-f0-9]{64}$/);
    expect(fs.readFileSync(path.join(copy,'SKILL.md'),'utf8')).toContain('version: 1.0.0');
  });
  it('reviews an identical installed copy without a version bump',()=>{
    const args=['update','sample-skill','--from',copy,'--no-sync'];
    const preview=json(invoke(args));
    expect(preview.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    expect(invoke([...args,'--yes','--expect','0'.repeat(64)]).status).not.toBe(0);
    expect(json(invoke([...args,'--yes','--expect',preview.data.plan_ref])).data.changed).toBe(false);
    expect(fs.readFileSync(path.join(canonical,'skill.yaml'),'utf8')).toContain('version: 1.0.0');
  });
  it('rejects an installed copy of another Skill and stale source bytes',()=>{
    const other=path.join(workspace,'.agents/skills/sample-helper');
    fs.mkdirSync(other,{recursive:true});
    fs.copyFileSync(path.join(workspace,'skills/active/meta/sample-helper/SKILL.md'),path.join(other,'SKILL.md'));
    expect(invoke(['update','sample-skill','--from',other,'--no-sync']).status).not.toBe(0);
    fs.appendFileSync(path.join(copy,'SKILL.md'),'\nFirst change.\n');
    const args=['update','sample-skill','--from',copy,'--no-sync'];
    const preview=json(invoke(args));
    fs.appendFileSync(path.join(copy,'SKILL.md'),'\nChanged after preview.\n');
    expect(invoke([...args,'--yes','--expect',preview.data.plan_ref]).status).not.toBe(0);
  });
  it.each(['deactivate-selected','deactivate'])('removes a staged copy with %s --harness and preserves lifecycle',command=>{
    staged();
    const selection=command==='deactivate-selected'?['--skills','sample-skill']:['sample-skill'];
    const args=[command,...selection,'--harness','agents'];
    const preview=json(invoke(args));
    expect(fs.existsSync(copy)).toBe(true);
    expect(invoke([...args,'--yes','--expect','0'.repeat(64)]).status).not.toBe(0);
    json(invoke([...args,'--yes','--expect',preview.data.plan_ref]));
    expect(fs.existsSync(copy)).toBe(false);
    expect(fs.readFileSync(path.join(canonical,'skill.yaml'),'utf8')).toContain('lifecycle: inbox');
  });
  it.each(['deactivate-selected','deactivate'])('refuses non-active global %s and divergent target removal',command=>{
    staged();
    const selection=command==='deactivate-selected'?['--skills','sample-skill']:['sample-skill'];
    expect(invoke([command,...selection]).status).not.toBe(0);
    fs.appendFileSync(path.join(copy,'SKILL.md'),'\nUnverified edits.\n');
    const result=invoke([command,...selection,'--harness','agents']);
    if(command==='deactivate-selected')expect(json(result).plan[0].skip_reason).toContain('divergent');
    else expect(result.status).not.toBe(0);
    expect(fs.existsSync(copy)).toBe(true);
  });
});
