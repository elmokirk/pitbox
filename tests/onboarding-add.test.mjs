import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import YAML from 'yaml';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {tempDir,removeTemps,runCli} from './fixtures/stranger.mjs';
import {normalizeInput} from '../scripts/lib/input-normalizer.mjs';
const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url)),roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});removeTemps();});
describe('add and bare Pitbox',()=>{
  it('recognizes owner/repo/skill without interpreting real local folders as GitHub',()=>{
    expect(normalizeInput('example/tools/one-skill')).toMatchObject({kind:'github',url:'https://github.com/example/tools',selectedSkill:'one-skill'});
    expect(normalizeInput('example/tools/../secret').kind).not.toBe('github');
  });
  it('add and ingest-from have identical plans and strict behavior',()=>{
    const root=createWorkspaceFixture();roots.push(root);fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');const source=tempDir(),home=tempDir();
    fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: fresh-skill\ndescription: Example.\n---\n# Example\n');
    const run=cmd=>JSON.parse(runCli(cli,root,[cmd,source,'--strict','--json'],home).stdout);
    const add=run('add'),ingest=run('ingest-from');
    expect(add.ok).toBe(true);expect(add.plan).toEqual(ingest.plan);expect(add.data).toEqual(ingest.data);
    expect(fs.existsSync(path.join(root,'ingest','raw'))).toBe(false);
  });
  it('without a workspace explains init and adopt without printing full help',()=>{
    const cwd=tempDir(),home=tempDir(),result=runCli(cli,cwd,[],home);
    expect(result.status).toBe(0);expect(result.stdout).toContain('pitbox init');expect(result.stdout).toContain('pitbox adopt');
    expect(result.stdout).not.toContain('Find & inspect');
  });
  it('with a workspace shows Skills, harnesses, pending requests and three next commands',()=>{
    const root=createWorkspaceFixture();roots.push(root);fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');const home=tempDir();
    const requests=path.join(root,'registry','_requests');fs.mkdirSync(requests);
    fs.writeFileSync(path.join(requests,'req-one.json'),JSON.stringify({id:'req-one',skill:'sample-skill',action:'sync',status:'pending'}));
    const result=runCli(cli,root,[],home);
    expect(result.status).toBe(0);expect(result.stdout).toMatch(/2 Skills.*0 skill folders.*1 pending request\./);
    for(const cmd of ['pitbox add','pitbox harness audit','pitbox requests list'])expect(result.stdout).toContain(cmd);
    const json=JSON.parse(runCli(cli,root,['--json'],home).stdout);
    expect(json.command).toBe('status');expect(json.data.next_commands).toHaveLength(3);
  });
  it('counts only harness folders present on disk and uses singular words',()=>{
    const root=createWorkspaceFixture();roots.push(root);fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');const home=tempDir();
    fs.rmSync(path.join(root,'skills','active','meta','sample-helper'),{recursive:true});
    fs.mkdirSync(path.join(home,'.claude','skills'),{recursive:true});
    expect(runCli(cli,root,[],home).stdout).toMatch(/1 Skill, 1 skill folder, 0 pending requests\./);
    fs.mkdirSync(path.join(home,'.agents','skills'),{recursive:true});
    const json=JSON.parse(runCli(cli,root,['--json'],home).stdout);
    expect(json.data.skill_folders).toBe(2);
    // Four harnesses share this folder; legacy folders do not add canonical destinations.
    for(const dir of ['.cursor/skills','.pi/agent/skills','.config/opencode/skills'])fs.mkdirSync(path.join(home,dir),{recursive:true});
    expect(JSON.parse(runCli(cli,root,['--json'],home).stdout).data.skill_folders).toBe(2);
    expect(json.data).not.toHaveProperty('harnesses');
  });
  it('bare --json without a workspace provides the default init suggestion',()=>{
    const home=tempDir(),cwd=tempDir(),result=runCli(cli,cwd,['--json'],home),json=JSON.parse(result.stdout);
    const command=`pitbox init "${path.join(home,'pitbox')}"`;
    expect(result.status).toBe(0);expect(json.data).toEqual({workspace:false,next_commands:[command,'pitbox adopt']});
    expect(runCli(cli,cwd,[],home).stdout).toContain(command);
  });
  it('add usage and failed envelopes name add',()=>{
    const root=createWorkspaceFixture();roots.push(root);fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');const home=tempDir();
    const usage=runCli(cli,root,['add'],home);expect(usage.stderr).toContain('pitbox add');expect(usage.stderr).not.toContain('ingest-from');
    const failed=runCli(cli,root,['add','missing-source','--json'],home);expect(failed.status).toBe(1);expect(JSON.parse(failed.stdout).command).toBe('add');
  });
  it('resolves suffix selections and rejects conflicts',()=>{
    const root=createWorkspaceFixture();roots.push(root);fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');const base=tempDir(),home=tempDir(),upstream=path.join(base,'example','tools');
    for(const name of ['fresh-skill','other-skill']){const dir=path.join(upstream,'skills',name);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'SKILL.md'),`---\nname: ${name}\ndescription: Fixture.\n---\nExample.\n`);}
    for(const args of [['init','-q'],['add','-A'],['-c','user.name=Example','-c','user.email=test@example.com','commit','-qm','fixture']])expect(spawnSync('git',args,{cwd:upstream}).status).toBe(0);
    const env={...process.env,GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(base).href}/.insteadOf`,GIT_CONFIG_VALUE_0:'https://github.com/'};
    const run=args=>JSON.parse(runCli(cli,root,['add',...args,'--json'],home,env).stdout);
    const selected=run(['example/tools/fresh-skill']);expect(selected.ok).toBe(true);expect(selected.plan.filter(p=>p.type==='stage').map(p=>p.target)).toEqual(['fresh-skill']);
    for(const command of ['add','ingest-from']){
      const matching=JSON.parse(runCli(cli,root,[command,'example/tools/fresh-skill','--skill','fresh-skill','--json'],home,env).stdout);
      expect(matching.plan).toEqual(selected.plan);expect(matching.data).toEqual(selected.data);
      const suffix=JSON.parse(runCli(cli,root,[command,'example/tools/fresh-skill','--json'],home,env).stdout);
      expect(suffix.plan).toEqual(selected.plan);expect(suffix.data).toEqual(selected.data);
      const conflict=runCli(cli,root,[command,'example/tools/fresh-skill','--skill','other-skill','--json'],home,env);
      expect(conflict.status).toBe(1);expect(JSON.parse(conflict.stdout).errors[0].message).toMatch(/conflicts with --skill/);
    }
    for(const args of [['example/tools','--skill','fresh-skill'],['example/tools','-s','fresh-skill'],['npx skills add example/tools --skill fresh-skill'],['npx skills add example/tools/fresh-skill']]){
      const result=run(args);expect(result.ok).toBe(true);expect(result.plan).toEqual(selected.plan);expect(result.data).toEqual(selected.data);
    }
    expect(run(['example/tools']).plan.filter(p=>p.type==='stage').map(p=>p.target).sort()).toEqual(['fresh-skill','other-skill']);
    for(const flag of ['--skill','-s']){
      const alias=JSON.parse(runCli(cli,root,['ingest-from','example/tools',flag,'fresh-skill','--json'],home,env).stdout);
      expect(alias.ok).toBe(true);expect(alias.data).toEqual(selected.data);expect(alias.plan).toEqual(selected.plan);
    }
    const local=run([path.join(upstream,'skills','fresh-skill')]);
    const apply=runCli(cli,root,['add',path.join(upstream,'skills','fresh-skill'),'--yes','--expect',local.data.plan_ref,'--json'],home);
    expect(apply.status,apply.stdout).toBe(0);expect(fs.existsSync(path.join(root,'skills','inbox','knowledge','fresh-skill','SKILL.md'))).toBe(true);
  // 17 CLI runs, each a real git clone: 14-18 s locally, 33 s on hosted Windows runners.
  },90000);
  it('applies publication with a reviewed reference without --json',()=>{
    const root=createWorkspaceFixture();roots.push(root);fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');const home=tempDir(),args=['provenance','set','sample-skill','--publication','eligible','--json'];
    const preview=JSON.parse(runCli(cli,root,args,home).stdout);expect(preview.ok).toBe(true);
    const file=path.join(root,'skills','active','meta','sample-skill','skill.yaml');
    expect(YAML.parse(fs.readFileSync(file,'utf8')).publication).toBe('private');
    const textArgs=args.filter(arg=>arg!=='--json');
    for(const ref of [null,'0'.repeat(64)])expect(runCli(cli,root,[...textArgs,'--yes',...(ref?['--expect',ref]:[])],home).status).toBe(1);
    expect(runCli(cli,root,[...textArgs,'--yes','--expect',preview.data.plan_ref],home).status).toBe(0);
    expect(YAML.parse(fs.readFileSync(file,'utf8')).publication).toBe('eligible');
    expect(runCli(cli,root,['provenance','set','sample-skill','--publication','wrong','--yes','--json'],home).status).toBe(1);
    const help=runCli(cli,root,['help','all'],home).stdout;expect(help).toContain('provenance');expect(help).toContain('publish-audit');
  });
  it('exports a local Skill from a fresh workspace using only CLI writes',()=>{
    const base=tempDir(),root=path.join(base,'workspace'),source=path.join(base,'source'),home=tempDir(),out=path.join(base,'pack');
    fs.mkdirSync(source);fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: fresh-tool\ndescription: Fixture.\n---\nExample.\n');
    const license=path.join(base,'LICENSE');fs.writeFileSync(license,'MIT\n');
    const run=args=>{const result=runCli(cli,base,args,home,{...process.env,PITBOX_ROOT:root});expect(result.status,result.stdout+result.stderr).toBe(0);return JSON.parse(result.stdout);};
    run(['init',root,'--yes','--json']);
    // Resolve the new workspace through cwd, without modifying registry metadata by hand.
    const inWorkspace=args=>{const result=runCli(cli,root,[...args,'--json'],home);expect(result.status,result.stdout+result.stderr).toBe(0);return JSON.parse(result.stdout);};
    for(const args of [['add',source],['provenance','set','fresh-tool','--publication','eligible','--layer','internal','--handle','example'],['pack','create','fresh-tools','--members','fresh-tool','--description','Local tools']]){
      const preview=inWorkspace(args);inWorkspace([...args,'--yes','--expect',preview.data.plan_ref]);
    }
    const args=['pack','export','fresh-tools','--repo','example/fresh-tools','--owner','Example','--license',license,'--out',out];
    const preview=inWorkspace(args),applied=inWorkspace([...args,'--yes','--expect',preview.data.plan_ref]);
    expect(applied.data.next_commands).toEqual(['pitbox pack publish fresh-tools --repo example/fresh-tools']);
    expect(fs.existsSync(path.join(out,'skills','fresh-tool','SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(out,'skills','fresh-tool','skill.yaml'))).toBe(false);
    expect(inWorkspace([...args,'--check']).ok).toBe(true);
  });
  it('names publication rather than an implicit require-plan flag in text errors',()=>{
    const root=createWorkspaceFixture();roots.push(root);const home=tempDir();
    fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
    const result=runCli(cli,root,['provenance','set','sample-skill','--publication','eligible'],home);
    expect(result.status).toBe(1);expect(result.stderr).toContain('--publication needs a --json preview, then --yes --expect <plan_ref>');
    expect(result.stderr).not.toContain('--require-plan');
  });
  it('prints a pack create apply instruction and visible add next steps',()=>{
    const root=createWorkspaceFixture();roots.push(root);const home=tempDir();
    fs.writeFileSync(path.join(root,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
    const args=['pack','create','fixture-tools','--members','sample-skill'];
    const preview=JSON.parse(runCli(cli,root,[...args,'--json'],home).stdout);
    expect(runCli(cli,root,args,home).stdout.trim().split('\n').at(-1)).toBe(`Next: pitbox pack create fixture-tools --members sample-skill --yes --expect ${preview.data.plan_ref}`);
    const source=tempDir();fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: fresh-skill\ndescription: Example.\n---\nExample.\n');
    // add without --install applies only a reviewed plan (plan 0.1.1 D4).
    const staged=JSON.parse(runCli(cli,root,['add',source,'--json'],home).stdout);
    const applied=runCli(cli,root,['add',source,'--yes','--expect',staged.data.plan_ref],home);
    expect(applied.status,applied.stdout+applied.stderr).toBe(0);
    expect(applied.stdout).not.toContain('pitbox registry build');expect(applied.stdout).toContain('PLAN projection: registry/skills.yaml');expect(applied.stdout).not.toContain('metadata-sync');
    expect(runCli(cli,root,['help','all'],home).stdout).toContain('registry build');
  });
});
