import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {afterEach,describe,expect,it} from 'vitest';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {walkFiles} from '../scripts/lib/hashing.mjs';
import {FINGERPRINT_VERSION,loadWorkspace,registryText,repoMapText,validateWorkspace} from '../scripts/lib/workspace.mjs';

// SB-1: a Windows checkout with core.autocrlf=true must give the same validate and registry check results as LF.
const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});

function fixture(){
  const root=createWorkspaceFixture();
  roots.push(root);
  const dir=path.join(root,'skills','active','meta','sample-skill');
  fs.mkdirSync(path.join(dir,'refs'));
  fs.writeFileSync(path.join(dir,'refs','notes.md'),'line one\nline two\n');
  fs.appendFileSync(path.join(dir,'SKILL.md'),'\nStep one.\nStep two.\n');
  fs.writeFileSync(path.join(root,'registry','skills.yaml'),registryText(root,loadWorkspace(root)));
  fs.writeFileSync(path.join(root,'REPO_MAP.md'),repoMapText(root,loadWorkspace(root)));
  return {root,dir};
}

// Copy of the workspace with every file converted to CRLF, as git does with core.autocrlf=true.
function crlfCopy(root){
  const copy=`${root}-crlf`;
  roots.push(copy);
  fs.cpSync(root,copy,{recursive:true});
  walkFiles(copy,file=>fs.writeFileSync(file,fs.readFileSync(file,'utf8').replaceAll('\n','\r\n')));
  return copy;
}

const record=root=>loadWorkspace(root).find(item=>item.manifest.name==='sample-skill');

function registryCheck(root){
  const result=spawnSync(process.execPath,[cli,'registry','check','--json'],{encoding:'utf8',timeout:20000,env:{...process.env,PITBOX_ROOT:root,HOME:root,USERPROFILE:root}});
  return {status:result.status,data:JSON.parse(result.stdout).data};
}

function setBaseline(root,patch){
  const file=path.join(root,'registry','skills.yaml');
  const registry=YAML.parse(fs.readFileSync(file,'utf8'));
  Object.assign(registry.skills.find(skill=>skill.name==='sample-skill'),patch);
  fs.writeFileSync(file,YAML.stringify(registry));
}

describe('line-ending neutral registry hashes',()=>{
  it('LF and CRLF bytes give the same hashes and validate cleanly',()=>{
    const {root}=fixture();
    const copy=crlfCopy(root);
    expect(fs.readFileSync(path.join(copy,'skills','active','meta','sample-skill','SKILL.md'),'utf8')).toContain('\r\n');
    const lf=record(root),crlf=record(copy);
    for(const key of ['behaviorSha256','contentSha256','manifestSha256','skillSha256'])expect(crlf[key]).toBe(lf[key]);
    expect(validateWorkspace(copy).errors).toEqual([]);
  });

  it('registry check gives the same PASS for an LF and a CRLF copy',()=>{
    const {root}=fixture();
    const lf=registryCheck(root);
    expect(lf).toEqual({status:0,data:{registry_current:true,repo_map_current:true}});
    expect(registryCheck(crlfCopy(root))).toEqual(lf);
  });

  it('a fingerprint from an older version is migrated, not flagged',()=>{
    const {root}=fixture();
    setBaseline(root,{fingerprint_version:FINGERPRINT_VERSION-1,behavior_sha256:'0'.repeat(64)});
    expect(validateWorkspace(root).errors).toEqual([]);
    setBaseline(root,{fingerprint_version:FINGERPRINT_VERSION});
    expect(validateWorkspace(root).errors.join('\n')).toContain('behavior changed without version bump');
  });
});
