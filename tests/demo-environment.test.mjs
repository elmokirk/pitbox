import {it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const repo=fileURLToPath(new URL('..',import.meta.url));
const read=file=>fs.readFileSync(path.join(repo,file),'utf8');
// Match original path tokens once; temporary paths can share the demo prefix.
const rewriteDemoPaths=(text,home,workspace)=>text.replace(/\/tmp\/pitbox-demo(?:-home)?(?=[/"'\s]|$)/g,match=>match.endsWith('-home')?home:workspace);

it('rewrites demo paths once when replacement paths contain a demo prefix',()=>{
  const home='/tmp/pitbox-demo-env-fixture/home',workspace='/tmp/pitbox-demo-env-fixture/workspace';
  expect(rewriteDemoPaths(`HOME=/tmp/pitbox-demo-home ROOT=/tmp/pitbox-demo STUB=${home}/npx`,home,workspace)).toBe(`HOME=${home} ROOT=${workspace} STUB=${home}/npx`);
  expect(rewriteDemoPaths('"/tmp/pitbox-demo-home/tmp" "/tmp/pitbox-demo/registry"',home,workspace)).toBe(`"${home}/tmp" "${workspace}/registry"`);
});
function findBash(pathEnv=process.env.PATH||'',programFiles=process.env.ProgramFiles,usable=file=>spawnSync(file,['--noprofile','--norc','-c','test -f "$1"','pitbox-bash',fileURLToPath(import.meta.url).replaceAll('\\','/')],{encoding:'utf8',timeout:5000}).status===0){
  const names=process.platform==='win32'?['bash.exe','bash']:['bash'];
  const candidates=pathEnv.split(path.delimiter).filter(Boolean).flatMap(dir=>names.map(name=>path.join(dir,name)));
  if(process.platform==='win32'&&programFiles)candidates.push(path.join(programFiles,'Git/bin/bash.exe'));
  return candidates.find(file=>fs.existsSync(file)&&usable(file));
}
const bash=findBash();

it('finds a usable bash on PATH before the Windows fallback, or none',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-bash-'));
  try{
    const name=process.platform==='win32'?'bash.exe':'bash',onPath=path.join(dir,name);
    fs.writeFileSync(onPath,'fixture');
    const fallback=path.join(dir,'Git/bin/bash.exe');
    fs.mkdirSync(path.dirname(fallback),{recursive:true});fs.writeFileSync(fallback,'fixture');
    expect(findBash(dir,dir,()=>true)).toBe(onPath);
    expect(findBash(dir,dir,file=>file===fallback)).toBe(process.platform==='win32'?fallback:undefined);
    expect(findBash(dir,dir,()=>false)).toBeUndefined();
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

it.skipIf(!bash)('R3.1 confines tape and seed paths despite inherited overrides',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-demo-env-'));
  const home=path.join(temp,'home'),workspace=path.join(temp,'workspace');
  const posix=value=>value.replaceAll('\\','/');
  const rewrite=text=>rewriteDemoPaths(text,posix(home),posix(workspace));
  const write=(file,text)=>fs.writeFileSync(path.join(temp,file),rewrite(text));
  // Derived from workspace-root, harness-env, harness-paths, connect, node-cli and skills@1.11.0.
  const redirected=['TMPDIR','TMP','TEMP','HOME','USERPROFILE','PITBOX_ROOT','CLAUDE_CONFIG_DIR','XDG_CONFIG_HOME','XDG_STATE_HOME','XDG_CACHE_HOME','XDG_DATA_HOME','CODEX_HOME','VIBE_HOME','HERMES_HOME','AUTOHAND_HOME','GROK_HOME','SARVAM_HOME','APPDATA','LOCALAPPDATA','FLATPAK_XDG_CONFIG_HOME','SKILL_LAB_CONFIG','npm_config_cache','npm_config_userconfig'];
  const cleared=['PITBOX_DEBUG','PITBOX_NPM_CLI_DIR','SKILLS_CLI_SPEC'];
  const env={...process.env,PATH:`${posix(temp)}:${posix(path.dirname(process.execPath))}:${process.env.PATH}`,MSYS_NO_PATHCONV:'1'};
  for(const key of [...redirected,...cleared])env[key]=posix(path.join(temp,'outside',key));
  env.PITBOX_DEBUG='1';
  const probe=`import os from 'node:os';import {resolveWorkspace} from ${JSON.stringify(new URL('../scripts/lib/workspace-root.mjs',import.meta.url).href)};import {harnessReadDirs,adoptionScanDirs} from ${JSON.stringify(new URL('../scripts/lib/harness-paths.mjs',import.meta.url).href)};import {skillsCliSpec} from ${JSON.stringify(new URL('../scripts/lib/cli/core.mjs',import.meta.url).href)};console.log(JSON.stringify({env:process.env,home:os.homedir(),root:resolveWorkspace().root,dirs:[...Object.values(harnessReadDirs()).flat(),...adoptionScanDirs().map(([,dir])=>dir)],skillsCliSpec}));`;
  try{
    fs.mkdirSync(path.join(workspace,'registry'),{recursive:true});
    fs.writeFileSync(path.join(workspace,'registry/skills.yaml'),'product: pitbox\nskills: []\n');
    fs.writeFileSync(path.join(workspace,'stale.txt'),'previous recording');
    write('probe.mjs',probe);
    // The warm-up is stubbed: this test never downloads or installs anything.
    write('npx',`#!/bin/sh\nset -eu\n[ "$#" -eq 3 ]\n[ "$1" = --yes ]\n[ "$2" = skills@1.11.0 ]\n[ "$3" = --help ]\nmkdir -p "$PITBOX_ROOT/registry"\nprintf 'product: pitbox\\nskills: []\\n' > "$PITBOX_ROOT/registry/skills.yaml"\nexec "${posix(process.execPath)}" "${posix(path.join(temp,'probe.mjs'))}" > "${posix(path.join(temp,'seed.json'))}"\n`);
    fs.chmodSync(path.join(temp,'npx'),0o755);
    const refused=spawnSync(bash,['--noprofile','--norc',posix(path.join(temp,'npx')),'--yes','skills@0.0.0','--help'],{env,encoding:'utf8'});
    expect(refused.status,refused.stderr).toBe(1);
    expect(fs.existsSync(path.join(temp,'seed.json'))).toBe(false);
    const helper=path.join(repo,'docs/assets/demo-env.sh');
    if(fs.existsSync(helper))write('demo-env.sh',fs.readFileSync(helper,'utf8'));
    write('demo-seed.sh',read('docs/assets/demo-seed.sh'));
    const seeded=spawnSync(bash,['--noprofile','--norc',posix(path.join(temp,'demo-seed.sh'))],{cwd:repo,env,encoding:'utf8'});
    expect(seeded.status,seeded.stderr).toBe(0);
    expect(fs.existsSync(path.join(workspace,'stale.txt'))).toBe(false);
    fs.writeFileSync(path.join(workspace,'stale.txt'),'another recording');
    const reseeded=spawnSync(bash,['--noprofile','--norc',posix(path.join(temp,'demo-seed.sh'))],{cwd:repo,env,encoding:'utf8'});
    expect(reseeded.status,reseeded.stderr).toBe(0);
    expect(fs.existsSync(path.join(workspace,'stale.txt'))).toBe(false);
    const tape=read('docs/assets/demo.tape');
    const setup=[...tape.matchAll(/^Type "(.*)"/gm)].map(([,line])=>line).slice(0,1).join('\n');
    const taped=spawnSync(bash,['--noprofile','--norc','-c',`${rewrite(setup).replace('docs/assets/demo-env.sh',posix(path.join(temp,'demo-env.sh')))}\n"${posix(process.execPath)}" "${posix(path.join(temp,'probe.mjs'))}"`],{cwd:repo,env,encoding:'utf8'});
    expect(taped.status,taped.stderr).toBe(0);
    for(const actual of [JSON.parse(fs.readFileSync(path.join(temp,'seed.json'),'utf8')),JSON.parse(taped.stdout)]){
      expect(path.resolve(actual.home)).toBe(home);
      expect(actual.root).toBe(workspace);
      for(const dir of actual.dirs)expect(path.relative(home,dir).startsWith('..'),dir).toBe(false);
      for(const key of redirected){
        const value=path.resolve(actual.env[key]);
        expect(value===workspace||value===home||value.startsWith(home+path.sep),key).toBe(true);
      }
      for(const key of cleared)expect(actual.env[key],key).toBeUndefined();
      expect(actual.skillsCliSpec).toBe('skills@1.11.0');
    }
    expect(fs.existsSync(path.join(temp,'outside'))).toBe(false);
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
});

it('R3.15 keeps internal planning references out of demo assets',()=>{
  for(const file of ['docs/assets/demo.tape','docs/assets/demo-seed.sh'])expect(read(file)).not.toMatch(/spec\s+\d+|\bL4\b/i);
});
