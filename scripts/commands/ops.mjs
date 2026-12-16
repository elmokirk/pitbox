import fs from 'node:fs';
import {createInterface} from 'node:readline';
import {fail,opsAppend,opsLogFile,previewOrConfirm,report} from '../lib/cli/core.mjs';
import {MAX_OPERATION_DETAIL_BYTES} from '../lib/cli/operation-detail.mjs';
import {envelope,emit} from '../lib/json-envelope.mjs';
import {assertUnlinkedPath} from '../lib/copy-diff.mjs';

function opsRead(){
  const f=opsLogFile();
  if(!fs.existsSync(f))return [];
  return fs.readFileSync(f,'utf8').split(/\r?\n/).filter(x=>x.trim()).map(line=>{
    try{const entry=JSON.parse(line);return {...entry,actor:entry.actor||'unknown (before v0.1)'};}catch{return {ts:'?',raw:line};}
  });
}

function opsLine(entry){
  if(typeof entry.ts==='undefined')return entry.raw;
  const harnesses=(entry.harnesses||[]).join(',');
  const actor=entry.actor?.startsWith('mcp:')?`${entry.actor} (reported by the client)`:entry.actor;
  return `${entry.ts} ${entry.command} ${entry.skill??'-'} -> [${harnesses}] exit=${entry.result} actor=${actor} machine=${entry.machine??'-'}${entry.op?' op='+entry.op:''}`;
}

async function findDetail(op){
  const file=opsLogFile();
  assertUnlinkedPath(file);
  if(!fs.existsSync(file))return undefined;
  const input=fs.createReadStream(file);
  const lines=createInterface({input,crlfDelay:Infinity});
  try{
    for await(const line of lines){
      if(!line.includes(op))continue;
      let entry;
      try{entry=JSON.parse(line);}catch{continue;}
      const {detail}=entry??{};
      if(entry?.op===op&&detail?.schema_version===1&&Buffer.byteLength(JSON.stringify(detail))<=MAX_OPERATION_DETAIL_BYTES)return detail;
    }
  }finally{input.destroy();}
}

export async function opsCommand(sub,argsRest,opts){
  if(sub==='log'){
    const n=Math.max(0,parseInt(String(argsRest[0]??'20'),10)||20);
    const all=opsRead();
    if(opts.json){
      const entries=all.slice(-n).reverse().map(({detail:_detail,...entry})=>entry);
      emit(envelope({command:'ops log',data:{entries}}));
      return;
    }
    const rows=all.slice(-n);
    for(const entry of rows)console.log(opsLine(entry));
    console.log(`\n(${rows.length} of ${all.length} ops entries)`);
    return;
  }
  if(sub==='show'){
    const [op]=argsRest;
    if(argsRest.length!==1||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(op))fail('Usage: pitbox ops show <op>');
    const detail=await findDetail(op);
    if(!detail)throw Object.assign(new Error('Operation details were not found.'),{code:'op-not-found',hint:'Check the ID and workspace with pitbox ops log --json.'});
    emit(detail,{stored:true});
    return;
  }
  if(sub==='clear'){
    const count=opsRead().length;
    const preview={command:'ops clear',plan:[{type:'truncate',target:'registry/operations.jsonl',detail:`${count} entries`}]};
    if(await previewOrConfirm(opts,preview,`Truncate registry/operations.jsonl (${count} entries)?`)!=='apply')return;
    fs.writeFileSync(opsLogFile(),'','utf8');
    // The log is a local file; clearing it leaves one entry that says so, with how many entries, when and via what.
    opsAppend({command:'ops clear',skill:null,harnesses:[],result:0,cleared:count});
    report(opts,
      {command:'ops clear',actions:[{type:'truncate',target:'registry/operations.jsonl',result:`${count} entries removed`}]},
      'PASS operations.jsonl truncated'
    );
    return;
  }
  fail('Usage: pitbox ops log [n] | ops show <op> | ops clear --yes');
}
