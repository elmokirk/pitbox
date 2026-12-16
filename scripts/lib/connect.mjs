import fs from 'node:fs';
import {removePath} from './fs-safe.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {spawnSync} from 'node:child_process';
import {PACKAGE_DIR} from './workspace.mjs';
import {pathToFileURL} from 'node:url';

export const CONNECT_CLIENTS=['claude-code','codex','opencode'];

function homeDir(env){
  const home=env.USERPROFILE||env.HOME;
  if(!home||!path.isAbsolute(home))throw new Error('Connecting this client requires an absolute USERPROFILE or HOME path.');
  return home;
}

function openCodeConfigDir(env){
  const configHome=env.XDG_CONFIG_HOME||path.join(homeDir(env),'.config');
  if(!path.isAbsolute(configHome))throw new Error('XDG_CONFIG_HOME must be absolute.');
  return path.join(configHome,'opencode');
}

function assertSafePath(file){
  for(let current=file;;current=path.dirname(current)){
    let stat;
    try{stat=fs.lstatSync(current);}catch(error){if(error.code!=='ENOENT')throw error;}
    if(stat?.isSymbolicLink())throw new Error(`Refusing symlink or junction path: ${current}`);
    if(stat&&(current===file?!stat.isFile():!stat.isDirectory()))throw new Error(`Unexpected config path type: ${current}`);
    if(path.dirname(current)===current)break;
  }
}

