import {it,expect} from 'vitest';
import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
import {adoptionSelectionFixture,catalogContentJourney} from '../fixtures/adoption-selection.mjs';
it('adopt-catalog-400: classifies 800 copies including 100 real content conflicts',()=>{
  const f=adoptionSelectionFixture(),start=performance.now();let error;
  const budget=30000;
  try{catalogContentJourney(f,{count:400});}
  catch(cause){error=cause;throw cause;}
  finally{
    const duration=Math.ceil(performance.now()-start),over=duration>budget;
    const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
    fs.appendFileSync(new URL(`${new Date().toISOString().slice(0,10)}.jsonl`,results),JSON.stringify({scenario:'adopt-catalog-400',duration_ms:duration,budget_ms:budget,over_budget:over,status:error?'fail':'pass',error:error?.message||null})+'\n');
    f.cleanup();
    if(over){console.warn(`adopt-catalog-400 exceeded ${budget} ms: ${duration} ms`);if(process.env.PITBOX_STRESS_ENFORCE==='1')expect(duration).toBeLessThanOrEqual(budget);}
  }
});
