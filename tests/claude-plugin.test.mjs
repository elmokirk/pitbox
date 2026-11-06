import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
const plugin=path.join(repo,'plugins','claude-code');
const launcher=path.join(plugin,'scripts','start-mcp.mjs');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const temps=[];
afterEach(()=>{for(const dir of temps.splice(0))fs.rmSync(dir,{recursive:true,force:true});});

describe('Claude Code plugin',()=>{
  it('is listed in the repo marketplace and matches the package version',()=>{
    const marketplace=readJson(path.join(repo,'.claude-plugin','marketplace.json'));
    const manifest=readJson(path.join(plugin,'.claude-plugin','plugin.json'));
    const entry=marketplace.plugins.find(item=>item.name===manifest.name);
    expect(path.resolve(repo,entry.source)).toBe(plugin);
    expect(manifest.version).toBe(readJson(path.join(repo,'package.json')).version);
    const server=readJson(path.join(plugin,'.mcp.json')).mcpServers.pitbox;
    expect(server.args).toEqual(['${CLAUDE_PLUGIN_ROOT}/scripts/start-mcp.mjs']);
  });

  it('ships the same operator Skill that init copies',()=>{
    const shipped=fs.readFileSync(path.join(plugin,'skills','pitbox','SKILL.md'),'utf8');
    expect(shipped).toBe(fs.readFileSync(path.join(repo,'examples','skills','pitbox','SKILL.md'),'utf8'));
  });

  it('starts the installed package MCP server and answers initialize',async()=>{
    const workspace=createWorkspaceFixture();temps.push(workspace);
    const child=spawn(process.execPath,[launcher],{env:{...process.env,PITBOX_PACKAGE:repo,PITBOX_ROOT:workspace},stdio:['pipe','pipe','pipe']});
    const reply=new Promise((resolve,reject)=>{
      let out='';
      child.stdout.on('data',chunk=>{out+=chunk;const line=out.split('\n').find(Boolean);if(line)resolve(JSON.parse(line));});
      child.on('exit',code=>reject(new Error(`exited ${code}`)));
    });
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'test',version:'0'}}})+'\n');
    const response=await reply;
    child.stdin.end();
    expect(response.id).toBe(1);
    expect(response.result.serverInfo.name).toMatch(/pitbox/i);
  });

  it('finds the global npm root without a shell (CVE-2024-27980, DEP0190)',async()=>{
    expect(fs.readFileSync(launcher,'utf8')).not.toMatch(/shell\s*:/);
    const {npmCli}=await import(pathToFileURL(launcher).href);
    const script=npmCli();
    expect(script).toMatch(/npm-cli\.js$/);
    expect(spawnSync(process.execPath,[script,'--version'],{encoding:'utf8'}).status).toBe(0);
  });
  it('exits with an install hint when the CLI package is missing',()=>{
    const result=spawnSync(process.execPath,[launcher],{env:{...process.env,PITBOX_PACKAGE:path.join(repo,'no-such-package')},encoding:'utf8',input:''});
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Pitbox CLI not found');
  });
});
