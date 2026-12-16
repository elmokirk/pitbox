// Legacy rename (AC-R1 to AC-R4): the legacy group commands leave the product and the manifest field is `bundle`.
// AC-R4: the linter runs here; the pre-existing suite is `npm test`, recorded in the job evidence.
import {describe,it,expect,afterEach} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(repo,'scripts','skillctl.mjs');
// The export never ships its allowlist: its absence marks a product tree, with or without Git metadata.
const exportedTree=!fs.existsSync(path.join(repo,'export-allowlist.txt'));
const allowlist=JSON.parse(fs.readFileSync(path.join(repo,'tests','fixtures','68-library-allowlist.json'),'utf8'));
const WORD=/librar/i;
const temps=[];
afterEach(()=>{for(const dir of temps.splice(0))fs.rmSync(dir,{recursive:true,force:true});});
const run=(cwd,args)=>spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',timeout:60000,env:{...process.env,PITBOX_ROOT:cwd}});
const json=(cwd,args)=>{
  const result=run(cwd,[...args,'--json']);
  return {status:result.status,stdout:result.stdout,body:JSON.parse(result.stdout)};
};
function workspace(){const dir=createWorkspaceFixture();temps.push(dir);return dir;}
const manifestPath=(dir,name)=>path.join(dir,'skills','active','meta',name,'skill.yaml');
const isText=file=>!/\.(?:png|jpe?g|gif|webp|ico|woff2?|ttf|otf|mp4|webm|zip|tgz|gz)$/i.test(file);

// A 0.1.0 workspace: manifests and the registry projection carry the old key.
function legacyWorkspace(){
  const dir=workspace();
  for(const [name,value] of [['sample-skill','null'],['sample-helper','sample-skill']]){
    const file=manifestPath(dir,name);
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/^bundle: null$/m,`library: ${value}`));
  }
  expect(json(dir,['registry','build','--yes']).status).toBe(0);
  const registry=path.join(dir,'registry','skills.yaml');
  fs.writeFileSync(registry,fs.readFileSync(registry,'utf8').replaceAll(/^(\s+)bundle:/gm,'$1library:'));
  return dir;
}

describe('legacy rename, shipped tree and output',()=>{
  const scope=['scripts','ui','schemas','plugins','examples','docs','README.md'];
  const entryFor=(file,line)=>allowlist.entries.find(entry=>(entry.file===file||entry.file.endsWith('/')&&file.startsWith(entry.file))&&
    (entry.match===undefined||new RegExp(entry.match).test(line)));

  it('AC-R1 every occurrence in scripts, ui, schemas, plugins, examples, docs and README is allowlisted with a reason',({skip})=>{
    if(exportedTree)skip(true,'The product export contract omits files that the source vocabulary allowlist names.');
    const tracked=spawnSync('git',['ls-files','-z','--',...scope],{cwd:repo,encoding:'utf8'});
    const files=tracked.stdout.split('\0').filter(Boolean).filter(isText);
    expect(files.length).toBeGreaterThan(200);
    const unlisted=[],used=new Set();
    for(const file of files){
      const lines=fs.readFileSync(path.join(repo,file),'utf8').split(/\r?\n/);
      lines.forEach((line,index)=>{
        if(!WORD.test(line))return;
        const entry=entryFor(file,line);
        if(entry)used.add(entry);else unlisted.push(`${file}:${index+1}: ${line.trim().slice(0,160)}`);
      });
    }
    expect(unlisted).toEqual([]);
    for(const entry of allowlist.entries)expect(entry.reason,JSON.stringify(entry)).toMatch(/\S{3}/);
    expect(allowlist.entries.filter(entry=>!used.has(entry)).map(entry=>entry.file+' '+(entry.match??''))).toEqual([]);
  });

  it('help output never names the old group word (AC-R1 helper)',()=>{
    // pitbox --help lists the stable commands only (plan 0.1.1 E1); help all lists every command.
    const help=run(repo,['help','all']).stdout;
    const commands=[...new Set(help.match(/^ {2,}([a-z][a-z-]*)/gm).map(line=>line.trim()))];
    expect(commands.length).toBeGreaterThan(20);
    for(const args of [['--help'],['help','all'],...commands.map(command=>['help',command])]){
      const result=run(repo,args);
      expect(result.stdout+result.stderr,args.join(' ')).not.toMatch(WORD);
    }
  },120000);

  it('read commands report bundle and never the old key in --json output (AC-R1 helper)',()=>{
    const dir=legacyWorkspace();
    for(const args of [['status'],['status','--all'],['validate'],['search','sample','--all'],['registry','report'],['registry','check'],
      ['harness','audit'],['provenance','list'],['trigger-audit','all'],['skill-files','sample-helper'],['settings','show'],['doctor']]){
      const {stdout}=json(dir,args);
      expect(stdout,args.join(' ')).not.toMatch(WORD);
    }
  },180000);
});

