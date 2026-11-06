import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import YAML from 'yaml';
import {tempDir,removeTemps} from './fixtures/stranger.mjs';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url)),roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});removeTemps();});
function fixture(){
  const root=createWorkspaceFixture();roots.push(root);
  const base=tempDir(),home=tempDir(),upstream=path.join(base,'example','upstream.git'),pack=path.join(base,'pack');
  fs.mkdirSync(upstream,{recursive:true});fs.mkdirSync(pack);
  const skill=(dir,name,body)=>{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'SKILL.md'),`---\nname: ${name}\ndescription: Fixture.\n---\n${body}\n`);};
  skill(path.join(upstream,'skills','external-tool'),'external-tool','Pinned version');
  const git=(...args)=>{const run=spawnSync('git',args,{cwd:upstream,encoding:'utf8'});expect(run.status,run.stderr).toBe(0);return run.stdout.trim();};
  git('init','-q','-b','main');git('add','.');git('-c','user.name=Example','-c','user.email=t@example.com','commit','-qm','first');
  const ref=git('rev-parse','HEAD');
  skill(path.join(upstream,'skills','external-tool'),'external-tool','New default branch version');git('add','.');git('-c','user.name=Example','-c','user.email=t@example.com','commit','-qm','second');
  skill(path.join(pack,'skills','own-tool'),'own-tool','Own tool');
  const manifest={schema_version:1,generator:'pitbox',name:'team-tools',members:[{name:'own-tool',copied:true},{name:'external-tool',copied:false,origin_url:'https://github.com/example/upstream',origin_ref:ref}]};
  const write=()=>fs.writeFileSync(path.join(pack,'skillpack.yaml'),YAML.stringify(manifest));write();
  const env={...process.env,PITBOX_ROOT:root,HOME:home,USERPROFILE:home,GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:`url.${pathToFileURL(base).href}/.insteadOf`,GIT_CONFIG_VALUE_0:'https://github.com/'};
  const run=(...args)=>spawnSync(process.execPath,[cli,'ingest-from',pack,'--json',...args],{encoding:'utf8',env,timeout:30000});
  return {root,pack,manifest,write,run,ref};
}
describe('Pack reference ingest',()=>{
  it('rejects duplicate manifest members before staging',()=>{
    const {root,manifest,write,run}=fixture();manifest.members.push({...manifest.members[0]});write();
    const result=run();expect(result.status).toBe(1);expect(result.stdout).toContain('duplicate');
    expect(fs.existsSync(path.join(root,'skills','in-progress'))).toBe(false);
  });
  it('stages copied Skills and external references at their pinned commit, preserving provenance',()=>{
    const {root,run,ref}=fixture(),preview=run();expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    const plan=JSON.parse(preview.stdout);expect(plan.plan.filter(item=>item.type==='stage').map(item=>item.target).sort()).toEqual(['external-tool','own-tool']);
    expect(fs.existsSync(path.join(root,'skills','in-progress'))).toBe(false);
    const apply=run('--yes','--expect',plan.data.plan_ref);expect(apply.status,apply.stdout+apply.stderr).toBe(0);
    const dir=path.join(root,'skills','in-progress','knowledge','external-tool');
    expect(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8')).toContain('Pinned version');
    expect(fs.readFileSync(path.join(dir,'SKILL.md'),'utf8')).not.toContain('New default');
    expect(YAML.parse(fs.readFileSync(path.join(dir,'skill.yaml'),'utf8')).provenance_meta).toMatchObject({origin_url:'https://github.com/example/upstream',origin_ref:ref});
  });
  it('binds the manifest and external bytes to the preview and fails before staging on invalid sources',()=>{
    const {root,manifest,write,run}=fixture(),plan=JSON.parse(run().stdout);
    manifest.members.pop();write();
    expect(run('--yes','--expect',plan.data.plan_ref).status).toBe(1);
    expect(fs.existsSync(path.join(root,'skills','in-progress'))).toBe(false);
    manifest.members.push({name:'external-tool',copied:false,origin_url:'file:///private/secret',origin_ref:'main'});write();
    const failed=run();expect(failed.status).toBe(1);expect(failed.stdout).toMatch(/pinned|GitHub/);
    expect(fs.existsSync(path.join(root,'skills','in-progress'))).toBe(false);
  });
  it('treats external hashes as canonical workspace hashes and fetches the immutable commit',()=>{
    const {manifest,write,run}=fixture();
    // Ingest normalizes frontmatter, so a canonical workspace hash can differ from upstream bytes.
    manifest.members[1].sha256='b'.repeat(64);write();
    const preview=run();expect(preview.status,preview.stdout).toBe(0);
    expect(JSON.parse(preview.stdout).plan.filter(item=>item.type==='stage').map(item=>item.target)).toContain('external-tool');
  });
});
