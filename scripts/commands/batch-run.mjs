// Receipt-backed batch runner shared by sync-all and deactivate-selected.
import path from 'node:path';
import {acquireLock} from '../lib/concurrency.mjs';
import {readBatchReceipt,saveBatchReceipt} from '../lib/batch-receipt.mjs';
import {root,ACTION_LOCK_STALE_MS,fail} from '../lib/cli/core.mjs';

// Parse --max-batches; absent means no limit.
export function parseMaxBatches(value){
  if(value===undefined)return Infinity;
  const max=Number(value);
  if(!Number.isInteger(max)||max<1)fail('--max-batches requires a positive whole number');
  return max;
}

// Runs step(i) for every plan entry that is not completed yet, under the workspace install lock.
// Each outcome is saved to the receipt before the next step; SIGINT and maxBatches stop the loop.
// Returns the final receipt, the number of processed steps and whether SIGINT stopped the run.
export async function runReceiptBatches({previous,createReceipt,maxBatches,lockMessage,step}){
  // Serialize all batch runs in this workspace, even when they have different receipt IDs.
  const lock=acquireLock(path.join(root,'private','local','sync-runs','install.lock'),{staleMs:ACTION_LOCK_STALE_MS});
  if(lock.locked)fail(lockMessage(lock.reason));
  try{
    const receipt=previous||createReceipt();
    if(!previous)saveBatchReceipt(root,receipt);
    let processed=0;
    let interrupted=false;
    const onInterrupt=()=>{interrupted=true;};
    process.on('SIGINT',onInterrupt);
    try{
      for(let i=0;i<receipt.plan.length;i++){
        if(interrupted||processed>=maxBatches)break;
        const latest=readBatchReceipt(root,receipt.id);
        if(latest.fingerprint!==receipt.fingerprint)throw new Error('Batch receipt changed during execution.');
        if(latest.outcomes[i]?.result==='completed')continue;
        latest.outcomes[i]=await step(i);
        saveBatchReceipt(root,latest);
        processed++;
      }
    }finally{process.off('SIGINT',onInterrupt);}
    return {receipt:readBatchReceipt(root,receipt.id),processed,interrupted};
  }finally{lock.release();}
}
