import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {runNodeCli} from '../scripts/lib/node-cli.mjs';
import {spawnSync} from 'node:child_process';
import {removePath} from '../scripts/lib/fs-safe.mjs';

vi.mock('../scripts/lib/node-cli.mjs',async importOriginal=>({...await importOriginal(),runNodeCli:vi.fn()}));
vi.mock('node:child_process',async importOriginal=>({...await importOriginal(),spawnSync:vi.fn()}));

let root;
beforeEach(()=>{
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv('PITBOX_DEBUG','0');
  vi.stubEnv('DISABLE_TELEMETRY','0');
  vi.stubEnv('DO_NOT_TRACK','0');
  root=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-resolver-test-'));
});
afterEach(()=>{
  vi.unstubAllEnvs();
  removePath(root,{recursive:true,force:true});
});

function configurePackage(version='1.11.0'){
  const modules=path.join(root,'_npx','abcd1234','node_modules');
  const dir=path.join(modules,'skills');
  const bin=path.join(modules,'.bin');
  const cwd=path.join(root,'pitbox-npm-fixture');
  fs.mkdirSync(dir,{recursive:true});
  fs.mkdirSync(bin);
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({name:'skills',version}));
  vi.mocked(runNodeCli).mockReturnValue({status:0,stdout:JSON.stringify({bin,cwd}),stderr:''});
  return {dir,cwd};
}

it('resolves with a system shell and invokes the package entry with the running Node executable',async()=>{
  const {dir,cwd}=configurePackage();
  fs.mkdirSync(path.join(dir,'dist'));
  const entry=path.join(dir,'dist','cli.mjs');
  fs.writeFileSync(entry,'');
  const {resolveSkillsInstaller}=await import('../scripts/lib/install-source.mjs');
  const run=resolveSkillsInstaller();
  expect(resolveSkillsInstaller()).toBe(run);
  expect(runNodeCli).toHaveBeenCalledTimes(1);
  const invocation=vi.mocked(runNodeCli).mock.calls[0];
  const options=invocation[1];
  expect(options).toContain('skills@1.11.0');
  const shell=options[options.indexOf('--script-shell')+1];
  expect(shell).toBe(process.platform==='win32'
    ?path.join(process.env.SystemRoot||'C:\\Windows','System32','cmd.exe'):'/bin/sh');
  expect(path.isAbsolute(shell)).toBe(true);
  const optOut=expect.objectContaining({DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1'});
  expect(invocation[2].env).toEqual(expect.objectContaining({
    DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',PITBOX_RESOLVER_NODE:process.execPath
  }));
  const args=['add','fixture'];
  run(args);
  expect(spawnSync).toHaveBeenNthCalledWith(1,process.execPath,[fs.realpathSync.native(entry),...args],
    expect.objectContaining({shell:false,cwd,env:optOut}));
  const removal=['remove','fixture'];
  run(removal);
  expect(spawnSync).toHaveBeenNthCalledWith(2,process.execPath,[fs.realpathSync.native(entry),...removal],
    expect.objectContaining({shell:false,cwd,env:optOut}));
});

it.each(['wrong version','entry outside package'])('refuses npm output with %s',async kind=>{
  const {dir}=configurePackage(kind==='wrong version'?'1.7.5':'1.11.0');
  const dist=path.join(dir,'dist');
  if(kind==='entry outside package'){
    fs.symlinkSync(root,dist,process.platform==='win32'?'junction':'dir');
  }else fs.mkdirSync(dist);
  fs.writeFileSync(path.join(dist,'cli.mjs'),'');
  const {resolveSkillsInstaller}=await import('../scripts/lib/install-source.mjs');
  expect(()=>resolveSkillsInstaller()).toThrow('Could not resolve the pinned installer skills@1.11.0.');
  expect(spawnSync).not.toHaveBeenCalled();
});

it('reports a failed npm resolution without exposing npm output or starting the installer',async()=>{
  const details=path.join(root,'_logs','debug.log');
  vi.mocked(runNodeCli).mockReturnValue({status:1,stdout:'',stderr:'npm error code ENOTCACHED\nnpm error log '+details});
  const {resolveSkillsInstaller}=await import('../scripts/lib/install-source.mjs');
  expect(()=>resolveSkillsInstaller()).toThrow(expect.objectContaining({
    code:'sync-failed',message:'Could not resolve the pinned installer skills@1.11.0 (npm ENOTCACHED).'
  }));
  expect(spawnSync).not.toHaveBeenCalled();
  expect(fs.readdirSync(root)).toEqual([]);
});
