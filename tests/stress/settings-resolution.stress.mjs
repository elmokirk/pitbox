import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {spawn} from 'node:child_process';
import {it,expect} from 'vitest';
import {isolatedCli,server} from '../fixtures/isolated-cli.mjs';

it('settings-resolution-80: resolves changed settings on every call in one stdio session',async()=>{
  const f=isolatedCli();
  let child;
  try{
    f.run(['init',f.root,'--adopt','none','--yes']);
    const project=path.join(f.home,'project');
    fs.mkdirSync(path.join(project,'.pitbox'),{recursive:true});
    const file=path.join(project,'.pitbox/settings.json');
    child=spawn(process.execPath,[server],{
      cwd:f.base,env:{...f.env,PITBOX_PROJECT:project},stdio:['pipe','pipe','ignore'],signal:globalThis.AbortSignal.timeout(20000)
    });
    child.on('error',()=>child.stdout.destroy());
    const lines=readline.createInterface({input:child.stdout})[Symbol.asyncIterator]();
    for(let id=1;id<=80;id++){
      const enabled=id%2===0;
      fs.writeFileSync(file,JSON.stringify({schema_version:1,preferences:{integration:{enabled}}}));
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name:'registry_status',arguments:{}}})+'\n');
      const {value}=await lines.next();
      const reply=JSON.parse(value);
      expect(reply.id).toBe(id);
      expect(JSON.parse(reply.result.content[0].text)).toMatchObject(enabled?{total:1}:{code:'PITBOX_DISABLED_IN_PROJECT'});
    }
    const exit=new Promise(resolve=>child.once('close',resolve));
    child.stdin.end();
    expect(await exit).toBe(0);
  }finally{
    if(child?.exitCode===null){
      const exit=new Promise(resolve=>child.once('close',resolve));
      child.kill();
      await exit;
    }
    f.cleanup();
  }
},30000);
