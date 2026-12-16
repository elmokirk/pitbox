import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
import {expect,it} from 'vitest';
import {ownerTerminalEnv} from '../fixtures/isolated-cli.mjs';
import {bringInstalledFixture} from '../fixtures/bring-installed.mjs';

const scenario='bring-installed-300';
const budget=JSON.parse(fs.readFileSync(new URL('./budgets.json',import.meta.url),'utf8'))[scenario];

it('measures catalog, review and import of 300 installed Skills',()=>{
  const start=performance.now();
  let fixture,passed=false;
  try{
    fixture=bringInstalledFixture();
    const {units}=fixture.runFresh(['adopt','--all','--catalog']).data;
    const ids=units.filter(unit=>fixture.names.includes(unit.name)).map(unit=>(unit.sources.find(source=>source.newest)||unit.sources[0]).source_id);
    expect(ids).toHaveLength(300);
    const args=['adopt','--all','--sources',ids.join(','),'--accept-findings'];
    const preview=fixture.runFresh(args);
    const argsWithPlan=[...args,'--yes','--expect',preview.data.plan_ref];
    const receipt=fixture.run(argsWithPlan,{env:ownerTerminalEnv(fixture.base,fixture.freshEnv)});
    expect(receipt.data.adopted).toBe(300);
    passed=true;
  }finally{
    fixture?.dispose();
    const elapsed=Math.ceil(performance.now()-start);
    const overBudget=elapsed>budget;
    const enforced=process.env.PITBOX_STRESS_ENFORCE==='1';
    const results=new URL('./results/',import.meta.url);
    fs.mkdirSync(results,{recursive:true});
    fs.appendFileSync(new URL(`${scenario}-${new Date().toISOString().slice(0,10)}.jsonl`,results),
      JSON.stringify({scenario,wall_duration_ms:elapsed,budget_ms:budget,over_budget:overBudget,status:passed&&!(overBudget&&enforced)?'pass':'fail'})+'\n');
    console.log(`${scenario}: ${elapsed} ms (budget ${budget} ms)`);
    if(overBudget)console.warn(`${scenario} exceeded the wall-clock budget`);
    if(passed&&enforced)expect(elapsed).toBeLessThanOrEqual(budget);
  }
},180000);
