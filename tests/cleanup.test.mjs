// Cleanup: removed surfaces stay removed, kept ones keep working.
import {describe,it,expect,afterEach} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const hasLabEngine=fs.existsSync(fileURLToPath(new URL('../scripts/skill-lab/skilllab.py',import.meta.url)));
const labUnavailable='Skill Lab is not part of Pitbox v0.1. See the roadmap.';
const temps=[];
afterEach(()=>{for(const dir of temps.splice(0))fs.rmSync(dir,{recursive:true,force:true});});
const run=(cwd,args)=>spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',timeout:30000,env:{...process.env,PITBOX_ROOT:cwd,SKILL_LAB_CONFIG:path.join(cwd,'.skill-lab','config.toml')}});
function workspace(){const dir=createWorkspaceFixture();temps.push(dir);return dir;}
function snapshot(dir){
  return fs.readdirSync(dir,{recursive:true}).sort().map(rel=>{
    const file=path.join(dir,rel);
    return [rel,fs.statSync(file).isDirectory()?null:fs.readFileSync(file).toString('base64')];
  });
}
const manifest=dir=>path.join(dir,'skills','active','meta','sample-skill','skill.yaml');
const help=()=>spawnSync(process.execPath,[cli,'--help'],{encoding:'utf8',timeout:30000,env:{...process.env,COLUMNS:'120'}}).stdout;

describe('zones are gone',()=>{
  it('validate ignores a stray zone field',()=>{
    const dir=workspace();
    fs.appendFileSync(manifest(dir),'zone: bogus\n');
    const result=run(dir,['validate','--json']);
    expect(result.status,result.stdout).toBe(0);
    expect(result.stdout).not.toContain('zone');
  },30000);
  it('rejects --zone on search and provenance set',()=>{
    const dir=workspace();
    expect(run(dir,['search','sample','--zone','team']).stderr).toContain('Unknown option --zone');
    expect(run(dir,['provenance','set','sample-skill','--zone','team']).stderr).toContain('Unknown option --zone');
  },30000);
  it('help never mentions zones',()=>{
    expect(help().toLowerCase()).not.toContain('zone');
  },30000);
});

describe('modules are gone',()=>{
  it('a Skill that still carries module: validates, shows in status and can be synced',()=>{
    const dir=workspace();
    fs.writeFileSync(manifest(dir),fs.readFileSync(manifest(dir),'utf8').replace('module: null','module: workflows-md'));
    expect(run(dir,['validate','--json']).status).toBe(0);
    const status=JSON.parse(run(dir,['status','--json']).stdout);
    expect(status.data.skills.find(skill=>skill.name==='sample-skill')).toEqual(expect.objectContaining({name:'sample-skill',version:'1.0.0',lifecycle:'active',enabled:true,source_id:expect.stringMatching(/^[a-z]+:/)}));
    const sync=run(dir,['sync','sample-skill','--target','codex','--json']);
    expect(sync.status,sync.stdout).toBe(0);
    expect(JSON.parse(run(dir,['library','list','--json']).stdout).ok).toBe(true);
  },30000);
});

describe('dead commands are gone',()=>{
  it('status lists staged (inbox) Skills, replacing ingest list',()=>{
    const dir=workspace();
    const staged=path.join(dir,'skills','inbox','meta','sample-skill');
    fs.mkdirSync(path.dirname(staged),{recursive:true});
    fs.renameSync(path.dirname(manifest(dir)),staged);
    fs.writeFileSync(path.join(staged,'skill.yaml'),fs.readFileSync(path.join(staged,'skill.yaml'),'utf8').replace('lifecycle: active','lifecycle: inbox'));
    const status=JSON.parse(run(dir,['status','--json']).stdout);
    expect(status.data.skills.find(skill=>skill.name==='sample-skill').lifecycle).toBe('inbox');
    const text=run(dir,['status']).stdout;
    expect(text).toMatch(/^Skill\s+Version\s+Lifecycle/m);
    expect(text).toMatch(/sample-skill\s+1\.0\.0\s+inbox/);
  },30000);
});

