import {afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout,clearTimeout} from 'node:timers';
import {fileURLToPath} from 'node:url';
import {isolatedCli} from './fixtures/isolated-cli.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const mcpServer=fileURLToPath(new URL('../scripts/mcp-server.mjs',import.meta.url));
const temps=[];
afterEach(()=>{for(const dir of temps.splice(0))fs.rmSync(dir,{recursive:true,force:true});});

function emptyDir(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-no-workspace-'));
  temps.push(dir);
  return dir;
}

function run(cwd,args,env={}){
  const base={...process.env,HOME:cwd,USERPROFILE:cwd,...env};
  if(!('PITBOX_ROOT' in env))delete base.PITBOX_ROOT;
  return spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',timeout:30000,env:base});
}

describe('workspace root resolution',()=>{
  it('uses a marked ~/pitbox last, after PITBOX_ROOT and the upward search',()=>{
    const home=emptyDir(),cwd=emptyDir();
    const fallback=path.join(home,'pitbox');
    fs.mkdirSync(path.join(fallback,'registry'),{recursive:true});
    const env={HOME:home,USERPROFILE:home};
    fs.writeFileSync(path.join(fallback,'registry','skills.yaml'),'skills: []\n');
    expect(run(cwd,['status','--json'],env).status).toBe(1);
    fs.writeFileSync(path.join(fallback,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
    expect(JSON.parse(run(cwd,['status','--json'],env).stdout).data.skills).toEqual([]);
    const workspace=createWorkspaceFixture();temps.push(workspace);
    fs.writeFileSync(path.join(workspace,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
    expect(JSON.parse(run(workspace,['status','--json'],env).stdout).data.skills).toHaveLength(2);
    expect(JSON.parse(run(cwd,['status','--json'],{...env,PITBOX_ROOT:workspace}).stdout).data.skills).toHaveLength(2);
  });
  it('init on an existing workspace makes it the default for any folder; a stale pointer is ignored',()=>{
    const home=emptyDir(),cwd=emptyDir(),config=emptyDir();
    const env={HOME:home,USERPROFILE:home,PITBOX_CONFIG_DIR:config};
    const workspace=createWorkspaceFixture();temps.push(workspace);
    fs.writeFileSync(path.join(workspace,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
    expect(run(cwd,['status','--json'],env).status).toBe(1);
    const init=JSON.parse(run(cwd,['init',workspace,'--json'],env).stdout);
    expect(init.data).toMatchObject({already_workspace:true,default_workspace:path.resolve(workspace)});
    expect(JSON.parse(run(cwd,['status','--json'],env).stdout).data.skills).toHaveLength(2);
    // An explicit PITBOX_ROOT never falls back to the pointer.
    expect(run(cwd,['status','--json'],{...env,PITBOX_ROOT:emptyDir()}).status).toBe(1);
    fs.writeFileSync(path.join(config,'workspace.json'),JSON.stringify({workspace:path.join(home,'gone')}));
    expect(run(cwd,['status','--json'],env).status).toBe(1);
  });
  it('refuses workspace commands outside a workspace and writes nothing',()=>{
    const dir=emptyDir();
    for(const args of [['status'],['sync-all','--yes'],['registry','build','--yes']]){
      const text=run(dir,args);
      expect(text.status,args.join(' ')).not.toBe(0);
      expect(text.stderr).toContain('No Pitbox workspace');
      expect(text.stderr).toContain('pitbox init');
    }
    const json=run(dir,['validate','--json']);
    expect(json.status).not.toBe(0);
    const response=JSON.parse(json.stdout);
    expect(response.ok).toBe(false);
    expect(response.errors[0]).toMatchObject({code:'no-workspace'});
    expect(response.errors[0].hint).toContain('pitbox init');
    expect(fs.readdirSync(dir)).toEqual([]);
  },30000);

  it('reports a missing doctor workspace neutrally and preserves the JSON error',()=>{
    const f=isolatedCli();
    try{
      const env={...f.env};delete env.PITBOX_ROOT;
      const invoke=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.base,env,encoding:'utf8'});
      const message='No Pitbox workspace found in this directory, its parents, the default workspace or ~/pitbox. Run '+String.fromCharCode(96)+'pitbox init [path]'+String.fromCharCode(96)+' to create one or to make an existing workspace the default.';
      const text=invoke(['doctor']);
      expect(text.status).toBe(1);
      expect(text.stdout.split('\n')).toContain('INFO '+message);
      expect(text.stdout).not.toContain('FAIL '+message);
      expect(text.stdout).not.toContain('\u001b');
      const json=invoke(['doctor','--json']),body=JSON.parse(json.stdout);
      expect(json.status).toBe(1);
      expect(body.ok).toBe(false);
      expect(body.errors[0]).toEqual({code:'no-workspace',message});
    }finally{f.cleanup();}
  });
  it('rejects a PITBOX_ROOT that is not a workspace',()=>{
    const dir=emptyDir();
    const result=run(dir,['status','--json'],{PITBOX_ROOT:dir});
    expect(result.status).not.toBe(0);
    expect(JSON.parse(result.stdout).errors[0].code).toBe('no-workspace');
    expect(fs.readdirSync(dir)).toEqual([]);
  },20000);

  it('keeps help and version working without a workspace',()=>{
    const dir=emptyDir();
    expect(run(dir,['version']).status).toBe(0);
    expect(run(dir,['--version']).status).toBe(0);
    expect(run(dir,['help']).status).toBe(0);
    expect(run(dir,['status','--help']).status).toBe(0);
    expect(fs.readdirSync(dir)).toEqual([]);
  },20000);

  it('lets lab status and lab doctor run without a workspace',()=>{
    const dir=emptyDir();
    for(const sub of ['status','doctor']){
      const result=run(dir,['lab',sub,'--json']);
      const response=JSON.parse(result.stdout);
      expect(response.command).toBe(`lab ${sub}`);
      expect(response.errors.map(error=>error.code)).not.toContain('no-workspace');
    }
    expect(fs.readdirSync(dir)).toEqual([]);
  },30000);

  it('MCP server answers tool calls outside a workspace with the init hint and writes nothing',async()=>{
    const dir=emptyDir();
    const env={...process.env,HOME:dir,USERPROFILE:dir};
    delete env.PITBOX_ROOT;
    const child=spawn(process.execPath,[mcpServer],{cwd:dir,env,stdio:['pipe','pipe','pipe']});
    try{
      const line=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error('stdio timeout')),10000);
        child.stdout.once('data',chunk=>{clearTimeout(timer);resolve(JSON.parse(String(chunk).split('\n')[0]));});
      });
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'registry_status',arguments:{}}})+'\n');
      const reply=await line;
      expect(reply.error.data.code).toBe('no-workspace');
      expect(reply.error.message).toContain('pitbox init');
    }finally{
      const exited=new Promise(resolve=>child.once('exit',resolve));
      child.kill();
      await exited; // Windows keeps the temp dir locked while the child runs in it
    }
    expect(fs.readdirSync(dir)).toEqual([]);
  },20000);

  it('connect registers the package MCP server and passes the workspace as PITBOX_ROOT',()=>{
    const workspace=createWorkspaceFixture();
    temps.push(workspace);
    const result=run(workspace,['connect','claude-code','--project','--json'],{PITBOX_ROOT:workspace});
    expect(result.status,result.stdout+result.stderr).toBe(0);
    const entry=JSON.parse(JSON.parse(result.stdout).plan[0].detail);
    expect(entry.args).toEqual([mcpServer]);
    expect(entry.env.PITBOX_ROOT).toBe(path.resolve(workspace));
    expect(fs.existsSync(path.join(workspace,'.mcp.json'))).toBe(false);
  },20000);

  it('finds a workspace upward only by the product: pitbox marker in registry/skills.yaml',()=>{
    const workspace=createWorkspaceFixture();
    temps.push(workspace);
    const nested=path.join(workspace,'skills');
    fs.writeFileSync(path.join(workspace,'registry','skills.yaml'),'skills: []\n');
    const unmarked=run(nested,['status','--json']);
    expect(JSON.parse(unmarked.stdout).errors[0].code).toBe('no-workspace');
    fs.writeFileSync(path.join(workspace,'registry','skills.yaml'),'generated_from: skill.yaml\nproduct: pitbox\nschema_version: 1\nskills: []\n');
    const marked=run(nested,['status','--json']);
    expect(marked.status,marked.stdout).toBe(0);
    expect(JSON.parse(marked.stdout).data.skills).toHaveLength(2);
    expect(run(nested,['status','--json'],{PITBOX_ROOT:workspace}).status).toBe(0);
  },30000);
  it('uses package defaults when the workspace has no own harness or library files',()=>{
    const workspace=createWorkspaceFixture();
    temps.push(workspace);
    for(const file of ['harnesses','libraries'])fs.rmSync(path.join(workspace,'registry',`${file}.yaml`));
    fs.writeFileSync(path.join(workspace,'registry','skills.yaml'),'product: pitbox\nskills: []\n');
    const nested=path.join(workspace,'skills');
    const json=args=>JSON.parse(run(nested,[...args,'--json']).stdout);
    const status=json(['status']);
    expect(status.errors.filter(error=>/unreadable/.test(error.message))).toEqual([]);
    expect(status.data.skills.map(skill=>skill.name).sort()).toEqual(['sample-helper','sample-skill']);
    expect(json(['library','list']).data.libraries).toEqual([]);
  },30000);
});

 it.each(['missing','unmarked'])('does not fall back from a %s explicit root',kind=>{
   const workspace=createWorkspaceFixture();temps.push(workspace);
   const invalid=kind==='missing'?path.join(workspace,'missing'):emptyDir();
   if(kind==='unmarked'){
     fs.mkdirSync(path.join(invalid,'registry'));
     fs.writeFileSync(path.join(invalid,'registry','harnesses.yaml'),'harnesses: {}\n');
   }
   const reply=run(workspace,['status','--json'],{PITBOX_ROOT:invalid});
   expect(reply.status).toBe(1);
   expect(JSON.parse(reply.stdout).errors[0]).toMatchObject({
     code:'no-workspace',message:'PITBOX_ROOT does not point to a Pitbox workspace.',
     hint:'Run pitbox init <workspace path> to make an existing workspace the default, or to create one.'
   });
   expect(reply.stdout).not.toContain(JSON.stringify(invalid).slice(1,-1));
 });
