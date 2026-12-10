import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {afterEach,expect,it} from 'vitest';
import {cli,isolatedCli} from './fixtures/isolated-cli.mjs';
import {readYaml,writeYaml} from '../scripts/lib/workspace.mjs';

const fixtures=[];
afterEach(()=>{for(const f of fixtures.splice(0))f.cleanup();});
function fixture(){const f=isolatedCli();fixtures.push(f);f.apply(['init',f.root]);return f;}
const snapshot=dir=>fs.readdirSync(dir,{recursive:true}).filter(file=>fs.lstatSync(path.join(dir,file)).isFile()).sort().map(file=>[file,fs.readFileSync(path.join(dir,file)).toString('base64'),fs.statSync(path.join(dir,file)).mtimeMs]);

it('doctor reports health checks and hints without modifying workspace or HOME',()=>{
  const f=fixture();f.apply(['registry','build']);
  const before=[snapshot(f.root),snapshot(f.home)];
  const doctor=f.run(['doctor','--verbose']);
  expect(doctor.data.checks).toEqual(expect.arrayContaining([
    expect.objectContaining({id:'workspace',status:'pass'}),
    expect.objectContaining({id:'registry',status:'pass'}),
    expect.objectContaining({id:'mcp',status:'pass'}),
    expect.objectContaining({id:'packs',status:'info'})
  ]));
  expect(doctor.data.checks.filter(check=>check.id.startsWith('target:')).map(check=>check.id))
    .toEqual(['target:claude-code','target:agents','target:pi','target:opencode','target:cursor']);
  for(const check of doctor.data.checks)expect(check.hint).toEqual(expect.any(String));
  expect([snapshot(f.root),snapshot(f.home)]).toEqual(before);
});

it('doctor warns for stale projections, missing ignore rules, large logs and offline installer',()=>{
  const f=fixture();fs.writeFileSync(path.join(f.root,'.gitignore'),'');
  fs.appendFileSync(path.join(f.root,'registry','skills.yaml'),'# stale projection\n');
  fs.writeFileSync(path.join(f.root,'registry','operations.jsonl'),'x'.repeat(10*1024*1024+1));
  fs.rmSync(path.join(f.base,'tools','npx-cli.js'));
  const checks=f.run(['doctor']).data.checks;
  for(const id of ['registry','gitignore','ops','installer'])expect(checks.find(check=>check.id===id).status).toBe('warn');
  expect(checks.find(check=>check.id==='installer').message).toContain('offline: skipped');
  expect(checks.find(check=>check.id==='ops').hint).toContain('ops clear');
});

it('doctor fails with a fix hint when registry is unreadable',()=>{
  const f=fixture();fs.writeFileSync(path.join(f.root,'registry','skills.yaml'),'product: pitbox\nskills: [invalid: yaml');
  const result=spawnSync(process.execPath,[cli,'doctor','--json'],{env:f.env,encoding:'utf8',timeout:30000});
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).data.checks).toContainEqual(expect.objectContaining({id:'registry',status:'fail',hint:expect.stringContaining('registry build')}));
});

it('doctor fails for a target whose folder is a file',()=>{
  const f=fixture(),target=path.join(f.home,'.claude','skills');
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,'not a folder');
  const result=spawnSync(process.execPath,[cli,'doctor','--json'],{env:f.env,encoding:'utf8',timeout:30000});
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).data.checks).toContainEqual(expect.objectContaining({id:'target:claude-code',status:'fail',hint:expect.stringContaining('permissions')}));
});

it('doctor treats new shared folders and uninstalled harnesses as notes',()=>{
  const f=fixture(),checks=f.run(['doctor','--verbose']).data.checks;
  for(const id of ['agents','claude-code'])expect(checks).toContainEqual(expect.objectContaining({id:`target:${id}`,status:'info',message:'Folder absent; created on first sync'}));
  for(const agent of ['Pi','OpenCode','Grok Build'])expect(checks).toContainEqual(expect.objectContaining({status:'info',message:`${agent} not installed; skipped`}));
});

