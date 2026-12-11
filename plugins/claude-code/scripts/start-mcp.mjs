#!/usr/bin/env node
// Starts the MCP server of the installed pitbox CLI; the plugin carries no copy of the CLI or its dependencies.
// PITBOX_PACKAGE overrides the package folder. The workspace comes from PITBOX_ROOT or the folder Claude Code runs in.
import {spawn,spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// npm's JS entry next to this Node binary: Windows keeps it beside node.exe, POSIX under <prefix>/lib.
// Running it with process.execPath avoids the .cmd shim, which Node only starts through a shell (CVE-2024-27980).
export function npmCli(){
  const bin=path.dirname(process.execPath);
  return [process.env.npm_execpath,path.join(bin,'node_modules','npm','bin','npm-cli.js'),path.join(bin,'..','lib','node_modules','npm','bin','npm-cli.js')]
    .find(file=>file&&file.endsWith('npm-cli.js')&&fs.existsSync(file))||null;
}

function packageDir(){
  if(process.env.PITBOX_PACKAGE)return process.env.PITBOX_PACKAGE;
  const cli=npmCli();
  const npm=cli?spawnSync(process.execPath,[cli,'root','-g'],{encoding:'utf8'}):spawnSync('npm',['root','-g'],{encoding:'utf8'});
  return npm.status===0?path.join(npm.stdout.trim(),'@pitbox','cli'):null;
}

function main(){
  const dir=packageDir();
  const server=dir&&path.join(dir,'scripts','mcp-server.mjs');
  if(!server||!fs.existsSync(server)){
    console.error('Pitbox CLI not found. Install it with npm install -g @pitbox/cli (or npm link in a Pitbox checkout), then restart Claude Code. If you use Volta, pnpm or bun, set PITBOX_PACKAGE to the pitbox package folder.');
    process.exit(1);
  }
  const child=spawn(process.execPath,[server],{stdio:'inherit'});
  child.on('exit',code=>process.exit(code??1));
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
