import {operationSkipped,operationShouldStop,operationStep,operationReceipt} from '../lib/operations.mjs';
import path from 'node:path';
import {acquireLock} from '../lib/concurrency.mjs';
import {readBatchReceipt,saveBatchReceipt} from '../lib/batch-receipt.mjs';
import {root,ACTION_LOCK_STALE_MS,beginOperation,fail} from '../lib/cli/core.mjs';

export function parseMaxBatches(value){
  if(value===undefined)return Infinity;
  const max=Number(value);
  if(!Number.isInteger(max)||max<1)fail('--max-batches requires a positive whole number');
  return max;
}

export async function runReceiptBatches({previous,createReceipt,maxBatches,lockMessage,step,opts,kind,label}){
  // Serialize all batch runs in this workspace, even when they have different receipt IDs.
  const lock=acquireLock(path.join(root,'private','local','sync-runs','install.lock'),{staleMs:ACTION_LOCK_STALE_MS});
  if(lock.locked)fail(lockMessage(lock.reason));
  try{
    const receipt=previous||createReceipt();
    const pending=new Set(receipt.plan.keys());
    for(const index of pending)if(receipt.outcomes[index]?.result==='completed')pending.delete(index);
    const pendingRows=()=>[...pending].map(index=>receipt.plan[index]);
    const remaining=()=>[...new Set(pendingRows().flatMap(item=>item.skills||[item.name]))];
    const remainingInstallations=()=>pendingRows().flatMap(({target,skills})=>skills.map(skill=>({target,skill})));
    const sync=kind==='sync-all';
    beginOperation(kind,label,pending.size,{...opts,operationItems:remaining(),operationInstallations:sync?remainingInstallations():undefined});
    if(!previous)saveBatchReceipt(root,receipt);
    operationReceipt(receipt.id);
    let processed=0;
    let interrupted=false,cancelled=false;
    const onInterrupt=()=>{interrupted=true;};
    process.on('SIGINT',onInterrupt);
    try{
      for(let i=0;i<receipt.plan.length;i++){
        if(interrupted||processed>=maxBatches)break;
        const latest=readBatchReceipt(root,receipt.id);
        if(latest.fingerprint!==receipt.fingerprint)throw new Error('Batch receipt changed during execution.');
        if(latest.outcomes[i]?.result==='completed')continue;
        if(operationShouldStop()){cancelled=true;break;}
        const item=receipt.plan[i].name||receipt.plan[i].target;
        operationStep(item);
        latest.outcomes[i]=await step(i);
        saveBatchReceipt(root,latest);
        processed++;
        const outcome=latest.outcomes[i];
        pending.delete(i);
        operationSkipped(kind==='sync-all'?(outcome.skipped||[]).filter(row=>row.action==='skip').map(row=>row.name)
          :outcome.result==='skipped'?[item]:[]);
        const completed=sync?(outcome.applied||[]):outcome.result==='completed'?[item]:[];
        const installations=sync?{
          completed:completed.map(skill=>({target:receipt.plan[i].target,skill})),remaining:remainingInstallations()
        }:undefined;
        operationStep(item,1,completed,remaining(),installations);
      }
    }finally{process.off('SIGINT',onInterrupt);}
    return {receipt:readBatchReceipt(root,receipt.id),processed,interrupted,cancelled};
  }finally{lock.release();}
}
