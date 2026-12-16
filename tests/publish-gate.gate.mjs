// Publish gate: the packed npm tarball, installed where this repo is out of reach,
// carries a stranger through the golden path. Run with `npm run test:gate`; the default suite skips it.
import {afterAll,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {get as httpGet} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {tempDir,removeTemps,runCli,npm} from './fixtures/stranger.mjs';
import {parsePackManifest} from '../scripts/lib/pack-ui-checks.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
afterAll(removeTemps);

// Instrumenting every Node process (the CLI and the npx skills installer it runs, via NODE_OPTIONS) is the simplest
// check that holds on all three OSes: comparing socket tables before/after misses a port opened and closed within one
// command, and stripping python from PATH also strips git on Linux (/usr/bin holds both). So every listen()/bind()
// and every child process start is logged, and the gate asserts no port and no python launch.
const PRELOAD=`const fs=require('node:fs'),net=require('node:net'),dgram=require('node:dgram'),cp=require('node:child_process');
const log=line=>fs.appendFileSync(process.env.PITBOX_GATE_LOG,line+'\\n');
for(const [proto,name] of [[net.Server.prototype,'listen'],[dgram.Socket.prototype,'bind']]){
  const original=proto[name];proto[name]=function(...args){log('port '+name);return original.apply(this,args);};
}
for(const name of ['spawn','spawnSync','execFile','execFileSync','exec','execSync','fork']){
  const original=cp[name];
  cp[name]=function(file,...rest){log('spawn '+[file,...(Array.isArray(rest[0])?rest[0]:[])].join(' '));return original.call(this,file,...rest);};
}
require('node:module').syncBuiltinESMExports();
`;
const PYTHON=/(^|[\s\\/"'])(python[\d.]*|py)(\.exe)?(?=$|[\s"'])/i;
// Match the command launched by npx, including npm's POSIX quoting and Windows shell wrapper.
// Package resolution alone does not prove the installer child inherited instrumentation.
const SKILLS_ADD=/^spawn (?:sh -c |(?:[A-Za-z]:[\\/][^\s"']*[\\/])?cmd\.exe \/d \/s \/c )?(?:skills|'skills'|"skills"|\^"skills\^") add(?: |$)/i;
// Plan 0.1.1 B: the resolved installer entry starts through the running Node with shell:false.
const SKILLS_ENTRY_ADD=/^spawn .*node(?:\.exe)? \S*[\\/]node_modules[\\/]skills[\\/]dist[\\/]cli\.mjs add(?: |$)/i;

const listing=dir=>fs.readdirSync(dir,{recursive:true}).map(String).sort();

describe('publish gate',()=>{
  it('the installed package runs init, add a Skill, validate, sync, status and the local UI for a stranger',async()=>{
    const base=tempDir('pitbox-gate-'),home=tempDir('pitbox-gate-home-');
    let tarball,tarballPath;
    if(process.env.PITBOX_RELEASE_TARBALL){
      tarball=parsePackManifest(fs.readFileSync(process.env.PITBOX_RELEASE_MANIFEST,'utf8'));
      tarballPath=path.resolve(process.env.PITBOX_RELEASE_TARBALL);
      expect(path.basename(tarballPath)).toBe(tarball.filename);
    }else{
      const packed=npm(['pack','--pack-destination',base,'--json'],{cwd:repo,timeout:300000});
      expect(packed.status,packed.stderr).toBe(0);
      tarball=parsePackManifest(packed.stdout);
      tarballPath=path.join(base,tarball.filename);
    }
    const integrity=()=>`sha512-${createHash('sha512').update(fs.readFileSync(tarballPath)).digest('base64')}`;
    expect(integrity()).toBe(tarball.integrity);
    expect(tarball.files.map(file=>file.path).filter(file=>/^(skills|ingest|private|planning)\//.test(file))).toEqual([]);
    expect(tarball.size).toBeLessThan(6000000);
    expect(tarball.unpackedSize).toBeLessThan(6000000);
    expect(tarball.files.map(file=>file.path)).toContain('ui/.output/server/index.mjs');
    expect(tarball.files.some(file=>file.path.includes('/landing/'))).toBe(false);

    fs.writeFileSync(path.join(base,'package.json'),JSON.stringify({name:'gate',private:true}));
    const installed=npm(['install','--no-audit','--no-fund',tarballPath],{cwd:base,timeout:300000});
    expect(installed.status,installed.stdout+installed.stderr).toBe(0);
    const pkg=path.join(base,'node_modules','@pitbox','cli');
    expect(fs.lstatSync(pkg).isSymbolicLink()).toBe(false);
    const bin=path.join(pkg,'scripts','skillctl.mjs'),pkgBefore=listing(pkg);

    const preload=path.join(base,'gate-preload.cjs'),log=path.join(base,'gate.log');
    fs.writeFileSync(preload,PRELOAD);
    // Forward slashes keep the quoted Windows path free of backslash escapes.
    const env={...process.env,PITBOX_GATE_LOG:log,NODE_OPTIONS:`--require "${preload.replaceAll('\\','/')}"`};
    const cli=(cwd,...args)=>{
      const result=runCli(bin,cwd,[...args,'--json'],home,env);
      expect(result.status,`${args.join(' ')}\n${result.stdout}${result.stderr}`).toBe(0);
      const response=JSON.parse(result.stdout);
      expect(response.schema_version).toBe(1);
      expect(response.ok,args.join(' ')).toBe(true);
      return response;
    };

    cli(base,'init','ws','--yes');
    const ws=path.join(base,'ws');
    const source=path.join(base,'gate-fixture');
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source,'SKILL.md'),'---\nname: gate-fixture\ndescription: Publish gate fixture. Use only when the publish gate test asks for it.\n---\n\n# Gate fixture\n\nPrints a marker.\n');
    cli(ws,'ingest-from',source,'--category','meta','--yes');
    const activation=cli(ws,'activate','gate-fixture');
    cli(ws,'activate','gate-fixture','--expect',activation.data.plan_ref,'--yes');
    cli(ws,'validate');
    expect(cli(ws,'sync','gate-fixture','--target','claude-code').plan[0].destination).toBe(path.join(home,'.claude','skills'));
    cli(ws,'sync','gate-fixture','--target','claude-code','--yes');
    expect(fs.existsSync(path.join(home,'.claude','skills','gate-fixture','SKILL.md'))).toBe(true);
    expect(cli(ws,'status').data.skills.map(skill=>skill.name)).toEqual(expect.arrayContaining(['gate-fixture','pitbox']));

    const events=fs.readFileSync(log,'utf8').trim().split('\n');
    // The npx process logs its own `skills add` launch, so the installer's processes were instrumented too.
    expect(events.some(event=>SKILLS_ADD.test(event)||SKILLS_ENTRY_ADD.test(event)),events.join('\n')).toBe(true);
    expect(events.filter(event=>event.startsWith('port '))).toEqual([]);
    expect(events.filter(event=>PYTHON.test(event))).toEqual([]);
    expect(listing(pkg)).toEqual(pkgBefore);
    // Use the installed CLI, not a source import. The workspace has no scripts directory.
    const uiEnv={...process.env,HOME:home,USERPROFILE:home};
    delete uiEnv.PITBOX_ROOT;delete uiEnv.NODE_OPTIONS;
    const child=spawn(process.execPath,[bin,'ui','--no-open'],{cwd:ws,env:uiEnv,stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true});
    const closed=new Promise(resolve=>child.once('close',resolve));
    let output='',diagnostics='';
    child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{diagnostics=(diagnostics+chunk).slice(-2000);});
    let url;
    try{
      for(let i=0;i<200;i++){
        url=output.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
        if(url||child.exitCode!==null)break;
        await delay(50);
      }
      expect(url,output+diagnostics).toBeTruthy();
      const page=await fetch(url);
      expect(page.status).toBe(200);
      expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(page.headers.get('x-frame-options')).toBe('DENY');
      expect(page.headers.get('x-content-type-options')).toBe('nosniff');
      expect(page.headers.get('referrer-policy')).toBe('no-referrer');
      const html=await page.text();
      const asset=html.match(/(?:src|href)="([^"]*\/_nuxt\/[^"]+\.js)"/)?.[1];
      expect(asset).toBeTruthy();
      const staticResponse=await fetch(new URL(asset,url));
      expect(staticResponse.status).toBe(200);
      expect(staticResponse.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(staticResponse.headers.get('x-frame-options')).toBe('DENY');
      expect(staticResponse.headers.get('x-content-type-options')).toBe('nosniff');
      expect(staticResponse.headers.get('referrer-policy')).toBe('no-referrer');
      const registry=await(await fetch(new URL('api/registry',url))).json();
      expect(registry.skills.map(skill=>skill.name)).toEqual(expect.arrayContaining(['pitbox','gate-fixture']));
      const health=await(await fetch(new URL('api/doctor',url))).json();
      expect(health.checks).toContainEqual(expect.objectContaining({id:'mcp',status:'pass'}));
      const audit=await(await fetch(new URL('api/harness-audit',url))).json();
      expect(audit.skills.map(skill=>skill.name)).toContain('gate-fixture');
      for(const site of ['cross-site','same-site'])expect((await fetch(new URL('api/registry',url),{headers:{'Sec-Fetch-Site':site}})).status).toBe(403);
      // Node's fetch replaces Host; use raw HTTP to exercise the actual rebinding guard.
      const foreignHost=await new Promise((resolve,reject)=>{
        httpGet(new URL('api/registry',url),{headers:{Host:'foreign.example'}},response=>{response.resume();resolve(response.statusCode);}).once('error',reject);
      });
      expect(foreignHost).toBe(403);
      expect((await fetch(new URL('api/actions/preview',url),{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://foreign.example'},body:'{}'})).status).toBe(403);
      expect((await fetch(new URL('api/actions/preview',url),{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status).toBe(403);
    }finally{
      if(process.platform==='win32'){
        const killer=spawn(path.join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',shell:false,windowsHide:true});
        await new Promise(resolve=>killer.once('close',resolve));
      }else child.kill('SIGINT');
      await closed;
    }
    await expect(fetch(url)).rejects.toThrow();
    expect(listing(pkg)).toEqual(pkgBefore);
    expect(integrity()).toBe(tarball.integrity);
  },600000);
  it('recovers the tracked update after the built UI server stops',()=>{
    expect(fs.existsSync(path.join(repo,'ui/.output/server/index.mjs')),'The recovery gate requires the built UI').toBe(true);
    const result=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run','--config','vitest.repro.config.mjs','tests/operations.test.mjs','-t','#6'],{
      cwd:repo,timeout:240000,encoding:'utf8',windowsHide:true
    });
    expect(result.status,result.error?.message||result.stdout+result.stderr).toBe(0);
  },250000);
});
