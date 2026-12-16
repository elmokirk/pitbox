import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture,nestHelperInBundle} from './fixtures/workspace.mjs';
import {homeEnv} from './fixtures/stranger.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
let workspace;
beforeEach(()=>{
  workspace=createWorkspaceFixture();
  for(const [key,value] of Object.entries(homeEnv(workspace,{})))vi.stubEnv(key,value);
  vi.stubEnv('PITBOX_ROOT',workspace);
});
afterEach(()=>{vi.unstubAllEnvs();if(workspace)fs.rmSync(workspace,{recursive:true,force:true});});
function fixtureEnv(extraEnv={}){return {...homeEnv(workspace),PITBOX_ROOT:workspace,...extraEnv};}
function invoke(args,extraEnv={}){return spawnSync(process.execPath,[cli,'deactivate','sample-skill',...args],{encoding:'utf8',timeout:20000,env:fixtureEnv(extraEnv)});}
it('reads a pre-rename deactivation receipt without rewriting its historical result',()=>{
  const id='00000000-0000-4000-8000-000000000001';
  const dir=path.join(workspace,'private/local/sync-runs');
  const file=path.join(dir,id+'.json');
  const outcomes=[{name:'sample-skill',result:'completed',actions:[{type:'lifecycle',target:'sample-skill',result:['in','progress'].join('-')}]}];
  const contents=JSON.stringify({schema_version:1,id,kind:'deactivate-selected',selection:['sample-skill'],plan:[{name:'sample-skill'}],outcomes});
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(file,contents);
  const result=spawnSync(process.execPath,[cli,'deactivate-selected','--status',id,'--json'],{encoding:'utf8',timeout:20000,env:fixtureEnv()});
  expect(result.status,result.stderr||result.stdout).toBe(0);
  expect(JSON.parse(result.stdout).data).toMatchObject({id,completed:1,outcomes});
  expect(fs.readFileSync(file,'utf8')).toBe(contents);
});
function manifest(){return fs.readFileSync(path.join(workspace,'skills','active','meta','sample-skill','skill.yaml'),'utf8');}
function installed(target='opencode'){
  const base=target==='claude-code'?path.join(workspace,'.claude','skills'):path.join(workspace,'.agents','skills');
  const destination=path.join(base,'sample-skill');fs.mkdirSync(destination,{recursive:true});
  fs.copyFileSync(path.join(workspace,'skills','active','meta','sample-skill','SKILL.md'),path.join(destination,'SKILL.md'));
  return destination;
}
function fakeInstaller(){
  const bin=path.join(workspace,'fake-bin');fs.mkdirSync(bin);
  const npx=path.join(bin,'npx-cli.js');
  fs.writeFileSync(npx,"#!/usr/bin/env node\nconst fs=require('node:fs'),path=require('node:path');if(process.env.PITBOX_TEST_REMOVE_FAIL)process.exit(1);const args=process.argv.slice(process.argv[2]==='--prefix'?4:2);if(args[1]!=='remove')process.exit(1);const name=args[args.indexOf('--skill')+1];for(const target of args.slice(args.indexOf('-a')+1).filter(value=>value!=='-y')){const base=target==='claude-code'?'.claude':'.agents';fs.rmSync(path.join(process.env.USERPROFILE||process.env.HOME,base,'skills',name),{recursive:true,force:true});}\n");
  return {PITBOX_DEBUG:'1',PITBOX_NPM_CLI_DIR:bin};
}

