import {afterEach,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {isolatedCli,cli,server} from './fixtures/isolated-cli.mjs';

const fixtures=[];
afterEach(()=>{for(const f of fixtures.splice(0))f.cleanup();});
it.each(['--version','--help'])('%s works without compile cache support and respects cache opt-out',flag=>{
  const f=isolatedCli();fixtures.push(f);
  const cache=path.join(f.base,'compile-cache');
  const env={...f.env,NODE_DISABLE_COMPILE_CACHE:'1',NODE_COMPILE_CACHE:cache};
  const normal=spawnSync(process.execPath,[cli,flag],{env,cwd:f.base,encoding:'utf8'});
  expect(normal.status,normal.stderr).toBe(0);
  expect(normal.stdout.trim()).not.toBe('');
  const probe=`import module from 'node:module';module.enableCompileCache=undefined;process.argv=[process.execPath,${JSON.stringify(cli)},${JSON.stringify(flag)}];await import(${JSON.stringify(pathToFileURL(cli).href)});`;
  const older=spawnSync(process.execPath,['--input-type=module','-e',probe],{env,cwd:f.base,encoding:'utf8'});
  expect(older.status,older.stderr).toBe(0);
  expect(older.stdout).toBe(normal.stdout);
  expect(fs.existsSync(cache)).toBe(false);
});

it('guards compile cache calls in both entrypoints and loads commands only on demand',()=>{
  for(const file of [cli,server])expect(fs.readFileSync(file,'utf8')).toContain('if(!process.env.NODE_DISABLE_COMPILE_CACHE)module.enableCompileCache?.();');
  expect(fs.readFileSync(cli,'utf8')).not.toMatch(/^import .+ from ['"]\.\/commands\//m);
});
