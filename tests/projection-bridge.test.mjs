import fs from 'node:fs';
import path from 'node:path';
import {expect,it,vi} from 'vitest';
import {isolatedCli} from './fixtures/isolated-cli.mjs';

it.each(['editDescription','editLabels'])('keeps projection recovery warnings through real UI %s handlers and CLI bridge',async kind=>{
  const f=isolatedCli();
  try{
    f.apply(['init',f.root]);
    for(const [key,value] of Object.entries(f.env))vi.stubEnv(key,value);
    vi.stubGlobal('createError',({statusCode,statusMessage,data})=>Object.assign(new Error(statusMessage),{statusCode,data}));
    vi.stubGlobal('defineEventHandler',handler=>handler);
    vi.stubGlobal('getRequestHeader',(_,key)=>({host:'127.0.0.1:3690',origin:'http://127.0.0.1:3690','content-type':'application/json','content-length':'200'})[key]);
    vi.resetModules();
    const intent=kind==='editDescription'?{kind,name:'pitbox',description:'Reviewed fixture description'}:{kind,labels:{pitbox:['reviewed']}};
    const event={node:{req:{socket:{remoteAddress:'127.0.0.1'}}}};
    fs.rmSync(path.join(f.root,'REPO_MAP.md'));fs.mkdirSync(path.join(f.root,'REPO_MAP.md'));
    vi.stubGlobal('readBody',async()=>({intent}));
    const plan=await (await import('../ui/server/api/actions/preview.post.ts')).default(event);
    vi.stubGlobal('readBody',async()=>({intent,plan_ref:plan.plan_ref}));
    const receipt=await (await import('../ui/server/api/actions/execute.post.ts')).default(event);
    expect(receipt.errors).toEqual([]);
    expect(receipt.warnings).toContainEqual(expect.objectContaining({type:'projection-refresh',message:expect.stringContaining('pitbox registry build --yes')}));
    expect(receipt.actions).not.toContainEqual(expect.objectContaining({type:'projection',target:'REPO_MAP.md',result:'written'}));
    const file=path.join(f.root,'skills/active/meta/pitbox',kind==='editDescription'?'SKILL.md':'skill.yaml');
    expect(fs.readFileSync(file,'utf8')).toContain(kind==='editDescription'?'Reviewed fixture description':'reviewed');
  }finally{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.resetModules();f.cleanup();}
},30000);
