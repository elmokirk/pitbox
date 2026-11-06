// Read-only health probes. No refresh, installation or repair is performed here.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {installTargets,directoryIdentity,isOwnTarget,HARNESS_PATHS} from './harness-paths.mjs';
import {readYaml,registryText} from './workspace.mjs';

const LOCAL_STATE=['registry/_backups/','registry/operations.jsonl','registry/install-status.json','registry/harness-audit.json','registry/scan-state.json','registry/pitbox.settings.json','registry/packs.yaml','registry/_requests/'];
const OPS_LIMIT=10*1024*1024,BACKUP_LIMIT=100*1024*1024;
function directorySize(dir){
  let size=0;
  if(!fs.existsSync(dir))return size;
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const file=path.join(dir,entry.name);
    if(entry.isDirectory())size+=directorySize(file);
    else if(entry.isFile())size+=fs.statSync(file).size;
  }
  return size;
}
function git(root,args,input){return spawnSync('git',['-C',root,...args],{input,encoding:'utf8',timeout:5000,shell:false});}

export function healthChecks({root,packageDir,validation,installerAvailable,nodeOk,gitAvailable}){
  const checks=[];
  const add=(id,status,message,hint)=>checks.push({id,status,message,hint});
  add('node',nodeOk?'pass':'fail',`Node ${process.versions.node}`,'Use Node 22.20 or newer.');
  add('git',gitAvailable?'pass':'warn',gitAvailable?'Git available':'Git unavailable (optional)','Install Git for workspace history and GitHub sources.');
  add('installer',installerAvailable?'pass':'warn',installerAvailable?'Pinned installer resolves locally':'offline: skipped (pinned installer unavailable or probe timed out)','Install the pinned installer when online; doctor never downloads it.');
  if(!root)return checks;
  add('workspace',validation.errors.length?'fail':'pass',validation.errors.length?`${validation.errors.length} validation error(s)`:'Workspace valid','Run pitbox validate for details.');
  try{
    const file=path.join(root,'registry','skills.yaml'),registry=readYaml(file);
    if(!registry||!Array.isArray(registry.skills))throw new Error('Expected a skills array');
    const fresh=!validation.errors.length&&fs.readFileSync(file,'utf8').replaceAll('\r\n','\n')===registryText(root,validation.records);
    add('registry',fresh?'pass':'warn',fresh?'Registry readable and fresh':'Registry readable but stale','Review and run pitbox registry build --yes.');
  }catch(error){add('registry','fail',`Registry unreadable: ${error.message}`,'Repair registry/skills.yaml, then run pitbox registry build --yes.');}
  for(const target of installTargets()){
    try{
      if(target.linked_to){
        const other=installTargets().find(other=>other.id===target.linked_to);
        add('target:'+target.id,'warn',target.destination+' is the same folder as '+other.label+'; manage it there',
          'If the harness already reads the shared folder, remove only the junction with rmdir on Windows or the link with rm on POSIX. Pi reads ~/.agents/skills natively.');
        continue;
      }
      directoryIdentity(target.destination);
      let accessible=target.destination;
      for(;;){
        try{fs.lstatSync(accessible);break;}
        catch(error){if(error.code!=='ENOENT'||path.dirname(accessible)===accessible)throw error;accessible=path.dirname(accessible);}
      }
      fs.accessSync(accessible,fs.constants.R_OK|fs.constants.X_OK);
      if(!fs.statSync(accessible).isDirectory())throw new Error('Parent is not a directory');
      const exists=accessible===target.destination;
      // Harness-own folders are optional: those agents also read ~/.agents/skills.
      if(!target.available&&accessible!==target.config_dir)add(`target:${target.id}`,'info',`${HARNESS_PATHS[target.id].label} not installed; skipped`,'Install the agent before using its own Skill folder.');
      else if(!exists&&isOwnTarget(target.id))add(`target:${target.id}`,'info','Optional own folder absent; this agent reads ~/.agents/skills (General agents)','Create it only to install Skills for this agent alone.');
      else add(`target:${target.id}`,exists?'pass':'info',exists?'Folder resolves and is accessible':'Folder absent; created on first sync','Sync a Skill to create the folder; doctor checks access without writing.');
    }catch(error){add(`target:${target.id}`,'fail',`Folder inaccessible: ${error.code||error.message}`,'Check the agent folder permissions and any broken links.');}
  }
  const handshake=spawnSync(process.execPath,[path.join(packageDir,'scripts','mcp-server.mjs')],{
    input:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'pitbox-doctor',version:'1'}}})+'\n',
    encoding:'utf8',timeout:5000,maxBuffer:1024*1024,env:{...process.env,PITBOX_ROOT:root},shell:false
  });
  let mcp=false;
  try{const reply=JSON.parse(handshake.stdout.trim());mcp=handshake.status===0&&reply.id===1&&reply.result?.serverInfo?.name==='pitbox-mcp';}catch{}
  add('mcp',mcp?'pass':'fail',mcp?'MCP stdio handshake succeeded':'MCP stdio handshake failed or timed out','Check scripts/mcp-server.mjs and the Node runtime; no long-running server was started.');
  const ui=fs.existsSync(path.join(packageDir,'ui','.output','server','index.mjs'));
  add('ui',ui?'pass':'warn',ui?'UI build present':'UI build missing','Use a released Pitbox package, or run npm run build in ui/ in a source checkout.');
  const ignored=git(root,['check-ignore','--no-index','--stdin'],LOCAL_STATE.map(file=>file.endsWith('/')?file+'doctor-probe':file).join('\n')+'\n');
  const covered=new Set((ignored.stdout||'').trim().split(/\r?\n/));
  const missing=LOCAL_STATE.filter(file=>!covered.has(file.endsWith('/')?file+'doctor-probe':file));
  add('gitignore',missing.length?'warn':'pass',missing.length?`Machine-local ignore coverage missing: ${missing.join(', ')}`:'Machine-local state is ignored','Add the missing paths to .gitignore; keep backups private.');
  for(const [id,file,limit,hint] of [
    ['backups','registry/_backups',BACKUP_LIMIT,'Review old backups before removing them; keep recovery copies you still need.'],
    ['ops','registry/operations.jsonl',OPS_LIMIT,'Review the log, then use pitbox ops clear --yes if no longer needed.']
  ]){
    try{
      const location=path.join(root,file),bytes=id==='backups'?directorySize(location):fs.existsSync(location)?fs.statSync(location).size:0;
      add(id,bytes>limit?'warn':'pass',`${bytes} bytes (hint threshold ${limit})`,hint);
    }catch(error){add(id,'warn',`Size unavailable: ${error.code||error.message}`,hint);}
  }
  const tracked=git(root,['ls-files','--error-unmatch','--','registry/packs.yaml']).status===0;
  add('packs','info',tracked?'Pack membership is tracked in this repository':'Pack membership is private and not tracked (default)','Keep ignored by default. Only in your private repository: git add -f registry/packs.yaml');
  return checks;
}
