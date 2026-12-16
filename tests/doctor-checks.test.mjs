import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));

// Every npm/npx invocation is stubbed before the CLI starts: no test contacts npm.
describe('doctor dependency checks',()=>{
  it.each([false,true])('checks npm latest only with --check-updates=%s',check=>{
    const workspace=createWorkspaceFixture();
    try{
      const probe=path.join(workspace,'npm-probe.mjs'),log=path.join(workspace,'calls.jsonl');
      fs.writeFileSync(probe,`import fs from 'node:fs';import cp from 'node:child_process';import net from 'node:net';import {syncBuiltinESMExports} from 'node:module';
const original=cp.spawnSync;
cp.spawnSync=(file,args,opts)=>{
  const npm=/npm(?:-cli\\.js)?$/.test(String(file))||args.some(arg=>String(arg).endsWith('npm-cli.js'));
  const npx=/npx$/.test(String(file))||args.some(arg=>String(arg).endsWith('npx-cli.js'));
  if(npm||npx){fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({npm,args,cwd:opts.cwd,env:{DISABLE_TELEMETRY:opts.env?.DISABLE_TELEMETRY,DO_NOT_TRACK:opts.env?.DO_NOT_TRACK,npm_config_prefix:opts.env?.npm_config_prefix,npm_config_workspaces:opts.env?.npm_config_workspaces}})+'\\n');return {status:0,stdout:npm?'"99.0.0"':'',stderr:''};}
  return original(file,args,opts);
};
net.Socket.prototype.connect=()=>{throw new Error('network forbidden in doctor test');};syncBuiltinESMExports();`);
      const env={...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace,NODE_OPTIONS:`--import=${pathToFileURL(probe).href}`};
      const doctor=spawnSync(process.execPath,[cli,'doctor',...(check?['--check-updates']:[]),'--json'],{encoding:'utf8',env,timeout:30000});
      expect(doctor.status,doctor.stdout+doctor.stderr).toBe(0);
      const body=JSON.parse(doctor.stdout);
      const calls=fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)):[];
      expect(calls.filter(call=>call.npm)).toHaveLength(check?1:0);
      expect(calls.filter(call=>!call.npm)).toHaveLength(1);
      for(const call of calls){expect(call.cwd).not.toBe(workspace);expect(call.env).toMatchObject({npm_config_prefix:call.cwd,npm_config_workspaces:'false'});}
      expect(body.data.skills_cli).toBe('skills@1.11.0');
      for(const call of calls.filter(call=>!call.npm)){expect(call.args).toContain('--offline');expect(call.env).toMatchObject({DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1'});}
      if(check){
        expect(body.data.installer_pin.hint).not.toContain('Run pitbox doctor --check-updates');
        expect(body.data.installer_pin).toMatchObject({latest:'99.0.0',status:'behind',breaking:true});
        expect(body.warnings.find(warning=>warning.type==='installer-pin-behind').message).toContain('the pin moves with Pitbox releases; update Pitbox');
      }else{
        expect(body.data.installer_pin).toMatchObject({latest:null,status:'not-checked'});
        expect(body.data.installer_pin.hint).toContain('pitbox doctor --check-updates');
        expect(body.warnings.map(warning=>warning.type)).not.toContain('registry-unreachable');
      }
      const text=spawnSync(process.execPath,[cli,'doctor','--verbose',...(check?['--check-updates']:[])],{encoding:'utf8',env,timeout:30000});
      expect(text.stdout.includes('Run pitbox doctor --check-updates')).toBe(!check);
      expect(text.stdout.split('\n').find(line=>line==='TIP: '+body.data.installer_pin.hint)).toBe('TIP: '+body.data.installer_pin.hint);
      expect(typeof body.data.tools.git).toBe('boolean');
    }finally{fs.rmSync(workspace,{recursive:true,force:true});}
  });
});

 it('still checks local tools before reporting a missing workspace',()=>{
   const workspace=createWorkspaceFixture();
   try{
     const probe=path.join(workspace,'offline.mjs');
     fs.writeFileSync(probe,`import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';cp.spawnSync=()=>({status:0,stdout:'',stderr:''});syncBuiltinESMExports();`);
     const env={...process.env,PITBOX_ROOT:path.join(workspace,'missing'),NODE_OPTIONS:`--import=${pathToFileURL(probe).href}`};
     const text=spawnSync(process.execPath,[cli,'doctor','--verbose'],{encoding:'utf8',env});
     expect(text.status).toBe(1);
     expect(text.stdout).toMatch(/PASS node[\s\S]*npx[\s\S]*git[\s\S]*PITBOX_ROOT=/);
     const body=JSON.parse(spawnSync(process.execPath,[cli,'doctor','--json'],{encoding:'utf8',env}).stdout);
     expect(body.data).toMatchObject({node:expect.any(String),skills_cli_available:expect.any(Boolean),tools:{git:true}});
     expect(body.errors[0].code).toBe('no-workspace');
   }finally{fs.rmSync(workspace,{recursive:true,force:true});}
 });

it('reports each environment fact once and collapses agents you have not installed',()=>{
  const workspace=createWorkspaceFixture();
  try{
    const env={...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace,
      CLAUDE_CONFIG_DIR:path.join(workspace,'.claude'),XDG_CONFIG_HOME:path.join(workspace,'.config')};
    const text=spawnSync(process.execPath,[cli,'doctor','--verbose'],{encoding:'utf8',env});
    const lines=text.stdout.split('\n');
    // Node, git and the installer were previously printed twice, once per output block.
    for(const fact of [/^(PASS|FAIL) node /,/^(PASS|WARN) git($| not found)/,/^(PASS|WARN) npx /])
      expect(lines.filter(line=>fact.test(line)),fact.source).toHaveLength(1);
    expect(lines.filter(line=>line.includes('not installed; skipped'))).toHaveLength(0);
    const collapsed=lines.filter(line=>line.startsWith('INFO not installed, skipped: '));
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0]).toContain('Pi');
    expect(text.stdout).not.toContain('\u001b');
    // The JSON envelope keeps one entry per check.
    const body=JSON.parse(spawnSync(process.execPath,[cli,'doctor','--verbose','--json'],{encoding:'utf8',env}).stdout);
    expect(body.data.checks.filter(check=>check.id==='node')).toHaveLength(1);
    expect(body.data.checks.filter(check=>check.message.endsWith('not installed; skipped')).length).toBeGreaterThan(1);
  }finally{fs.rmSync(workspace,{recursive:true,force:true});}
});
