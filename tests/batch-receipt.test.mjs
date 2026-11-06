import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {newBatchReceipt,readBatchReceipt,saveBatchReceipt,batchFingerprint} from '../scripts/lib/batch-receipt.mjs';
import {recordForDir} from '../scripts/lib/workspace.mjs';

describe('private sync batch receipts',()=>{
  it('invalidates a resumed plan when any installable reference file changes',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'sync-content-'));
    try{
      const dir=path.join(root,'example');fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir,'skill.yaml'),'name: example\nversion: 1.0.0\n');
      fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nname: example\n---\n# Example\n');
      const asset=path.join(dir,'reference.md');fs.writeFileSync(asset,'first');
      const plan=[{target:'opencode',skills:['example']}];
      const fingerprint=()=>{
        const record=recordForDir(root,dir);
        return batchFingerprint(plan,[{name:'example',version:record.manifest.version,contentSha256:record.contentSha256}]);
      };
      const before=fingerprint();
      fs.writeFileSync(asset,'second');
      expect(fingerprint()).not.toBe(before);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('persists completed batches for a resumed run, leaving pending batches intact',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'sync-receipt-'));
    try{
      const receipt=newBatchReceipt([{target:'codex'},{target:'pi'}],'stable-fingerprint',['codex','pi']);
      saveBatchReceipt(root,receipt);
      receipt.outcomes[0]={result:'completed'};
      saveBatchReceipt(root,receipt);
      expect(readBatchReceipt(root,receipt.id).outcomes).toEqual([{result:'completed'},null]);
      expect(()=>readBatchReceipt(root,'../outside')).toThrow(/Invalid batch ID/);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
});