describe('legacy rename, 0.1.0 workspaces',()=>{
  it('RISK-GLM2-11 only the write that converts the projection warns about the upgrade',()=>{
    const args=['registry','build'];
    const dir=legacyWorkspace();
    expect(json(dir,args).body.warnings).not.toContainEqual(expect.objectContaining({type:'workspace-upgraded'}));
    const first=json(dir,[...args,'--yes']);
    expect(first.status).toBe(0);
    expect(first.body.warnings).toContainEqual(expect.objectContaining({type:'workspace-upgraded',
      message:expect.stringMatching(/0\.1\.0.*upgrade/i)}));
    expect(json(dir,[...args,'--yes']).body.warnings).not.toContainEqual(expect.objectContaining({type:'workspace-upgraded'}));
    const text=run(legacyWorkspace(),[...args,'--yes']);
    expect(text.stdout).toMatch(/^WARN .*0\.1\.0.*upgrade/im);
    const partial=legacyWorkspace(),map=path.join(partial,'REPO_MAP.md');
    fs.unlinkSync(map);
    fs.mkdirSync(map);
    const interrupted=json(partial,[...args,'--yes']);
    expect(interrupted.status).not.toBe(0);
    expect(interrupted.body.warnings.filter(warning=>warning.type==='workspace-upgraded')).toHaveLength(1);
    fs.rmdirSync(map);
    expect(json(partial,[...args,'--yes']).body.warnings).not.toContainEqual(expect.objectContaining({type:'workspace-upgraded'}));
  },120000);

  it('AC-R2 reads report bundle, the first write stores bundle without the old key, doctor counts what is left',()=>{
    const dir=legacyWorkspace();
    expect(json(dir,['validate']).status).toBe(0);
    const status=json(dir,['status']).body.data.skills;
    expect(status.find(skill=>skill.name==='sample-helper')).toBeDefined();
    const report=json(dir,['registry','report']).body;
    expect(fs.readFileSync(path.join(dir,'registry','install-status.json'),'utf8')).not.toMatch(WORD);
    expect(JSON.parse(fs.readFileSync(path.join(dir,'registry','install-status.json'),'utf8')).skills
      .find(skill=>skill.name==='sample-helper')).toMatchObject({bundle:'sample-skill'});
    expect(report.ok).toBe(true);
    const hit=json(dir,['search','sample','--all']).body.data.results.find(result=>result.name==='sample-helper');
    expect(hit).toMatchObject({bundle:'sample-skill'});
    const doctor=()=>json(dir,['doctor']).body.warnings.find(warning=>warning.type==='doctor-manifest-keys')?.message;
    expect(doctor()).toMatch(/^2 manifest\(s\) still carry the 0\.1\.0 key for bundle/);

    const args=['provenance','set','sample-helper','--labels','upgraded'];
    const preview=json(dir,args).body;
    const applied=json(dir,[...args,'--yes',...(preview.data?.plan_ref?['--expect',preview.data.plan_ref]:[])]);
    expect(applied.status,applied.stdout).toBe(0);
    const written=fs.readFileSync(manifestPath(dir,'sample-helper'),'utf8');
    expect(written).toMatch(/^bundle: sample-skill$/m);
    expect(written).not.toMatch(WORD);
    expect(fs.readFileSync(manifestPath(dir,'sample-skill'),'utf8')).toMatch(/^library: null$/m);
    expect(doctor()).toMatch(/^1 manifest\(s\) still carry/);
  },180000);

  it('doctor and registry check explain a 0.1.0 projection and name the way forward',()=>{
    const dir=legacyWorkspace();
    const check=json(dir,['registry','check']);
    expect(check.status).toBe(1);
    expect(check.body.errors.map(error=>error.hint)).toContain('registry/skills.yaml and REPO_MAP.md were written by Pitbox 0.1.0. '
      +'Run pitbox registry build --yes once to refresh them.');
    expect(run(dir,['registry','check']).stdout).toContain('TIP: registry/skills.yaml and REPO_MAP.md were written by Pitbox 0.1.0.');
    const doctor=json(dir,['doctor']).body.warnings.map(warning=>warning.message);
    const older=message=>message.startsWith('Registry written by Pitbox 0.1.0; ')&&message.includes('pitbox registry build --yes');
    expect(doctor.some(older)).toBe(true);
    expect(doctor.some(message=>message.includes('Pitbox 0.1.0 cannot read a manifest that 0.1.1 has written.'))).toBe(true);
    expect(json(dir,['registry','build','--yes']).status).toBe(0);
    expect(json(dir,['registry','check']).status).toBe(0);
  },180000);

  it('a rollback restores the original 0.1.0 manifest bytes',async()=>{
    const {writeManifest}=await import('../scripts/lib/manifest.mjs');
    const dir=workspace(),file=manifestPath(dir,'sample-helper');
    const original=fs.readFileSync(file,'utf8').replace(/^bundle: null$/m,'library: sample-skill # set by hand');
    fs.writeFileSync(file,original);
    const record={dir:path.dirname(file),manifestPath:file,manifestText:original};
    writeManifest(record,original,'test',{stamp:false,restore:true});
    expect(fs.readFileSync(file,'utf8')).toBe(original);
    writeManifest(record,original,'test',{stamp:false});
    expect(fs.readFileSync(file,'utf8')).toMatch(/^bundle: sample-skill # set by hand$/m);
  });

  it('exactly one module of the CLI knows the old manifest key (AC-R2 helper)',()=>{
    const fieldAccess=/\.library\b|(?<![\w-])library\s*:|['"`]library['"`]/;
    // The product export contract omits Git metadata, but the shipped CLI still has exactly one legacy reader.
    const files=exportedTree
      ? fs.readdirSync(path.join(repo,'scripts'),{recursive:true,withFileTypes:true})
          .filter(entry=>entry.isFile()).map(entry=>path.relative(repo,path.join(entry.parentPath,entry.name)).split(path.sep).join('/'))
      : spawnSync('git',['ls-files','-z','--','scripts'],{cwd:repo,encoding:'utf8'}).stdout.split('\0').filter(Boolean);
    const owners=files.filter(file=>fs.readFileSync(path.join(repo,file),'utf8').split(/\r?\n/).some(line=>fieldAccess.test(line)));
    expect(owners).toEqual(['scripts/lib/legacy-manifest.mjs']);
  });
});

describe('legacy rename, removed commands and options',()=>{
  // The standard error is what the same command returns for a made-up command or option.
  const removed=[
    [['library','list'],['no-such-command','list']],
    [['library','install','sample-skill'],['no-such-command','install','sample-skill']],
    [['activate','--library','sample-skill'],['activate','--no-such-option','sample-skill']],
    [['search','sample','--library','sample-skill'],['search','sample','--no-such-option','sample-skill']],
    [['trigger-audit','--library','sample-skill'],['trigger-audit','--no-such-option','sample-skill']],
    [['harness','sync','--library','sample-skill'],['harness','sync','--no-such-option','sample-skill']],
    [['provenance','set','--library','sample-skill','--labels','x'],['provenance','set','--no-such-option','sample-skill','--labels','x']],
    [['registry','build','--with-libraries'],['registry','build','--no-such-option']]
  ];
  it('AC-R3 each removed command and option returns the standard error and writes nothing',()=>{
    const dir=workspace();
    const before=fs.readdirSync(dir,{recursive:true}).sort();
    const error=body=>body.errors.map(({code,message,hint})=>({code,message:message.replace(/--[a-z-]+/,'--X'),hint}));
    for(const [args,unknown] of removed){
      const result=json(dir,args),standard=json(dir,unknown);
      expect(result.status,args.join(' ')).not.toBe(0);
      expect(result.status,args.join(' ')).toBe(standard.status);
      expect(result.body.ok).toBe(false);
      expect(error(result.body),args.join(' ')).toEqual(error(standard.body));
    }
    expect(fs.readdirSync(dir,{recursive:true}).sort()).toEqual(before);
  },120000);

  it('activate without any selection still refuses, in preview and apply',()=>{
    // The apply takes the action lock under private/; Skills and registry stay untouched.
    const data=dir=>['skills','registry'].flatMap(top=>fs.readdirSync(path.join(dir,top),{recursive:true}).map(rel=>{
      const file=path.join(dir,top,rel);return [top,rel,fs.statSync(file).isFile()?fs.readFileSync(file,'utf8'):null];}));
    const dir=workspace(),before=data(dir);
    for(const args of [['activate','--accept-findings'],['activate','--accept-findings','--yes','--expect','a'.repeat(64)]]){
      const result=json(dir,args);
      expect(result.status,args.join(' ')).not.toBe(0);
      // An apply that carries --accept-findings is refused first by the owner-confirmation check at the router (plan 0.1.1 D1).
      if(args.includes('--yes'))expect(result.body.errors[0].code).toMatch(/^(?:not-found|owner-confirmation-required)$/);
      else expect(result.body).toMatchObject({ok:false,errors:[{code:'not-found',message:'Name at least one Skill.'}]});
    }
    expect(data(dir)).toEqual(before);
  });

  it('help all lists none of them (AC-R3 helper)',()=>{
    const all=run(repo,['help','all','--json']);
    const syntaxes=JSON.parse(all.stdout).data.sections.flatMap(section=>section.commands.map(([syntax])=>syntax));
    expect(syntaxes.filter(syntax=>/^library\b|--library|--with-libraries/.test(syntax))).toEqual([]);
    expect(run(repo,['help','all']).stdout).not.toMatch(WORD);
  });
});

describe('legacy rename, gate',()=>{
  // AC-R4 is the gate: the pre-existing suite runs as npm test (recorded in the evidence); the linter runs here.
  it('AC-R4 scripts, tests and plugins pass the linter',()=>{
    const result=spawnSync(process.execPath,[path.join(repo,'node_modules','eslint','bin','eslint.js'),'scripts','tests','plugins'],
      {cwd:repo,encoding:'utf8',timeout:240000});
    expect(result.status,result.stdout+result.stderr).toBe(0);
  },240000);
});
