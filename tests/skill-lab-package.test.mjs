import {afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPackageFixture} from './fixtures/workspace.mjs';
import {tempDir,removeTemps,runCli} from './fixtures/stranger.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
afterEach(removeTemps);

describe('Skill Lab release boundary',()=>{
  it.each([['status'],['setup'],['doctor'],['run','--skill-id','example']])('explains unavailable engine before probing Python: %j',args=>{
    const base=tempDir(),pkg=createPackageFixture(base),home=tempDir();
    const engine=path.join(pkg,'scripts/skill-lab');
    if(fs.existsSync(engine))fs.rmSync(engine,{recursive:true,force:true});
    const result=runCli(path.join(pkg,'scripts/skillctl.mjs'),base,['lab',...args],home);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Skill Lab is not part of Pitbox v0.1. See the roadmap.');
    expect(result.stderr).not.toMatch(/Python|engine missing/);
    expect(fs.readdirSync(home)).toEqual([]);
  });
  it('returns the same unavailable-engine message in a JSON envelope',()=>{
    const base=tempDir(),pkg=createPackageFixture(base),home=tempDir(),engine=path.join(pkg,'scripts/skill-lab');
    if(fs.existsSync(engine))fs.rmSync(engine,{recursive:true,force:true});
    const result=runCli(path.join(pkg,'scripts/skillctl.mjs'),base,['lab','status','--json'],home);
    expect(result.status).not.toBe(0);
    const response=JSON.parse(result.stdout);
    expect(response.command).toBe('lab status');
    expect(response.errors[0].message).toBe('Skill Lab is not part of Pitbox v0.1. See the roadmap.');
  });
  it.skipIf(!fs.existsSync(path.join(repo,'export-allowlist.txt')))('excludes engine, owner how-to and engine-only tests from the export',async()=>{
    const {readAllowlist,selectFiles}=await import('../scripts/commands/export.mjs');
    const list=readAllowlist(path.join(repo,'export-allowlist.txt'));
    const {entries}=selectFiles(repo,list),files=entries.map(e=>e.rel);
    expect(files.some(file=>file.startsWith('scripts/skill-lab/'))).toBe(false);
    expect(files).not.toContain('docs/site/how-to/evaluate-skills-with-skill-lab.md');
    expect(files).not.toContain('tests/skill-lab-activation.test.mjs');
    for(const entry of entries.filter(e=>e.rel.startsWith('docs/site/')&&e.rel.endsWith('.md'))){
      const text=fs.readFileSync(path.join(repo,entry.src),'utf8');
      expect(text,entry.rel).not.toContain('evaluate-skills-with-skill-lab.md');
    }
  });
});
