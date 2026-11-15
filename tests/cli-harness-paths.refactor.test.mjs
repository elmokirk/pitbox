import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {harnessAuditDirs,scanHarnessInstallations} from '../scripts/lib/harness-paths.mjs';
import {homeEnv} from './fixtures/stranger.mjs';

const homes=[];
let home;
beforeEach(()=>{
  home=fs.mkdtempSync(path.join(os.tmpdir(),'harness-paths-'));
  homes.push(home);
  for(const [key,value] of Object.entries(homeEnv(home,{})))vi.stubEnv(key,value);
  vi.stubEnv('PITBOX_ROOT',home);
});
afterEach(()=>{
  vi.unstubAllEnvs();
  for(const home of homes.splice(0))fs.rmSync(home,{recursive:true,force:true});
});

function skillDir(dir,name){
  fs.mkdirSync(path.join(dir,name),{recursive:true});
  fs.writeFileSync(path.join(dir,name,'SKILL.md'),`---\nname: ${name}\ndescription: test\n---\n`);
}

describe('harness-paths', ()=>{
  it('keeps the audit column order', ()=>{
    expect(harnessAuditDirs('/h').map(([id])=>id)).toEqual(['codex','claude-code','opencode','pi','github-copilot','cursor']);
  });

  it('skips dot folders while retaining incomplete, copied, broken and legacy entries', ()=>{
    const claude=path.join(home,'.claude','skills');
    skillDir(claude,'alpha');
    fs.mkdirSync(path.join(claude,'empty'),{recursive:true});
    skillDir(claude,'.system');
    const target=path.join(home,'gone');
    skillDir(home,'gone');
    fs.symlinkSync(target,path.join(claude,'dangling'),'junction');
    fs.rmSync(target,{recursive:true,force:true});
    skillDir(path.join(home,'.codex','skills'),'alpha');

    const scan=scanHarnessInstallations([],home);
    expect(scan.get('alpha').perHarness['claude-code'].kind).toBe('copy');
    expect(scan.get('alpha').perHarness['codex-legacy'].kind).toBe('copy');
    expect(scan.get('alpha').realpaths.size).toBe(2);
    expect(scan.get('empty').perHarness['claude-code'].kind).toBe('invalid');
    expect(scan.has('.system')).toBe(false);
    expect(scan.get('dangling').perHarness['claude-code']).toEqual({kind:'broken',realpath:null});
  });
});
