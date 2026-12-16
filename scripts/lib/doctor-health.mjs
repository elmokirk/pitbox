import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {installTargets,directoryIdentity,isOwnTarget,HARNESS_PATHS} from './harness-paths.mjs';
import {OLDER_REGISTRY_HINT,normalizedBundleHash,olderRegistryFormat,readYaml,registryText} from './workspace.mjs';
import {previewCommand} from './cli/core.mjs';
import {compareSemVer,normalizeVersion} from './naming.mjs';
import {buildConnectPlan} from './connect.mjs';
import {doctorHistoryChecks} from './history.mjs';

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
// A workspace keeps the operator Skill it was created with; after an upgrade it may teach removed options. The command
// takes the shipped copy through the normal update preview, backup and restore step (plan 0.1.1).
function operatorSkillCheck(records,packageDir){
  const shipped=path.join(packageDir,'examples','skills','pitbox'),operator=records.find(record=>record.manifest?.name==='pitbox');
  if(!operator||!fs.existsSync(path.join(shipped,'SKILL.md')))return null;
  if(normalizedBundleHash(operator.dir)===normalizedBundleHash(shipped)){
    return ['pass','Operator Skill pitbox matches this package','After an upgrade, run pitbox doctor again to compare it.'];
  }
  const command=previewCommand({args:['update','pitbox','--from',shipped]});
  const version=String(readYaml(path.join(shipped,'skill.yaml'))?.version),current=String(operator.manifest.version);
  // Same version: the difference is the owner's own edit. Newer: an older package runs on this workspace.
  const order=compareSemVer(normalizeVersion(current),normalizeVersion(version));
  const message=order>0?`Operator Skill pitbox ${current} is newer than the one this package ships (${version})`
    :order===0?'Operator Skill pitbox has local changes against the one this package ships'
      :`Operator Skill pitbox ${current} is older than the one this package ships (${version})`;
  const lead=order>0?'The command below replaces it with the older shipped one; upgrade Pitbox instead if you can.'
    :order===0?'The update replaces your changes; review the diff in its preview.':'Preview the update.';
  return ['warn',message,`${lead} The old copy is backed up and its restore step printed. `+(command?`Run: ${command}`
    :'Pass the folder examples/skills/pitbox of this package to pitbox update pitbox --from as an argument array.')];
}
// The wrapper `connect opencode --plugin` wrote in 0.1.0 has no default export, which OpenCode 2.x requires.
// Same detection as connect; a layout connect refuses (link, odd path type, relative XDG_CONFIG_HOME) adds no row.
function openCodeWrapperCheck(root){
  let plan;
  try{plan=buildConnectPlan(root,'opencode',{plugin:true});}catch{return null;}
  if(plan.kind!=='plugin-upgrade')return null;
  return ['warn','OpenCode plugin wrapper from 0.1.0 (does not load on OpenCode 2.x)',
    'Preview with pitbox connect opencode --plugin --json. Apply with pitbox connect opencode --plugin --yes, then restart OpenCode.'];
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
  const oldKeys=validation.records.filter(record=>record.legacyManifest).length;
  add('manifest-keys',oldKeys?'warn':'pass',
    oldKeys?`${oldKeys} manifest(s) still carry the 0.1.0 key for bundle`:'Every manifest uses the bundle key',
    'Reads already report bundle; Pitbox stores bundle and drops the 0.1.0 key the next time it writes each manifest. '
      +'Pitbox 0.1.0 cannot read a manifest that 0.1.1 has written.');
  const operator=operatorSkillCheck(validation.records,packageDir);
  if(operator)add('operator-skill',...operator);
  const wrapper=openCodeWrapperCheck(root);
  if(wrapper)add('opencode-plugin-wrapper',...wrapper);
  try{
    const file=path.join(root,'registry','skills.yaml'),registry=readYaml(file);
    if(!registry||!Array.isArray(registry.skills))throw new Error('Expected a skills array');
    const fresh=!validation.errors.length&&fs.readFileSync(file,'utf8').replaceAll('\r\n','\n')===registryText(root,validation.records);
    const older=!fresh&&olderRegistryFormat(root);
    add('registry',fresh?'pass':'warn',
      fresh?'Registry readable and fresh':older?'Registry written by Pitbox 0.1.0':'Registry readable but stale',
      older?OLDER_REGISTRY_HINT:'Review and run pitbox registry build --yes.');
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
  // The workspace history: Skill files Git ignores, and whether the last commit passes validate (doctor only).
  for(const row of doctorHistoryChecks(root))checks.push(row);
  const tracked=git(root,['ls-files','--error-unmatch','--','registry/packs.yaml']).status===0;
  add('packs','info',tracked?'Pack membership is tracked in this repository':'Pack membership is private and not tracked (default)','Keep ignored by default. Only in your private repository: git add -f registry/packs.yaml');
  return checks;
}
