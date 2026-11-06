import {describe,expect,it} from 'vitest';
import {latestFromNpm} from '../scripts/lib/deps.mjs';

describe('latestFromNpm argument safety',()=>{
  it.each(['--registry=http://evil','-x','a b','','UPPER','a;b','../x'])('rejects %s without spawning',name=>{
    const run=()=>{throw new Error('must not spawn');};
    const result=latestFromNpm(name,{run});
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/invalid npm package name/);
  });

  it('puts -- before the package name and accepts scoped names',()=>{
    const calls=[];
    const run=(cmd,args)=>{calls.push(args);return {status:0,stdout:'"1.2.3"'};};
    expect(latestFromNpm('@scope/pkg',{run})).toEqual({ok:true,version:'1.2.3'});
    expect(calls[0]).toEqual(['view','--json','--','@scope/pkg','version']);
  });
});
