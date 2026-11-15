import {it} from 'vitest';
import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
import {adoptionSelectionFixture,selectedAdoptionJourney} from '../fixtures/adoption-selection.mjs';

it('adopt-selection-8: bounded selected batch preserves excluded, invalid and canonical sources',()=>{
  const f=adoptionSelectionFixture(),start=performance.now();let error;
  try{selectedAdoptionJourney(f,{count:8});}
  catch(cause){error=cause;throw cause;}
  finally{
    const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
    fs.appendFileSync(new URL(`${new Date().toISOString().slice(0,10)}.jsonl`,results),JSON.stringify({scenario:'adopt-selection-8',duration_ms:Math.ceil(performance.now()-start),budget_ms:null,status:error?'fail':'pass',error:error?.message||null})+'\n');
    f.cleanup();
  }
});
