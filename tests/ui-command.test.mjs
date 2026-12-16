import {afterAll,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import {assertExternalWorkspace} from '../scripts/lib/workspace-boundary.mjs';
import {startUi,browserCommand} from '../scripts/lib/ui-launcher.mjs';
import {createPackageFixture} from './fixtures/workspace.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
const base=fs.mkdtempSync(path.join(os.tmpdir(),'ui-launch-'));
const workspace=path.join(base,'workspace');
fs.mkdirSync(path.join(workspace,'registry'),{recursive:true});
fs.writeFileSync(path.join(workspace,'registry','skills.yaml'),'product: pitbox\n');
afterAll(()=>fs.rmSync(base,{recursive:true,force:true}));
fs.mkdirSync(path.join(base,'package','ui','.output','server'),{recursive:true});
fs.writeFileSync(path.join(base,'package','ui','.output','server','index.mjs'),`import http from 'node:http';
http.createServer((req,res)=>res.end(process.env.PITBOX_ROOT)).listen(Number(process.env.NITRO_PORT),process.env.NITRO_HOST);`);

describe('local UI launcher',()=>{
  it('binds a free loopback port, reports the URL and stops its child',async()=>{
    const messages=[];
    const running=await startUi({workspace,packageDir:path.join(base,'package'),noOpen:true,print:line=>messages.push(line)});
    const url=new URL(running.url);
    try{
      expect(url.hostname).toBe('127.0.0.1');
      expect(Number(url.port)).toBeGreaterThan(0);
      expect(messages).toEqual([`Pitbox UI: ${running.url} (Ctrl+C to stop)`]);
      expect(await (await fetch(running.url)).text()).toBe(workspace);
    }finally{await running.stop();}
    expect(running.child.exitCode!==null||running.child.signalCode!==null).toBe(true);
    await expect(fetch(running.url)).rejects.toThrow();
  });
  it('uses an explicit port and reports an occupied port',async()=>{
    const socket=net.createServer();
    await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));
    const port=socket.address().port;
    try{await expect(startUi({workspace,packageDir:path.join(base,'package'),port,noOpen:true,print:()=>{}})).rejects.toThrow(/port|listen/i);}
    finally{await new Promise(resolve=>socket.close(resolve));}
    const running=await startUi({workspace,packageDir:path.join(base,'package'),port,noOpen:true,print:()=>{}});
    try{expect(new URL(running.url).port).toBe(String(port));}finally{await running.stop();}
  });
  it('rejects non-loopback hosts and invalid ports before spawning',async()=>{
    for(const host of ['0.0.0.0','example.com','::'])await expect(startUi({workspace,packageDir:path.join(base,'package'),host})).rejects.toThrow(/127.0.0.1/);
    for(const port of ['0','-1','65536','1x',''])await expect(startUi({workspace,packageDir:path.join(base,'package'),port})).rejects.toThrow(/port/i);
  });
  it('chooses fixed platform opener arguments without a shell',()=>{
    const url='http://127.0.0.1:1234/';
    expect(browserCommand('darwin',url)).toEqual(['open',[url]]);
    expect(browserCommand('linux',url)).toEqual(['xdg-open',[url]]);
    expect(browserCommand('win32',url)[1]).toEqual(['url.dll,FileProtocolHandler',url]);
  });
  it('documents ui and refuses a missing workspace or a foreign host',()=>{
    const env={...process.env};delete env.PITBOX_ROOT;
    const cwd=path.join(base,...Array(12).fill('nested'));
    fs.mkdirSync(cwd,{recursive:true});
    const cli=args=>spawnSync(process.execPath,[path.join(repo,'scripts','skillctl.mjs'),...args],{cwd,env,encoding:'utf8',timeout:10000});
    expect(cli(['ui','--help']).stdout).toContain('--no-open');
    const help=cli(['help','all']).stdout;
    expect(help.indexOf('init [path]')).toBeLessThan(help.indexOf('ui [--port'));
    expect(cli(['ui','--no-open']).stderr).toContain('No Pitbox workspace');
    env.PITBOX_ROOT=workspace;
    const foreign=cli(['ui','--host','0.0.0.0','--no-open']);
    expect(foreign.status).toBe(1);
    expect(foreign.stderr).toContain('host must be 127.0.0.1');
  });
});

