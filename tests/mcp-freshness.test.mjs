import fs from 'node:fs';
import path from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {isolatedCli} from './fixtures/isolated-cli.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const fixtures=[];
afterEach(()=>{for(const f of fixtures.splice(0))f.cleanup();});
function fixture(){
  const f=isolatedCli(),seed=createWorkspaceFixture();fixtures.push(f);
  try{fs.cpSync(seed,f.root,{recursive:true});}finally{fs.rmSync(seed,{recursive:true,force:true});}
  fs.appendFileSync(path.join(f.root,'registry/harnesses.yaml'),'  claude-code: {enabled: true}\n');
  const manifest=path.join(f.root,'skills/active/meta/sample-skill/skill.yaml');
  fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('targets: [codex, opencode]','targets: [claude-code, codex, opencode]'));
  // A reviewed state through the product's own scan path: the review gate serves text only for scanned Skills.
  expect(f.run(['scan','--all']).ok).toBe(true);
  return f;
}
function read(f,name,args={}){
  const [reply]=f.mcp([{method:'tools/call',params:{name,arguments:args}}]);
  return JSON.parse(reply.result.content[0].text);
}
function snapshot(dir){
  return fs.readdirSync(dir,{recursive:true}).filter(rel=>fs.lstatSync(path.join(dir,rel)).isFile()).map(rel=>{
    const file=path.join(dir,rel);return [rel,fs.statSync(file).mtimeMs,fs.readFileSync(file).toString('base64')];
  });
}

it('MCP reads reflect CLI sync, removal, edit and lifecycle changes without writing files',()=>{
  const f=fixture(),name='sample-skill';
  f.run(['registry','report']);
  f.apply(['sync',name,'--target','claude-code']);
  let status=read(f,'registry_status',{name});
  expect(status).toMatchObject({source:'live',stale:false});
  expect(status.skills[0].installed_in).toContain('claude-code');
  f.apply(['deactivate',name,'--harness','claude-code']);
  expect(read(f,'registry_status',{name}).skills[0].installed_in).toEqual([]);
  f.env.PITBOX_ACTOR='fixture-editor';
  const edit=f.apply(['edit',name,'--description','Current fixture description']);
  const detail=read(f,'skill_detail',{name});
  status=read(f,'registry_status',{name});
  expect(detail).toMatchObject({source:'live',stale:false,version:edit.data.to_version,updated_by:'fixture-editor'});
  expect(detail.skill_md_excerpt).toContain('Current fixture description');
  expect(detail.updated).toBe(status.skills[0].updated);
  expect(status.skills[0]).toMatchObject({version:detail.version,updated_by:detail.updated_by});
  f.apply(['deactivate',name]);
  // Plan 0.1.1 E5: an Off Skill is not servable; detail returns its name and state only, no text or metadata.
  const off=read(f,'skill_detail',{name});
  expect(off).toEqual({name,state:'off',servable:false,note:expect.any(String)});
  expect(read(f,'registry_status',{name}).skills[0]).toMatchObject({name,state:'off',servable:false});
  expect(read(f,'registry_status',{name}).skills[0]).not.toHaveProperty('description');
  f.apply(['activate',name]);
  expect(read(f,'skill_detail',{name})).toMatchObject({lifecycle:'active',enabled:true,path:`skills/active/meta/${name}`,source:'live',stale:false});
  const before=snapshot(f.base);
  read(f,'registry_status');read(f,'skill_detail',{name});
  expect(read(f,'drift_report')).toMatchObject({stale:true,code:'harness-audit-missing',error:'No harness audit snapshot is available.'});
  expect(snapshot(f.base)).toEqual(before);
});

it('native plugin detail ignores a fresh cache and reads its excerpt with live metadata',async()=>{
  const f=fixture(),file=path.join(f.root,'registry/install-status.json');
  fs.writeFileSync(file,JSON.stringify({skills:[{name:'sample-skill',version:'0.0.0',path:'missing'}]}));
  const {skillDetail}=await import('../scripts/lib/skill-detail.mjs');
  expect(skillDetail(f.root,'sample-skill')).toMatchObject({name:'sample-skill',version:'1.0.0',source:'live',stale:false,skill_md_excerpt:expect.stringContaining('# sample-skill')});
  expect(JSON.parse(fs.readFileSync(file,'utf8')).skills[0].version).toBe('0.0.0');
});
