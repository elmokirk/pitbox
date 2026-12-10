import {afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const workspaces=[];
afterEach(()=>{
  for(const workspace of workspaces.splice(0))fs.rmSync(workspace,{recursive:true,force:true});
});

function fixture(){
  const workspace=createWorkspaceFixture();
  workspaces.push(workspace);
  return workspace;
}
function breakCategory(workspace){
  const file=path.join(workspace,'skills','active','meta','sample-helper','skill.yaml');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('category: meta','category: bogus'));
}
function runWithEnv(extraEnv,workspace,...args){
  const env={...process.env,PITBOX_ROOT:workspace,HOME:workspace,USERPROFILE:workspace,...extraEnv};
  return spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:60000,env});
}
function run(workspace,...args){
  return runWithEnv({},workspace,...args);
}
function git(cwd,...args){
  const result=spawnSync('git',args,{cwd,encoding:'utf8'});
  if(result.status!==0)throw new Error(result.stderr);
}
function writeSkill(dir,name,body='Mirror fixture.'){
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'SKILL.md'),`---
name: ${name}
description: ${body}
---
# ${name}
`);
}
// A local repository served as https://github.com/owner/repo through git's url.<base>.insteadOf.
function githubMirror(skillName='mirror-skill'){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-gh-'));
  workspaces.push(base);
  const repo=path.join(base,'owner','repo.git');
  writeSkill(path.join(repo,'skills',skillName),skillName,'Changed upstream.');
  git(repo,'init','-q','-b','main');
  git(repo,'add','.');
  git(repo,'-c','user.name=t','-c','user.email=t@example.com','commit','-q','-m','init');
  const temp=path.join(base,'tmp');
  fs.mkdirSync(temp);
  const env={
    GIT_CONFIG_COUNT:'1',
    GIT_CONFIG_KEY_0:`url.${pathToFileURL(base).href}/.insteadOf`,
    GIT_CONFIG_VALUE_0:'https://github.com/',
    TEMP:temp,TMP:temp,TMPDIR:temp
  };
  return {env,cloneRoot:path.join(temp,'pitbox-ingest')};
}
function leftoverClones(cloneRoot){
  return fs.existsSync(cloneRoot)?fs.readdirSync(cloneRoot):[];
}

describe('invalid workspace under --json',()=>{
  it('harness audit emits a failed envelope instead of prose',()=>{
    const workspace=fixture();
    breakCategory(workspace);
    const result=run(workspace,'harness','audit','--json');
    expect(result.status).toBe(1);
    const response=JSON.parse(result.stdout);
    expect(response.ok).toBe(false);
    expect(response.command).toBe('harness audit');
    expect(response.errors[0].message).toContain('invalid category');
  },30000);
  it('status reports validation errors as ok:false with exit 1',()=>{
    const workspace=fixture();
    breakCategory(workspace);
    const result=run(workspace,'status','--json');
    expect(result.status).toBe(1);
    const response=JSON.parse(result.stdout);
    expect(response.ok).toBe(false);
    expect(response.errors.some(error=>error.message.includes('invalid category'))).toBe(true);
    expect(response.data.skills).toHaveLength(2);
  },30000);
});

function hasPython311(){
  return ['python3','python'].some(command=>{
    const probe=spawnSync(command,['-c','import sys; sys.exit(0 if sys.version_info>=(3,11) else 1)']);
    return probe.status===0;
  });
}

describe('lab passthrough',()=>{
  it.skipIf(!hasPython311())('forwards --yes to the Skill Lab engine',()=>{
    const workspace=fixture();
    // `modes` has no --yes switch, so argparse rejecting it proves the token reached the engine.
    const result=run(workspace,'lab','modes','--yes');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(fs.existsSync(new URL('../scripts/skill-lab/skilllab.py',import.meta.url))?'--yes':'Skill Lab is not part of Pitbox v0.1. See the roadmap.');
  },30000);
});

