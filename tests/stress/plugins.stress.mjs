import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {stressFixture} from './fixture.mjs';

it('plugin-connect-20: repeated native previews and installs preserve the plugin',()=>{
  const f=stressFixture(),start=performance.now();let error;
  try{
    const file=path.join(f.env.XDG_CONFIG_HOME,'opencode/plugins/pitbox.js');
    f.run(['connect','opencode','--plugin']);
    expect(fs.existsSync(file)).toBe(false);
    f.run(['connect','opencode','--plugin','--yes']);
    const original=fs.readFileSync(file,'utf8');
    for(let i=0;i<20;i++){
      f.run(['connect','opencode','--plugin']);
      f.run(['connect','opencode','--plugin','--yes']);
      expect(fs.readFileSync(file,'utf8')).toBe(original);
    }
    expect(fs.readdirSync(path.dirname(file))).toEqual(['pitbox.js']);
  }catch(cause){error=cause;throw cause;}
  finally{
    const results=new URL('./results/',import.meta.url);fs.mkdirSync(results,{recursive:true});
    fs.appendFileSync(new URL(`${new Date().toISOString().slice(0,10)}.jsonl`,results),JSON.stringify({scenario:'plugin-connect-20',duration_ms:Math.ceil(performance.now()-start),budget_ms:null,status:error?'fail':'pass',error:error?.message||null})+'\n');
    f.cleanup();
  }
},120000);