function readSnapshot(file){
  assertSafePath(file);
  try{return fs.readFileSync(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
}

function plainObject(value){return value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;}

function jsonDocument(file,snapshot,keys){
  let doc={};
  if(snapshot!==null){
    try{doc=JSON.parse(snapshot.toString('utf8'));}
    catch{throw new Error(`${file} is not valid JSON; review it manually before connecting.`);}
  }
  let node=doc;
  if(!plainObject(node))throw new Error(`${file} JSON root must be a plain object.`);
  for(const key of keys.slice(0,-1)){
    if(!Object.hasOwn(node,key))break;
    node=node[key];
    if(!plainObject(node))throw new Error(`${file} JSON container ${key} must be a plain object.`);
  }
  return doc;
}

// The server runs from the installed package; the workspace reaches it through PITBOX_ROOT in each entry.
function scriptPath(){return path.join(PACKAGE_DIR,'scripts','mcp-server.mjs');}

function codexEntry(root){
  return `[mcp_servers.pitbox]\ncommand = "node"\nargs = [${JSON.stringify(scriptPath(root))}]\n\n[mcp_servers.pitbox.env]\nPITBOX_ROOT = ${JSON.stringify(path.resolve(root))}`;
}

function jsonPlan(client,configFile,entry,keys){
  const snapshot=readSnapshot(configFile);
  const doc=jsonDocument(configFile,snapshot,keys);
  const nativeServers=client==='opencode'?doc.mcp?.servers:undefined;
  let current=doc;
  for(const key of keys)current=current!==undefined&&Object.hasOwn(current,key)?current[key]:undefined;
  const nativeEntry=plainObject(nativeServers)&&Object.hasOwn(nativeServers,'pitbox');
  const already=!nativeEntry&&isDeepStrictEqual(current,entry);
  const conflictKey=nativeEntry?'mcp.servers.pitbox':current!==undefined&&!already?keys.join('.'):null;
  return {client,mode:'file',kind:'json',keys,configFile,entry,snapshot,detail:JSON.stringify(entry,null,2),already,
    conflict:conflictKey?`${configFile} already has a different ${conflictKey} entry; review it manually before connecting.`:null};
}

// Run Node-based Windows command shims through Node, without cmd.exe argument parsing.
function claudeInvocation(env){
  const search=Object.entries(env).find(([key])=>key.toLowerCase()==='path')?.[1]||'';
  for(const dir of search.split(path.delimiter).filter(Boolean)){
    for(const name of process.platform==='win32'?['claude.exe','claude.cmd']:['claude']){
      const file=path.join(dir.replace(/^"|"$/g,''),name);
      if(!fs.existsSync(file)||!fs.statSync(file).isFile())continue;
      if(name.endsWith('.cmd')){
        const shim=fs.readFileSync(file,'utf8');
        const match=shim.match(/"%~?dp0%?[\\/]?([^"\r\n]+\.(?:[cm]?js))"/i);
        if(!match)throw new Error('Cannot resolve the Claude Node CLI shim; review its installation.');
        const script=path.resolve(dir,match[1]);
        if(!fs.existsSync(script))throw new Error('Claude Node CLI script is missing; review its installation.');
        return {file:process.execPath,args:[script]};
      }
      return {file,args:[]};
    }
  }
  return null;
}

function runClaude(invocation,args,{cwd,env}){
  const result=spawnSync(invocation.file,[...invocation.args,...args],{cwd,env,encoding:'utf8',shell:false,timeout:10000,maxBuffer:1024*1024});
  if(result.error)throw new Error(`Claude CLI failed: ${result.error.message}`);
  return result;
}

function claudePlan(root,{cwd,env}){
  const args=['mcp','add','--scope','user','pitbox','-e',`PITBOX_ROOT=${path.resolve(root)}`,'--','node',scriptPath()];
  const quote=value=>/^[a-zA-Z0-9_./:-]+$/.test(value)?value:`'${value.replaceAll("'","'\\''")}'`;
  const detail=['claude',...args].map(quote).join(' '),invocation=claudeInvocation(env);
  let already=false,conflict=null;
  if(invocation){
    const result=runClaude(invocation,['mcp','get','pitbox'],{cwd,env});
    if(result.status===0){
      const text=result.stdout.replaceAll('\r','');
      const field=name=>text.match(new RegExp(`^\\s*${name}: (.*)$`,'m'))?.[1]?.trim();
      const workspace=text.match(/^\s*PITBOX_ROOT=(.*)$/m)?.[1]?.trim();
      already=/^User config \(available in all (?:your )?projects\)$/.test(field('Scope')||'')&&field('Type')==='stdio'&&field('Command')==='node'&&field('Args')===scriptPath()&&workspace===path.resolve(root);
      if(!already)conflict='Claude Code already has a different pitbox entry; review it with claude mcp get pitbox before connecting.';
    }else if(result.status!==1||(!/No MCP server (?:found|named)/i.test(result.stdout+result.stderr)&&(result.stdout+result.stderr).trim())){
      throw new Error('Cannot inspect the existing Claude MCP entry; run claude mcp get pitbox and resolve the error first.');
    }
  }
  return {client:'claude-code',mode:'claude-cli',configFile:'Claude Code user scope',detail,args,invocation,available:!!invocation,already,conflict,cwd,env};
}

/**
 * Resolve what `pitbox connect <client>` would do on this machine.
 * Preview only: nothing is written here.
 */
export function buildConnectPlan(root,client,{cwd=process.cwd(),env=process.env,project=false,plugin=false}={}){
  if(!CONNECT_CLIENTS.includes(client))throw new Error(`Unknown connect client: ${client}. Use one of ${CONNECT_CLIENTS.join(', ')}.`);
  if(plugin){
    if(client!=='opencode'||project)throw new Error('--plugin is supported only for OpenCode without --project.');
    const configFile=path.join(openCodeConfigDir(env),'plugins','pitbox.js');
    const source=pathToFileURL(path.join(PACKAGE_DIR,'plugins','opencode','pitbox.js')).href;
    const wrapper=name=>'// Managed by pitbox connect opencode --plugin. Keep the Pitbox package installed here.\n'+
      `export {${name}} from ${JSON.stringify(source)};\n`;
    const entry=wrapper('default'),snapshot=readSnapshot(configFile);
    const already=snapshot?.equals(Buffer.from(entry))===true;
    const upgrade=snapshot?.equals(Buffer.from(wrapper('PitboxPlugin')))===true;
    return {client,mode:'file',kind:upgrade?'plugin-upgrade':'plugin',configFile,entry,snapshot,already,
      detail:upgrade?`Back up and replace the Pitbox 0.1.0 wrapper.\n${entry}`:entry,
      conflict:snapshot!==null&&!already&&!upgrade?'A different OpenCode pitbox.js already exists; review it manually.':null};
  }
  if(client==='claude-code'&&!project)return claudePlan(root,{cwd,env});
  if(client==='codex'){
    const configFile=path.join(homeDir(env),'.codex','config.toml');
    const entry=codexEntry(root);
    const snapshot=readSnapshot(configFile);
    const existing=snapshot?.toString('utf8')||'';
    const headers=[...existing.matchAll(/^[ \t]*\[[^\r\n]*/gm)];
    const pitboxHeader=/^[ \t]*\[\[?[ \t]*(?:mcp_servers|"mcp_servers"|'mcp_servers')[ \t]*\.[ \t]*(?:pitbox|"pitbox"|'pitbox')(?=[ \t.\]])/;
    const owned=headers.filter(header=>pitboxHeader.test(header[0]));
    const blocks=owned.map(header=>existing.slice(header.index,headers[headers.indexOf(header)+1]?.index??existing.length).trimEnd());
    const already=owned.length===2&&blocks.join('\n\n')===entry;
    const conflict=owned.length>0&&!already;
    return {client,mode:'file',kind:'toml',configFile,entry,snapshot,detail:entry,already,
      conflict:conflict?'config.toml already has a different [mcp_servers.pitbox] entry; review it manually before connecting.':null};
  }
  if(client==='opencode'){
    const projectFile=path.resolve(cwd,'opencode.json');
    assertSafePath(projectFile);
    let configFile=projectFile;
    if(!fs.existsSync(projectFile)){
      const globalFile=path.join(openCodeConfigDir(env),'opencode.json');
      assertSafePath(globalFile);
      if(fs.existsSync(globalFile))configFile=globalFile;
    }
    // Both OpenCode generations read a typed V1 entry.
    const entry={type:'local',command:['node',scriptPath(root)],environment:{PITBOX_ROOT:path.resolve(root)},enabled:true};
    return jsonPlan(client,configFile,entry,['mcp','pitbox']);
  }
  const configFile=path.resolve(cwd,'.mcp.json');
  const entry={type:'stdio',command:'node',args:[scriptPath(root)],env:{PITBOX_ROOT:path.resolve(root)}};
  return jsonPlan(client,configFile,entry,['mcpServers','pitbox']);
}

function recheckSnapshot(plan){
  if(!isDeepStrictEqual(readSnapshot(plan.configFile),plan.snapshot))throw new Error(`${plan.configFile} changed during connect; inspect a fresh plan before retrying.`);
}

function configContent(plan){
  if(plan.kind==='plugin-upgrade')return plan.entry;
  if(plan.kind==='toml'){
    const existing=plan.snapshot?.toString('utf8')||'';
    const separated=existing?`${existing}${existing.endsWith('\n\n')?'':existing.endsWith('\n')?'\n':'\n\n'}`:'';
    return `${separated}${plan.entry}\n`;
  }
  const doc=jsonDocument(plan.configFile,plan.snapshot,plan.keys);
  let node=doc;
  for(const key of plan.keys.slice(0,-1)){if(!Object.hasOwn(node,key))node[key]={};node=node[key];}
  node[plan.keys.at(-1)]=plan.entry;
  // Keep the file's indentation and line endings (comments are still refused by jsonDocument).
  const text=plan.snapshot?.toString('utf8')||'',eol=text.includes('\r\n')?'\r\n':'\n';
  const indent=text.match(/^[{[][^\n]*\n([ \t]+)\S/)?.[1]||2;
  return `${JSON.stringify(doc,null,indent)}\n`.replaceAll('\n',eol);
}

// Local helper: the shared atomic writer cannot recheck a snapshot before rename
// or exclusively create its temporary file while preserving config permissions.
function replaceConfig(plan){
  const file=plan.configFile;
  const content=configContent(plan);
  recheckSnapshot(plan);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  recheckSnapshot(plan);
  const mode=plan.snapshot===null?0o600:fs.statSync(file).mode&0o777;
  const temporary=path.join(path.dirname(file),`.${path.basename(file)}.${randomUUID()}.tmp`);
  let staged=false,backup=null;
  try{
    fs.writeFileSync(temporary,content,{flag:'wx',mode});
    staged=true;
    recheckSnapshot(plan);
    if(plan.snapshot!==null){
      backup=`${file}.bak-${new Date().toISOString().replace(/[:.]/g,'')}-${randomUUID()}`;
      fs.writeFileSync(backup,plan.snapshot,{flag:'wx',mode});
    }
    recheckSnapshot(plan);
    fs.renameSync(temporary,file);
    staged=false;
    return backup;
  }finally{if(staged)removePath(temporary,{force:true});}
}

/**
 * Apply the connect plan: timestamped backup first, then write/merge.
 * An exact existing entry reports `already` without writing or backing up.
 */
export function applyConnect(root,client,options={}){
  const plan=buildConnectPlan(root,client,options);
  if(plan.already)return {status:'already',client,mode:plan.mode,configFile:plan.configFile,backup:null};
  if(plan.conflict)throw new Error(plan.conflict);
  if(plan.kind==='plugin'){
    fs.mkdirSync(path.dirname(plan.configFile),{recursive:true});
    recheckSnapshot(plan);
    // Exclusive creation also refuses a file created after the preview/recheck.
    fs.writeFileSync(plan.configFile,plan.entry,{flag:'wx',mode:0o600});
    return {status:'configured',client,mode:plan.mode,configFile:plan.configFile,backup:null};
  }
  if(plan.mode==='claude-cli'){
    if(!plan.available)return {status:'manual',client,mode:plan.mode,configFile:plan.configFile,command:plan.detail};
    const result=runClaude(plan.invocation,plan.args,plan);
    if(result.status!==0)throw new Error('Claude MCP add failed; inspect claude mcp get pitbox before retrying.');
    return {status:'configured',client,mode:plan.mode,configFile:plan.configFile,backup:null};
  }
  const backup=replaceConfig(plan);
  return {status:'configured',client,mode:plan.mode,configFile:plan.configFile,backup};
}
