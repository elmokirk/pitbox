// Exercise the actual Nitro response path without npm install or network access.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startUi} from '../scripts/lib/ui-launcher.mjs';
import {createWorkspaceFixture,nestHelperInBundle} from './fixtures/workspace.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
const built=fs.existsSync(path.join(repo,'ui/.output/server/index.mjs'));
if(!built&&process.env.PITBOX_REQUIRE_BUILT_UI==='1')throw new Error('Built UI required: build the UI before these HTTP checks.');
if(!built)console.warn('Built UI HTTP checks skipped: run the prepack build first.');
let workspace,running,nested,nestedManifest;
afterAll(async()=>{await running?.stop();if(workspace)fs.rmSync(workspace,{recursive:true,force:true});vi.unstubAllEnvs();});

function rawRequest(target){
  // Only the listener port comes from a URL: pass the request target unchanged.
  return new Promise((resolve,reject)=>{
    const request=http.get({hostname:'127.0.0.1',port:new URL(running.url).port,path:target},response=>{
      let body='';
      response.setEncoding('utf8');
      response.on('data',chunk=>{body+=chunk;});
      response.once('error',reject);
      response.once('end',()=>resolve({status:response.statusCode,headers:new Map(Object.entries(response.headers)),body}));
    });
    request.setTimeout(10000,()=>request.destroy(new Error('Raw UI request timed out')));
    request.once('error',reject);
  });
}

function expectSecurityHeaders(response){
  expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  expect(response.headers.get('x-frame-options')).toBe('DENY');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
}

describe.skipIf(!built)('built local UI',()=>{
  beforeAll(async()=>{
    workspace=createWorkspaceFixture();
    nested=nestHelperInBundle(workspace);
    fs.writeFileSync(path.join(workspace,'registry/harnesses.yaml'),'harnesses:\n  codex: {enabled: true}\n');
    for(const dir of [path.join(workspace,'skills/active/meta/sample-skill'),nested]){
      const manifest=path.join(dir,'skill.yaml');
      fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('targets: [codex, opencode]','targets: [codex]'));
    }
    nestedManifest=fs.readFileSync(path.join(nested,'skill.yaml'),'utf8');
    vi.stubEnv('HOME',workspace);vi.stubEnv('USERPROFILE',workspace);
    running=await startUi({workspace,packageDir:repo,noOpen:true,print:()=>{}});
  });

  it('serves static security headers, forwards actual CLI errors and reactivates a deactivated Skill',async()=>{
    const page=await fetch(running.url),html=await page.text();
    expect(page.status).toBe(200);
    expect(html).toMatch(/2 Skills(?:<|\s)/);
    const asset=html.match(/(?:src|href)="([^"]*\/_nuxt\/[^"]+\.js)"/)?.[1];
    expect(asset).toBeTruthy();
    const staticResponse=await fetch(new URL(asset,running.url));
    for(const response of [page,staticResponse]){
      expect(response.status).toBe(200);
      expectSecurityHeaders(response);
    }
    const action=async(intent,plan_ref)=>{
      const response=await fetch(new URL(`api/actions/${plan_ref?'execute':'preview'}`,running.url),{
        method:'POST',headers:{Origin:new URL(running.url).origin,'Content-Type':'application/json'},
        body:JSON.stringify({intent,...(plan_ref?{plan_ref}:{})})
      });
      return {status:response.status,body:await response.json()};
    };
    const rejected=await action({kind:'activate',name:'sample-skill'});
    expect(rejected.status).toBe(422);
    expect(rejected.body.data.errors).toMatchObject([{code:'failed',message:expect.stringContaining('cannot be activated'),hint:expect.stringContaining('Inbox or Off')}]);
    expect(JSON.stringify(rejected.body)).not.toContain('sample-skill');
    const unknown=await action({kind:'sync',names:['nope'],targets:['codex']});
    expect(unknown.status).toBe(422);
    expect(unknown.body.data.errors[0]).toMatchObject({code: 'tool-failed', message: 'No registered Skill matches name.'});
    expect(unknown.body.data.items[0]).toMatchObject({skill: 'nope', status: 'failed'});
    const identities=new Set(unknown.body.data.items.flatMap(item=>[item,item.error]));
    const diagnostics=JSON.stringify(unknown.body,function(key,value){
      return identities.has(this)&&key==='skill'&&value==='nope'?undefined:value;
    });
    expect(diagnostics).not.toContain('nope');
    const removal={kind:'deactivate',names:['sample-skill']};
    const preview=await action(removal);
    expect(preview.status,JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.plan.map(step=>step.type)).toEqual(['already-absent','lifecycle','projection','projection']);
    expect((await action(removal,preview.body.plan_ref)).status).toBe(200);
    const activation={kind:'activate',name:'sample-skill'};
    const next=await action(activation);
    expect(next.status,JSON.stringify(next.body)).toBe(200);
    const stale=await action(activation,'0'.repeat(64));
    expect(stale.status).toBe(409);
    expect(JSON.stringify(stale.body)).toContain('refresh and preview again');
    expect((await action(activation,next.body.plan_ref)).status).toBe(200);
    const manifest=fs.readFileSync(path.join(workspace,'skills/active/meta/sample-skill/skill.yaml'),'utf8');
    expect(manifest).toContain('lifecycle: active');
    expect(manifest).toContain('enabled: true');
    expect(fs.readFileSync(path.join(nested,'skill.yaml'),'utf8')).toBe(nestedManifest);
  },30000);

  it('keeps the ordinary audit page reachable with global security headers',async()=>{
    const response=await rawRequest('/audit');
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
  });

  it.each(['//x/','///x/','//x/audit','///x/audit'])('rejects raw malformed page target %s without rendering inventory',async target=>{
    const response=await rawRequest(target);
    // Global headers apply to error responses too; no route-scoped bypass is assumed.
    expectSecurityHeaders(response);
    expect.soft(response.status).toBe(404);
    expect(response.body.includes('sample-skill')).toBe(false);
    expect(/2 Skills(?:<|\s)/.test(response.body)).toBe(false);
  });
});
