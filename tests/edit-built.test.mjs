// Verify the packaged Nitro routes with scratch workspace/home and no installer.
import {afterAll,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startUi} from '../scripts/lib/ui-launcher.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
const repo=fileURLToPath(new URL('..',import.meta.url));
const built=fs.existsSync(path.join(repo,'ui/.output/server/index.mjs'));
if(!built&&process.env.PITBOX_REQUIRE_BUILT_UI==='1')throw new Error('Built UI required for edit HTTP checks');
let workspace,running;
afterAll(async()=>{await running?.stop();if(workspace)fs.rmSync(workspace,{recursive:true,force:true});vi.unstubAllEnvs();});
describe.skipIf(!built)('built editor HTTP flow',()=>{
  it('reviews and saves an exact edit through the production server and removes proposal bytes',async()=>{
    workspace=createWorkspaceFixture();vi.stubEnv('HOME',workspace);vi.stubEnv('USERPROFILE',workspace);
    running=await startUi({workspace,packageDir:repo,noOpen:true,print:()=>{}});
    const base=new URL(running.url),source=path.join(workspace,'skills/active/meta/sample-skill/SKILL.md');
    const original=fs.readFileSync(source,'utf8'),intent={kind:'edit',name:'sample-skill',file:'SKILL.md',content:original.replace('Synthetic fixture skill.','Changed trigger from the editor.')};
    const send=async(plan_ref)=>{
      const response=await fetch(new URL(`api/actions/${plan_ref?'execute':'preview'}`,base),{method:'POST',headers:{Origin:base.origin,'Content-Type':'application/json'},body:JSON.stringify({intent,...(plan_ref?{plan_ref}:{})})});
      return {status:response.status,body:await response.json()};
    };
    const preview=await send();expect(preview.status,JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.plan[0].scan.summary.high).toBe(0);
    expect(preview.body.plan[0].diff.files.find(file=>file.path==='SKILL.md').hunks.join('\n')).toContain('+description: Changed trigger from the editor.');
    expect(fs.readFileSync(source,'utf8')).toBe(original);
    const applied=await send(preview.body.plan_ref);expect(applied.status,JSON.stringify(applied.body)).toBe(200);
    expect(applied.body.data.to_version).toBe('1.0.1');expect(applied.body.data.installed_targets).toEqual([]);
    expect(fs.readFileSync(source,'utf8')).toContain('description: Changed trigger from the editor.');
    expect(fs.readdirSync(path.join(workspace,'registry/_edits'))).toEqual([]);
    const detail=await fetch(new URL('api/skill-detail?name=sample-skill',base));
    expect(await detail.json()).toMatchObject({description:'Changed trigger from the editor.',version:'1.0.1',lifecycle:'active'});
  },30000);
});