describe('deactivation preserves lifecycle/install consistency',()=>{
  it.each([
    ['sample-helper','sample-skill'],
    ['sample-skill','sample-helper']
  ])('refuses to turn off %s while %s has an installed copy', (name,related)=>{
    const member=nestHelperInBundle(workspace);
    const bundle=path.join(workspace,'skills/active/meta/sample-skill');
    const installs=path.join(workspace,'.agents/skills');
    fs.mkdirSync(installs,{recursive:true});
    for(const [skill,source] of [['sample-skill',bundle],['sample-helper',member]]){
      fs.cpSync(source,path.join(installs,skill),{recursive:true});
    }
    const manifestFile=path.join(name==='sample-skill'?bundle:member,'skill.yaml');
    const before=fs.readFileSync(manifestFile,'utf8');
    for(const args of [[],['--yes']]){
      const result=spawnSync(process.execPath,[cli,'deactivate',name,'--json',...args],{encoding:'utf8',timeout:20000,env:fixtureEnv()});
      expect(result.status,result.stderr+result.stdout).toBe(1);
      expect(JSON.parse(result.stdout).errors[0]).toMatchObject({
        code:'nested-copies-present',
        message:expect.stringContaining(related),
        hint:expect.stringContaining('pitbox deactivate '+related+' --harness agents')
      });
    }
    expect(fs.readFileSync(manifestFile,'utf8')).toBe(before);
    for(const skill of [name,related])expect(fs.existsSync(path.join(installs,skill,'SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(installs,'sample-skill/members/sample-helper/SKILL.md'))).toBe(true);
  });
  it('loads and validates once for selected read-only planning, with identical individual plans',async()=>{
    installed();
    const before=manifest();
    vi.stubEnv('PITBOX_ROOT',workspace);vi.stubEnv('HOME',workspace);vi.stubEnv('USERPROFILE',workspace);
    vi.resetModules();
    try{
      const core=await import('../scripts/lib/cli/core.mjs');
      const workspaceModule=await import('../scripts/lib/workspace.mjs');
      const {deactivateCommand,deactivateSelectedCommand}=await import('../scripts/commands/lifecycle.mjs');
      const names=['sample-skill','sample-helper'];
      const sourceHashes=()=>names.map(name=>workspaceModule.bundleHash(path.join(workspace,'skills/active/meta',name)));
      const hashesBefore=sourceHashes();
      const individual=await Promise.all(names.map(name=>deactivateCommand(name,[],{json:true,planOnly:true,harness:'agents'})));
      const reads=vi.spyOn(core,'records'),validation=vi.spyOn(workspaceModule,'validateWorkspace');
      const output=vi.spyOn(console,'log').mockImplementation(()=>{});
      await deactivateSelectedCommand({skills:names.join(','),harness:'agents',json:true});
      const preview=JSON.parse(output.mock.calls.at(-1)[0]);
      expect(preview.plan.map(p=>p.steps)).toEqual(individual.map(p=>p.plan));
      expect(preview.plan.map(p=>p.plan_ref)).toEqual(individual.map(p=>p.plan_ref));
      expect(preview.plan.map(p=>p.skip_reason)).toEqual([undefined,undefined]);
      expect(manifest()).toBe(before);
      expect(fs.existsSync(path.join(workspace,'.agents/skills/sample-skill/SKILL.md'))).toBe(true);
      expect(reads).toHaveBeenCalledTimes(1);
      expect(validation).toHaveBeenCalledTimes(1);
      await deactivateSelectedCommand({skills:names.join(','),harness:'agents',json:true,yes:true,expect:preview.data.plan_ref});
      expect(JSON.parse(output.mock.calls.at(-1)[0]).actions.map(a=>a.result)).toEqual(['completed','completed']);
      expect(fs.existsSync(path.join(workspace,'.agents/skills/sample-skill'))).toBe(false);
      expect(sourceHashes()).toEqual(hashesBefore);
      reads.mockClear();validation.mockClear();
      await deactivateSelectedCommand({skills:names.join(','),harness:'agents',json:true});
      expect(JSON.parse(output.mock.calls.at(-1)[0]).plan.flatMap(p=>p.steps).every(step=>step.type==='already-absent')).toBe(true);
      expect(reads).toHaveBeenCalledTimes(1);
      expect(validation).toHaveBeenCalledTimes(1);
    }finally{vi.restoreAllMocks();vi.unstubAllEnvs();vi.resetModules();}
  });
  it.each(['source','destination'])('rechecks the next selected %s after removal and retains partial failure receipts',async changed=>{
    const first=installed();
    const source=path.join(workspace,'skills/active/meta/sample-helper');
    const second=path.join(workspace,'.agents/skills/sample-helper');
    fs.cpSync(source,second,{recursive:true});
    const manifests=['sample-skill','sample-helper'].map(name=>fs.readFileSync(path.join(workspace,'skills/active/meta',name,'skill.yaml'),'utf8'));
    vi.stubEnv('PITBOX_ROOT',workspace);vi.stubEnv('HOME',workspace);vi.stubEnv('USERPROFILE',workspace);
    vi.resetModules();
    const exitCode=process.exitCode;
    try{
      const {deactivateSelectedCommand}=await import('../scripts/commands/lifecycle.mjs');
      const output=vi.spyOn(console,'log').mockImplementation(()=>{});
      const opts={skills:'sample-skill,sample-helper',harness:'agents',json:true};
      await deactivateSelectedCommand(opts);
      const preview=JSON.parse(output.mock.calls.at(-1)[0]);
      const {fsSafeHooks}=await import('../scripts/lib/fs-safe.mjs');
      const original=fsSafeHooks.removePath;
      vi.spyOn(fsSafeHooks,'removePath').mockImplementation((location,options)=>{
        const result=original(location,options);
        if(path.resolve(location)===path.resolve(first))fs.appendFileSync(path.join(changed==='source'?source:second,'SKILL.md'),'\nConcurrent edit\n');
        return result;
      });
      await deactivateSelectedCommand({...opts,yes:true,expect:preview.data.plan_ref});
      const result=JSON.parse(output.mock.calls.at(-1)[0]);
      expect(result.actions.map(a=>a.result)).toEqual(['completed','failed']);
      expect(result.errors).toHaveLength(1);
      expect(result.data.items).toEqual([
        {skill:'sample-skill',status:'succeeded',restore:[expect.objectContaining({command:expect.stringMatching(/^pitbox restore "/)})]},
        {skill:'sample-helper',status:'failed',error:expect.objectContaining({skill:'sample-helper',
          code:expect.stringMatching(/\S/),message:expect.stringMatching(/\S/),hint:expect.stringMatching(/\S/)})}
      ]);
      expect(fs.existsSync(first)).toBe(false);
      expect(fs.existsSync(path.join(second,'SKILL.md'))).toBe(true);
      expect(fs.readFileSync(path.join(changed==='source'?source:second,'SKILL.md'),'utf8')).toContain('Concurrent edit');
      expect(['sample-skill','sample-helper'].map(name=>fs.readFileSync(path.join(workspace,'skills/active/meta',name,'skill.yaml'),'utf8'))).toEqual(manifests);
      const {readBatchReceipt}=await import('../scripts/lib/batch-receipt.mjs');
      expect(readBatchReceipt(workspace,result.data.run_id).outcomes.map(o=>o.result)).toEqual(['completed','failed']);
      expect(process.exitCode).toBe(1);
    }finally{process.exitCode=exitCode;vi.restoreAllMocks();vi.unstubAllEnvs();vi.resetModules();}
  });
  it('previews the pinned installer reading the per-Skill snapshot in copy mode',()=>{
    const result=spawnSync(process.execPath,[cli,'sync','sample-skill','--target','codex','--json'],{encoding:'utf8',env:fixtureEnv()});
    expect(result.status,result.stdout).toBe(0);
    const {data}=JSON.parse(result.stdout);
    expect(data.requested_mode).toBe('copy');
    expect(data.invocation).toContain('skills@1.11.0');
    expect(data.invocation).toContain('--copy');
    expect(data.invocation.slice(0,3)).toEqual(['npx',expect.stringMatching(/^skills@/),'add']);
    const snapshot=path.join(workspace,'registry','_install-src','sample-skill');
    expect(data.invocation.slice(3)).toEqual([snapshot,'-g','--skill','sample-skill','-a','codex','--copy','-y','--no-config']);
    expect(fs.existsSync(snapshot)).toBe(false);
  });
  it('reactivates an in-place deactivated Skill with a fresh plan and unchanged source files',()=>{
    const nested=nestHelperInBundle(workspace);
    const nestedManifest=fs.readFileSync(path.join(nested,'skill.yaml'),'utf8');
    const nestedContent=fs.readFileSync(path.join(nested,'SKILL.md'),'utf8');
    expect(invoke(['--yes','--json']).status).toBe(0);
    const sync=spawnSync(process.execPath,[cli,'sync','sample-helper','--target','agents','--json'],{encoding:'utf8',env:fixtureEnv()});
    expect(sync.status).toBe(1);
    expect(JSON.parse(sync.stdout).errors).toMatchObject([{message:'sample-helper cannot be installed while sample-skill is Off.'}]);
    expect(fs.readFileSync(path.join(nested,'skill.yaml'),'utf8')).toBe(nestedManifest);
    const activate=args=>spawnSync(process.execPath,[cli,'activate','sample-skill',...args],{encoding:'utf8',env:fixtureEnv()});
    const preview=activate(['--json']);
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    const ref=JSON.parse(preview.stdout).data.plan_ref;
    expect(activate(['--json','--yes','--expect','0'.repeat(64)]).status).toBe(1);
    const applied=activate(['--json','--yes','--expect',ref]);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(manifest()).toContain('lifecycle: active');
    expect(fs.readFileSync(path.join(nested,'skill.yaml'),'utf8')).toBe(nestedManifest);
    expect(fs.readFileSync(path.join(nested,'SKILL.md'),'utf8')).toBe(nestedContent);
    expect(fs.existsSync(path.join(workspace,'skills','active','meta','sample-skill','SKILL.md'))).toBe(true);
  });
  it('rejects a single target whose global directory is shared',()=>{
    const result=invoke(['--harness','codex','--json']);
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('shares');
    expect(manifest()).toContain('lifecycle: active');
  });
  it('previews global deactivation and flips an uninstalled Skill only after approval',()=>{
    const preview=invoke(['--json']);
    expect(JSON.parse(preview.stdout).plan.filter(action=>action.type!=='projection').map(action=>action.type)).toEqual(['already-absent','lifecycle']);
    expect(invoke([]).stdout).toContain('PLAN already-absent: sample-skill -> agents');
    expect(invoke([]).status).toBe(0);
    expect(manifest()).toContain('lifecycle: active');
    const applied=invoke(['--yes','--json']);
    expect(applied.status).toBe(0);
    expect(JSON.parse(applied.stdout).data.enabledChanged).toBe(true);
    expect(manifest()).toContain('lifecycle: active');
    expect(manifest()).toContain('enabled: false');
  },20000);
  it('leaves lifecycle active when a planned removal fails',async()=>{
    const copy=installed();
    vi.stubEnv('PITBOX_ROOT',workspace);vi.stubEnv('HOME',workspace);vi.stubEnv('USERPROFILE',workspace);
    vi.resetModules();
    const {fsSafeHooks}=await import('../scripts/lib/fs-safe.mjs');
    const original=fsSafeHooks.removePath;
    const mock=vi.spyOn(fsSafeHooks,'removePath').mockImplementation((location,options)=>{
      if(path.resolve(location)===path.resolve(copy))throw new Error('Synthetic access denial');
      return original(location,options);
    });
    try{
      const {deactivateCommand}=await import('../scripts/commands/lifecycle.mjs');
      await expect(deactivateCommand('sample-skill',[],{yes:true,json:true})).rejects.toThrow('lifecycle unchanged');
      expect(manifest()).toContain('lifecycle: active');
      expect(fs.existsSync(path.join(copy,'SKILL.md'))).toBe(true);
    }finally{mock.mockRestore();vi.unstubAllEnvs();vi.resetModules();}
  });
  it('does not remove an independently installed same-name skill outside declared targets',()=>{
    const copy=installed('claude-code'),runner=fakeInstaller();
    fs.writeFileSync(path.join(copy,'local-reference.md'),'belongs to another installation');
    const preview=invoke(['--json'],runner);
    expect(preview.status).not.toBe(0);
    expect(JSON.parse(preview.stdout).errors[0].message).toContain('outside its declared targets');
    const applied=invoke(['--yes','--json'],runner);
    expect(applied.status).not.toBe(0);
    expect(fs.readFileSync(path.join(copy,'local-reference.md'),'utf8')).toBe('belongs to another installation');
    expect(manifest()).toContain('lifecycle: active');
  },20000);
  it('preserves an explicit test-owned harness configuration override',()=>{
    installed('claude-code');
    const custom=path.join(workspace,'custom-claude');
    fs.renameSync(path.join(workspace,'.claude'),custom);
    const result=invoke(['--yes','--json'],{CLAUDE_CONFIG_DIR:custom,XDG_CONFIG_HOME:path.join(workspace,'custom-xdg')});
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('outside its declared targets');
    expect(fs.existsSync(path.join(custom,'skills/sample-skill/SKILL.md'))).toBe(true);
    expect(manifest()).toContain('lifecycle: active');
  });
  it('removes the universal copy before changing lifecycle',()=>{
    const copy=installed(),runner=fakeInstaller();
    const result=invoke(['--yes','--json'],runner);
    expect(result.status,result.stdout+result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).actions.map(action=>action.type)).toEqual(['deinstall','lifecycle']);
    expect(fs.existsSync(copy)).toBe(false);
    expect(manifest()).toContain('lifecycle: active');
    expect(manifest()).toContain('enabled: false');
  },20000);
  it('removes a junction entry without deleting the canonical source',()=>{
    const file=path.join(workspace,'skills','active','meta','sample-skill','skill.yaml');
    fs.writeFileSync(file,manifest().replace('targets: [codex, opencode]','targets: [codex, opencode, claude-code]'));
    const destination=path.join(workspace,'.claude','skills','sample-skill');
    fs.mkdirSync(path.dirname(destination),{recursive:true});
    fs.symlinkSync(path.dirname(file),destination,process.platform==='win32'?'junction':'dir');
    const preview=invoke(['--harness','claude-code','--json']);
    const result=invoke(['--harness','claude-code','--yes','--expect',JSON.parse(preview.stdout).data.plan_ref,'--json']);
    expect(result.status,result.stdout+result.stderr).toBe(0);
    expect(fs.existsSync(destination)).toBe(false);
    expect(fs.existsSync(path.join(path.dirname(file),'SKILL.md'))).toBe(true);
    expect(manifest()).toContain('lifecycle: active');
  });
  it('unsyncs a separate harness without changing the active lifecycle',()=>{
    const file=path.join(workspace,'skills','active','meta','sample-skill','skill.yaml');
    fs.writeFileSync(file,manifest().replace('targets: [codex, opencode]','targets: [codex, opencode, claude-code]'));
    const copy=installed('claude-code'),runner=fakeInstaller();
    const result=invoke(['--harness','claude-code','--yes','--json'],runner);
    expect(result.status,result.stdout+result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).data.lifecycleChanged).toBe(false);
    expect(JSON.parse(result.stdout).warnings[0].type).toBe('temporary-unsync');
    expect(fs.existsSync(copy)).toBe(false);
    expect(manifest()).toContain('lifecycle: active');
  },20000);
});
