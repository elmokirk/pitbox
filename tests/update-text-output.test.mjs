// pitbox update in text mode names each re-sync restore step once, as a labelled RESTORE line (TM H-r2 I-4).
import path from 'node:path';
import {expect,it} from 'vitest';
import {createSandbox} from './helpers/sandbox.mjs';

it('RISK-I4 the text update prints each re-sync restore command once',()=>{
  const sb=createSandbox({name:'update-text'});
  try{
    sb.addInstalled('updated');
    const source=sb.source('updated',{dir:path.join(sb.base,'replacement','updated'),body:'Revised instructions.\n'});
    const args=['update','updated','--from',source,'--force'];
    const ref=sb.run(args).data.plan_ref;
    const result=sb.exec([...args,'--yes','--expect',ref],{json:false});
    expect(result.status,result.text).toBe(0);
    const restores=result.stdout.split('\n').filter(line=>line.includes('pitbox restore'));
    expect(restores.length,result.stdout).toBeGreaterThan(0);
    for(const line of restores)expect(line).toMatch(/^RESTORE /);
    const commands=restores.map(line=>line.slice(line.indexOf('pitbox restore')));
    expect(new Set(commands).size).toBe(commands.length);
  }finally{sb.cleanup();}
},180000);
