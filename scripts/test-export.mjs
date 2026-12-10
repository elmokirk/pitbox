import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

if(!process.env.PITBOX_QA_DENY_FILE){
  console.log('Skipping export tests. Set PITBOX_QA_DENY_FILE to an external deny-terms file to run them.');
}else{
  const root=fileURLToPath(new URL('..',import.meta.url));
  const result=spawnSync(process.execPath,[
    'node_modules/vitest/vitest.mjs','run','--silent=false',
    'tests/export-product.test.mjs','-t','the exported tree passes its own test suite'
  ],{cwd:root,env:{...process.env,PITBOX_EXPORT_SUITE:'required'},stdio:'inherit',windowsHide:true});
  if(result.error||result.signal)console.error('export-test-interrupted: The export test runner stopped before completion. Check the root test prerequisites and retry.');
  process.exitCode=result.status??1;
}