it('doctor keeps optional own folder notes when the harness config exists',()=>{
  const f=fixture();fs.mkdirSync(path.join(f.home,'.pi'));
  expect(f.run(['doctor','--verbose']).data.checks).toContainEqual(expect.objectContaining({id:'target:pi',status:'info',message:'Optional own folder absent; this agent reads ~/.agents/skills (General agents)'}));
});

it.each(['registry','manifest'])('doctor warns once about a retired target listed only in the %s',source=>{
  const f=fixture();
  expect(f.run(['doctor']).warnings).not.toContainEqual(expect.objectContaining({type:'retired-target'}));
  if(source==='registry'){
    const defaults=fs.readFileSync(new URL('../registry/harnesses.yaml',import.meta.url),'utf8');
    fs.writeFileSync(path.join(f.root,'registry/harnesses.yaml'),defaults.trimEnd()+'\n  github-copilot: {enabled: false}\n');
  }else{
    const file=path.join(f.root,'skills/active/meta/pitbox/skill.yaml');
    const manifest=readYaml(file);
    manifest.targets.push('github-copilot');
    writeYaml(file,manifest);
    fs.writeFileSync(path.join(f.root,'registry/skills.yaml'),'product: pitbox\nskills: []\n');
  }
  const result=f.run(['doctor']);
  const warnings=result.warnings.filter(({message})=>/copilot/i.test(message));
  expect(warnings).toEqual([{type:'retired-target',message:expect.stringContaining('removed in v0.1.0'),hint:expect.stringContaining('registry/harnesses.yaml')}]);
  expect(result.data.checks.filter(({id})=>id==='retired-target')).toEqual([
    expect.objectContaining({status:'warn',message:warnings[0].message})
  ]);
});

it.each(['agents','claude-code'])('first native sync creates the absent %s folder',target=>{
  const f=fixture(),source=path.join(f.base,'source');fs.mkdirSync(source);fs.writeFileSync(path.join(source,'SKILL.md'),'# Fixture');
  const module=new URL('../scripts/lib/target-install.mjs',import.meta.url).href;
  const result=spawnSync(process.execPath,['--input-type=module','-e',`import {nativeInstall} from ${JSON.stringify(module)};nativeInstall(${JSON.stringify(source)},${JSON.stringify(target)},'example',{workspaceRoot:${JSON.stringify(f.root)}});`],{env:f.env,encoding:'utf8',timeout:10000});
  expect(result.status,result.stderr).toBe(0);
  expect(fs.existsSync(path.join(f.home,target==='agents'?'.agents':'.claude','skills','example','SKILL.md'))).toBe(true);
});

it('doctor fails for a broken target link',()=>{
  const f=fixture(),target=path.join(f.home,'.claude','skills');fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.symlinkSync(path.join(f.base,'absent'),target,'junction');
  const result=spawnSync(process.execPath,[cli,'doctor','--json'],{env:f.env,encoding:'utf8',timeout:30000});
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).data.checks).toContainEqual(expect.objectContaining({id:'target:claude-code',status:'fail'}));
});

it('doctor fails when the existing target parent is inaccessible',()=>{
  const f=fixture(),probe=path.join(f.base,'deny-access.mjs');
  fs.writeFileSync(probe,`import fs from 'node:fs';const access=fs.accessSync;fs.accessSync=(file,...args)=>{if(file===${JSON.stringify(f.home)})throw Object.assign(new Error('Access denied'),{code:'EACCES'});return access(file,...args);};`);
  const result=spawnSync(process.execPath,[cli,'doctor','--json'],{env:{...f.env,NODE_OPTIONS:f.env.NODE_OPTIONS+' --import='+pathToFileURL(probe).href},encoding:'utf8',timeout:30000});
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).data.checks).toContainEqual(expect.objectContaining({id:'target:agents',status:'fail',message:'Folder inaccessible: EACCES'}));
});