describe('GitHub ingest sources',()=>{
  it('fails on a missing sub-path instead of ingesting the whole repository',()=>{
    const workspace=fixture();
    const mirror=githubMirror();
    const result=runWithEnv(mirror.env,workspace,'ingest-from','https://github.com/owner/repo/tree/main/missing','--json');
    expect(result.status).toBe(1);
    const response=JSON.parse(result.stdout);
    expect(response.ok).toBe(false);
    expect(response.errors[0].message).toContain('missing');
    expect(response.plan).toEqual([]);
    expect(leftoverClones(mirror.cloneRoot)).toEqual([]);
  },30000);
  it('still plans an existing sub-path',()=>{
    const workspace=fixture();
    const mirror=githubMirror();
    const result=runWithEnv(mirror.env,workspace,'ingest-from','https://github.com/owner/repo/tree/main/skills','--json');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).plan.filter(item=>item.type==='stage').map(item=>item.target)).toEqual(['mirror-skill']);
  },30000);
  it('removes the temporary clone directory when git clone fails',()=>{
    const workspace=fixture();
    const mirror=githubMirror();
    const result=runWithEnv(mirror.env,workspace,'ingest-from','https://github.com/owner/absent','--json');
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('git clone failed');
    expect(leftoverClones(mirror.cloneRoot)).toEqual([]);
  },30000);
});

function writeLedger(workspace,entries){
  const lines=entries.flatMap(entry=>[
    `  - ingest_id: ${entry.id}`,
    '    candidate_name: sample-skill',
    `    source_path: "${entry.source.replaceAll(path.sep,'/')}"`,
    `    status_at: "${entry.at}"`
  ]);
  fs.mkdirSync(path.join(workspace,'ingest'),{recursive:true});
  fs.writeFileSync(path.join(workspace,'ingest','ledger.yaml'),['schema_version: 1','entries:',...lines,''].join('\n'));
}

describe('update source from the ingest ledger',()=>{
  it('re-clones a GitHub ledger source',()=>{
    const workspace=fixture();
    const mirror=githubMirror('sample-skill');
    writeLedger(workspace,[{id:'a',source:'https://github.com/owner/repo',at:'2026-01-01T00:00:00Z'}]);
    const result=runWithEnv(mirror.env,workspace,'update','sample-skill','--json');
    const response=JSON.parse(result.stdout);
    expect(response.errors).toEqual([]);
    expect(response.plan[0]).toMatchObject({type:'update',target:'sample-skill',source:'https://github.com/owner/repo'});
    expect(leftoverClones(mirror.cloneRoot)).toEqual([]);
  },30000);
  it('uses the newest ledger entry regardless of file order',()=>{
    const workspace=fixture();
    const fresh=path.join(workspace,'fresh-source');
    writeSkill(fresh,'sample-skill','Changed upstream.');
    writeLedger(workspace,[
      {id:'old',source:path.join(workspace,'gone'),at:'2020-01-01T00:00:00Z'},
      {id:'new',source:fresh,at:'2026-01-01T00:00:00Z'}
    ]);
    const response=JSON.parse(run(workspace,'update','sample-skill','--json').stdout);
    expect(response.errors).toEqual([]);
    expect(response.data.changed).toBe(true);
  },30000);
});

describe('member names during staging',()=>{
  it('derives an unnamed member name like the plan does',()=>{
    const workspace=fixture();
    const source=path.join(workspace,'drop','bundle-root');
    writeSkill(source,'bundle-root');
    const member=path.join(source,'skills','Member_Two_');
    fs.mkdirSync(member,{recursive:true});
    fs.writeFileSync(path.join(member,'SKILL.md'),'---\ndescription: Member without a name.\n---\n# member\n');
    const result=run(workspace,'ingest-from',source,'--category','meta','--json','--yes');
    expect(JSON.parse(result.stdout).errors).toEqual([]);
    const manifest=path.join(workspace,'skills','inbox','meta','bundle-root','skills','Member_Two_','skill.yaml');
    expect(fs.readFileSync(manifest,'utf8')).toMatch(/^name: member-two$/m);
  },30000);
});