describe('small strands finished',()=>{
  it('explains an empty library list',()=>{
    expect(run(workspace(),['library','list']).stdout.trim()).toBe('No libraries yet.');
  });
  it.each([
    [['search','sample','--typo'],'pitbox search --help'],
    [['provenance','set','sample-skill','--typo'],'pitbox provenance --help'],
    [['registry','check','--typo'],'pitbox registry --help'],
    [['search','sample','--force'],'pitbox search --help'],
    [['lab','status','--typo'],'pitbox help'],
    [['audit','report','--force'],'pitbox help'],
    [['export','product','--typo'],'pitbox help']
  ])('gives usable command help for %j',(args,hint)=>{
    const dir=workspace(),before=snapshot(dir);
    const response=run(dir,args);
    expect(response.status).toBe(1);
    if(args[0]==='lab'&&!hasLabEngine){
      expect(response.stderr).toBe(labUnavailable+'\n');
      expect(response.stdout).toBe('');
    }else expect(response.stderr).toContain(`Run ${hint}`);
    expect(response.stderr).not.toContain('sample --help');
    expect(snapshot(dir)).toEqual(before);
  });
  it('help lists the request queue and both audits once each and hides internal routes',()=>{
    const json=JSON.parse(spawnSync(process.execPath,[cli,'--help','--json'],{encoding:'utf8',timeout:30000}).stdout);
    const syntaxes=json.data.sections.flatMap(section=>section.commands.map(([syntax])=>syntax));
    const heads=syntaxes.map(syntax=>syntax.split(' ').filter((word,index)=>index===0||/^[a-z][a-z|-]*$/.test(word)).slice(0,2).join(' '));
    expect(heads.length).toBe(new Set(heads).size);
    for(const head of ['requests list','requests show','requests approve|deny','trigger-audit','duplicate-audit'])expect(heads).toContain(head);
    for(const hidden of ['export','audit','deps','lab'])expect(heads.filter(head=>head.split(' ')[0]===hidden)).toEqual([]);
  },30000);
  it('library list shows the library IDs Skills actually use',()=>{
    const dir=workspace();
    fs.writeFileSync(manifest(dir),fs.readFileSync(manifest(dir),'utf8').replace('library: null','library: demo-library'));
    const list=JSON.parse(run(dir,['library','list','--json']).stdout);
    expect(list.data.libraries).toEqual([{id:'demo-library',active_members:1,description:''}]);
  },30000);
  it('ships a package library default without category names',()=>{
    const defaults=fs.readFileSync(fileURLToPath(new URL('../registry/libraries.yaml',import.meta.url)),'utf8');
    for(const category of ['pm:','meta:','engineering:'])expect(defaults).not.toContain(category);
  });
});

describe('removed commands',()=>{
  const removed=[['module','list'],['module','enable','x'],['device','export','--all'],['device','pull','--from','x'],
    ['ingest','list'],['ingest','claim','x'],['ingest','archive','x'],['ingest','promote','x'],
    ['git','bootstrap'],['git','checkpoint'],['git','rollback','HEAD'],['publish','skill','sample-skill'],['library','publish','x'],
    ['library','prefix','x','y'],['lab','ingest-skillify','event.json'],['deps','check'],['deps','update']];
  it.each(removed)('%s %s refuses the unavailable command without mutation',(...route)=>{
    const dir=workspace();
    const before=snapshot(dir);
    const result=run(dir,[...route,'--yes','--json']);
    expect(result.status).toBe(1);
    const response=JSON.parse(result.stdout);
    if(route[0]==='lab'&&!hasLabEngine){
      expect(response.ok).toBe(false);
      expect(response.command).toBe('lab ingest-skillify');
      expect(response.errors).toEqual([{code:'failed',message:labUnavailable}]);
      expect(result.stderr).toBe('');
    }else expect(response.errors[0].message).toMatch(/^Unknown command/);
    expect(fs.readdirSync(dir).sort()).toEqual(['registry','skills']);
    expect(snapshot(dir)).toEqual(before);
  },30000);
  it('help names no removed command',()=>{
    const text=help();
    for(const name of [' module ',' device ','ingest list','ingest claim',' git ','library prefix','ingest-skillify'])expect(text).not.toContain(name);
    // The removed top-level publish command; pack publish is the Pack release route.
    expect(text).not.toMatch(/(?<!pack) publish /);
    expect(text).not.toMatch(/\blab\b/);
  },30000);
});

 it('ships the same public operator Skill in the package and plugin',()=>{
   const read=rel=>fs.readFileSync(fileURLToPath(new URL(`../${rel}`,import.meta.url)),'utf8');
   const skill=read('examples/skills/pitbox/SKILL.md');
   expect(skill).toBe(read('plugins/claude-code/skills/pitbox/SKILL.md'));
   expect(skill).toContain('~/pitbox');
   expect(skill).toContain('lifecycle `inbox`');
   expect(skill).not.toMatch(/pitbox inbox|identical alias/);
   for(const rel of ['examples/skills/pitbox/SKILL.md','examples/skills/skill-lifecycle-manager/SKILL.md']){
     expect(read(rel)).not.toMatch(/audit report|publish-audit|export product|`lab`/);
   }
 });