describe('package/workspace boundary',()=>{
  const installedPackage=createPackageFixture(path.join(base,'installed'));
  it('rejects the package, descendants, aliases and Windows casing independently of workspace markers',()=>{
    const repo=installedPackage;
    const alias=path.join(base,'package-alias');
    fs.symlinkSync(repo,alias,process.platform==='win32'?'junction':'dir');
    for(const candidate of [repo,path.join(repo,'ui'),alias,path.join(alias,'ui'),...(process.platform==='win32'?[repo.toUpperCase()]:[])]){
      expect(()=>assertExternalWorkspace(candidate,repo)).toThrow(/package directory.*workspace/i);
      const result=spawnSync(process.execPath,[path.join(repo,'scripts','skillctl.mjs'),'status','--json'],{cwd:workspace,env:{...process.env,PITBOX_ROOT:candidate},encoding:'utf8'});
      expect(JSON.parse(result.stdout).errors[0].message).toMatch(/package directory.*workspace/i);
    }
    expect(()=>assertExternalWorkspace(workspace,repo)).not.toThrow();
  });
  it('refuses env and upward package roots for CLI and UI',()=>{
    const repo=installedPackage;
    for(const cmd of ['status','ui'])for(const mode of ['env','upward']){
      const env={...process.env};delete env.PITBOX_ROOT;
      if(mode==='env')env.PITBOX_ROOT=repo;
      if(cmd==='status'){
        const result=spawnSync(process.execPath,[path.join(repo,'scripts','skillctl.mjs'),cmd,'--json'],{cwd:path.join(repo,'ui'),env,encoding:'utf8'});
        expect(JSON.parse(result.stdout).errors[0].message).toMatch(/package directory.*workspace/i);
      }else {
        const ui=spawnSync(process.execPath,[path.join(repo,'scripts','skillctl.mjs'),'ui','--no-open'],{cwd:path.join(repo,'ui'),env,encoding:'utf8',timeout:10000});
        expect(ui.stderr).toMatch(/package directory.*workspace/i);
      }
    }
  });
  it('accepts source checkouts with either a .git file or directory',()=>{
    for(const gitEntry of ['file','directory']){
      const pkg=createPackageFixture(path.join(base,'checkout-'+gitEntry));
      if(gitEntry==='file')fs.writeFileSync(path.join(pkg,'.git'),'gitdir: ../checkout-metadata\n');
      else fs.mkdirSync(path.join(pkg,'.git'));
      fs.writeFileSync(path.join(pkg,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
      for(const dir of [pkg,path.join(pkg,'scripts')])expect(()=>assertExternalWorkspace(dir,pkg)).not.toThrow();
      for(const explicit of [false,true]){
        const env={...process.env};delete env.PITBOX_ROOT;
        if(explicit)env.PITBOX_ROOT=pkg;
        const result=spawnSync(process.execPath,[path.join(pkg,'scripts','skillctl.mjs'),'search','example','--json'],{cwd:path.join(pkg,'scripts'),env,encoding:'utf8'});
        expect(result.status,result.stdout+result.stderr).toBe(0);
      }
    }
  // Four CLI cold starts in a row; a loaded Windows runner needs more than the 30 s default.
  },90000);
  it('does not report ready when its child exits during startup',async()=>{
    const pkg=path.join(base,'exiting-package'),entry=path.join(pkg,'ui','.output','server');
    fs.mkdirSync(entry,{recursive:true});
    const bound=path.join(pkg,'bound');
    fs.writeFileSync(path.join(entry,'index.mjs'),`import net from 'node:net';import fs from 'node:fs';
const server=net.createServer(socket=>{fs.writeFileSync(${JSON.stringify(bound)},'connected');socket.destroy();process.exit(1);});
server.listen(Number(process.env.NITRO_PORT),process.env.NITRO_HOST);`);
    const messages=[];
    await expect(startUi({workspace,packageDir:pkg,noOpen:true,print:line=>messages.push(line)})).rejects.toThrow(/could not listen/);
    expect(messages).toEqual([]);
    expect(fs.readFileSync(bound,'utf8')).toBe('connected');
  });
});