describe('update projection writes',()=>{
  it('respects the shared workspace action lock',()=>{
    const workspace=fixture();
    const source=path.join(workspace,'fresh-source');
    writeSkill(source,'sample-skill','Changed upstream.');
    fs.mkdirSync(path.join(workspace,'private','local'),{recursive:true});
    fs.writeFileSync(path.join(workspace,'private','local','ui-actions.lock'),JSON.stringify({pid:process.pid}));
    const result=run(workspace,'update','sample-skill','--from',source,'--json','--yes');
    const response=JSON.parse(result.stdout);
    expect(result.status).toBe(1);
    expect(response.errors[0]).toMatchObject({
      code:'workspace-busy',message:expect.stringContaining('Another Pitbox action is running (progress unknown).'),
      current_operation:null
    });
  },30000);
});

describe('no prose on stdout under --json',()=>{
  it('keeps update --check --json parseable when the source has near-collision names',()=>{
    const workspace=fixture();
    const source=path.join(workspace,'near-source');
    writeSkill(source,'sample-skil');
    const result=run(workspace,'update','sample-skill','--from',source,'--check','--json');
    expect(result.status).toBe(1);
    const response=JSON.parse(result.stdout);
    expect(response.errors[0].message).toContain('sample-skil');
  },30000);
});

describe('C10: --max-batches validation',()=>{
  it('rejects an invalid limit for deactivate-selected before the preview',()=>{
    const workspace=fixture();
    const result=run(workspace,'deactivate-selected','--skills','sample-skill','--max-batches','0','--json');
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('--max-batches requires a positive whole number');
  },30000);
  it('rejects an invalid limit for sync-all',()=>{
    const workspace=fixture();
    const result=run(workspace,'sync-all','--max-batches','1.5','--json');
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('--max-batches requires a positive whole number');
  },30000);
});

describe('staging rollback',()=>{
  it('removes staged directories and ledger entries when a later unit fails',()=>{
    const workspace=fixture();
    const source=path.join(workspace,'drop','two-units');
    writeSkill(path.join(source,'a-unit'),'a-unit');
    writeSkill(path.join(source,'b-unit'),'b-unit');
    // A member whose SKILL.md is a directory makes staging of b-unit fail after a-unit is staged.
    fs.mkdirSync(path.join(source,'b-unit','broken','SKILL.md'),{recursive:true});
    const result=run(workspace,'ingest-from',source,'--category','meta','--json','--yes');
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).ok).toBe(false);
    const staged=path.join(workspace,'skills','inbox','meta');
    expect(fs.existsSync(path.join(staged,'a-unit'))).toBe(false);
    expect(fs.existsSync(path.join(staged,'b-unit'))).toBe(false);
    const ledger=path.join(workspace,'ingest','ledger.yaml');
    if(fs.existsSync(ledger))expect(fs.readFileSync(ledger,'utf8')).not.toContain('a-unit');
  },30000);
  it('rejects a plan where two units would stage the same member name',()=>{
    const workspace=fixture();
    const source=path.join(workspace,'drop','dupes');
    for(const unit of ['a-unit','b-unit']){
      writeSkill(path.join(source,unit),unit);
      writeSkill(path.join(source,unit,'skills','shared'),'shared-member');
    }
    const result=run(workspace,'ingest-from',source,'--category','meta','--json','--yes');
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).errors[0].message).toContain('shared-member');
    expect(fs.existsSync(path.join(workspace,'skills','inbox','meta','a-unit'))).toBe(false);
  },30000);
});

describe('harness sync drift for --target agents',()=>{
  it('refreshes a behind copy in ~/.agents/skills like --target codex does',()=>{
    const workspace=fixture();
    const manifest=path.join(workspace,'skills','active','meta','sample-skill','skill.yaml');
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, agents]'));
    const copy=path.join(workspace,'.agents','skills','sample-skill');
    fs.mkdirSync(copy,{recursive:true});
    fs.writeFileSync(path.join(copy,'SKILL.md'),'---\nname: sample-skill\ndescription: Old.\nmetadata:\n  version: 0.9.0\n---\n# old\n');
    const actionFor=target=>{
      const response=JSON.parse(run(workspace,'harness','sync','--target',target,'--skill','sample-skill','--json').stdout);
      return response.plan[0].type;
    };
    expect(actionFor('codex')).toBe('refresh');
    expect(actionFor('agents')).toBe('refresh');
  },30000);
});
