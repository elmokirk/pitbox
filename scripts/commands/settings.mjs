// pitbox settings show|set: owner preferences in registry/pitbox.settings.json.
import fs from 'node:fs';
import path from 'node:path';
import {root,fail,nowIso,opsAppend,previewOrConfirm,report} from '../lib/cli/core.mjs';
import {atomicWriteFile} from '../lib/concurrency.mjs';

export function settingsFile(){return path.join(root,'registry','pitbox.settings.json');}

export function loadSettings(){
  const f=settingsFile();
  if(!fs.existsSync(f))return {schema_version:1,preferences:{}};
  try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){fail(`settings unreadable: ${e.message}`);}
}

export function settingsShow(opts){
  const settings=loadSettings();
  report(opts,{command:'settings show',data:{settings}},JSON.stringify(settings,null,2));
}

export async function settingsSet(key,value,opts){
  if(!key||value===undefined)fail('Usage: pitbox settings set preferences.<supported-key> <value>');
  const booleanKeys=['preferences.ingest.prefix_with_library_name','preferences.ingest.library_ask_on_rootless','preferences.scan.strict'];
  const numericKeys={'preferences.propose.rate_limit_per_agent':[1,100],'preferences.propose.rate_limit_global':[1,1000],'preferences.propose.ttl_days':[1,365],'preferences.requests.rate_limit_per_agent':[1,100],'preferences.requests.rate_limit_global':[1,1000]};
  const numericRange=Object.hasOwn(numericKeys,key)?numericKeys[key]:null;
  if(!booleanKeys.includes(key)&&!numericRange){
    fail(`Unknown or reserved setting: ${key}. Run pitbox settings show and consult the settings reference.`);
  }
  let parsed;
  if(booleanKeys.includes(key)){
    if(!['true','false'].includes(value))fail(`${key} requires true or false`);
    parsed=value==='true';
  }else{
    parsed=Number(value);
    const [minimum,maximum]=numericRange;
    if(!Number.isInteger(parsed)||parsed<minimum||parsed>maximum)fail(`${key} requires a whole number from ${minimum} to ${maximum}`);
  }
  const s=loadSettings();
  const preview={command:'settings set',plan:[{type:'set',target:key,detail:String(parsed)}]};
  if(await previewOrConfirm(opts,preview,`Set ${key} to ${JSON.stringify(parsed)}?`)!=='apply')return;
  const parts=key.split('.');
  let cur=s;
  for(const part of parts.slice(0,-1)){
    if(typeof cur[part]!=='object'||cur[part]===null)cur[part]=Object.create(null);
    cur=cur[part];
  }
  cur[parts.at(-1)]=parsed;
  s.updated_at=nowIso();
  atomicWriteFile(settingsFile(),JSON.stringify(s,null,2)+'\n');
  opsAppend({command:'settings set',skill:key,harnesses:[],result:0});
  report(opts,
    {command:'settings set',actions:[{type:'set',target:key,result:String(parsed)}],data:{key,value:parsed}},
    `PASS settings: ${key} = ${JSON.stringify(parsed)}`
  );
}
