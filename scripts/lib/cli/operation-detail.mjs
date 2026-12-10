import {randomUUID} from 'node:crypto';
import {opsAppend,root,PACKAGE_DIR,isWorkspace} from './core.mjs';
import {envelope} from '../json-envelope.mjs';
import {assertExternalWorkspace} from '../workspace-boundary.mjs';
import {briefCommand} from './brief.mjs';

export const MAX_OPERATION_DETAIL_BYTES=256*1024;
const omitted={type:'operation-detail-too-large',message:'Details exceeded 256 KiB. Repeat the preview with --verbose or use a narrower selection.'};

function boundedDetail(full){
  if(Buffer.byteLength(JSON.stringify(full))<=MAX_OPERATION_DETAIL_BYTES)return full;
  const errors=full.errors.slice(0,20).map(error=>({
    code:String(error.code||'failed').slice(0,80),
    message:String(error.message||'Pitbox could not finish this action.').slice(0,1024),
    ...(error.hint?{hint:String(error.hint).slice(0,512)}:{})
  }));
  return envelope({command:briefCommand(full.command),ok:full.ok,errors,warnings:[omitted],
    data:{omitted:{plan:full.plan.length,actions:full.actions.length,errors:full.errors.length-errors.length,warnings:full.warnings.length}}});
}

export function recordOperationDetail(raw,format,{logFailures}){
  const changed=raw.actions.some(action=>!['already configured','unchanged','already present'].includes(action.result))||
    raw.command==='scan'&&raw.data?.recorded!==undefined;
  if(['ops clear','export product'].includes(raw.command)||(!changed&&(raw.ok||!logFailures)))return undefined;
  const op=randomUUID();
  const workspaceRoot=raw.command==='init'&&changed?raw.data?.path:root;
  let saved=false;
  try{
    if(workspaceRoot&&isWorkspace(workspaceRoot)){
      assertExternalWorkspace(workspaceRoot,PACKAGE_DIR);
      const full=format();
      saved=opsAppend({command:briefCommand(full.command),result:full.ok?0:1,op,detail:boundedDetail(full),workspaceRoot});
    }
  }catch{/* An invalid or unavailable workspace cannot hold a receipt. */}
  return {op,saved};
}
