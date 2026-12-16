import {afterEach,describe,it,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createWorkspaceFixture} from './fixtures/workspace.mjs';
import {tempDir,removeTemps,runCli} from './fixtures/stranger.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const roots=[];
afterEach(()=>{removeTemps();for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
const fixture=()=>{
  const root=createWorkspaceFixture(),home=tempDir();
  roots.push(root);
  fs.copyFileSync(new URL('../registry/harnesses.yaml',import.meta.url),path.join(root,'registry/harnesses.yaml'));
  for(const name of ['sample-skill','sample-helper']){
    const file=path.join(root,'skills/active/meta',name,'skill.yaml');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, pi]'));
  }
  fs.mkdirSync(path.join(home,'.pi'),{recursive:true});
  return {root,home,run:args=>runCli(cli,root,args,home)};
};
const applyNext=(run,preview)=>{
  expect(preview.status,preview.stdout+preview.stderr).toBe(0);
  expect(preview.stdout).toMatch(/^PLAN /m);
  const next=preview.stdout.match(/^Next: pitbox (.+)$/m)?.[1];
  expect(next,preview.stdout).toBeTruthy();
  expect(next).toMatch(/--yes --expect [a-f0-9]{64}$/);
  const args=[...next.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m=>m[1]??m[2]??m[3]);
  const result=run(args);
  expect(result.status,result.stdout+result.stderr).toBe(0);
  expect(result.stdout).not.toMatch(/^Next: /m);
  return result;
};

describe('reviewed text write commands',()=>{
  it('previews and applies selected sync and deactivation without JSON',()=>{
    const {home,run}=fixture();
    const preview=run(['sync-all','--skills','sample-skill,sample-helper','--target','pi']);
    expect(preview.stdout).toContain('sample-skill (install)');
    expect(preview.stdout).toContain('sample-helper (install)');
    applyNext(run,preview);
    expect(fs.existsSync(path.join(home,'.pi/agent/skills/sample-skill/SKILL.md'))).toBe(true);
    applyNext(run,run(['deactivate-selected','--skills','sample-skill,sample-helper','--harness','pi']));
    expect(fs.existsSync(path.join(home,'.pi/agent/skills/sample-skill'))).toBe(false);
  });
  it('RISK-CL3-04 previews divergent replacement in text and sends a brief reader to the comparison',()=>{
    const {root,home,run}=fixture();
    const installed=path.join(home,'.pi/agent/skills/sample-skill');
    fs.cpSync(path.join(root,'skills/active/meta/sample-skill'),installed,{recursive:true});
    fs.appendFileSync(path.join(installed,'SKILL.md'),'Outside edit.\n');
    const preview=run(['sync','sample-skill','--target','pi','--replace-divergent']);
    const brief=JSON.parse(run(['sync','sample-skill','--target','pi','--replace-divergent','--brief']).stdout);
    expect(brief.next).toBe('pitbox diff sample-skill --target pi');
    expect(brief.warn).toContain('This plan replaces local changes. The owner decides.');
    expect(brief.warn).toContain('--replace-divergent --brief --yes --expect');
    expect(run(brief.next.split(' ').slice(1)).status).toBe(0);
    expect(fs.readFileSync(path.join(installed,'SKILL.md'),'utf8')).toContain('Outside edit.');
    expect(preview.stdout).toContain('--replace-divergent');
    expect(preview.stdout).toContain('changed: SKILL.md');
    expect(preview.stdout).toContain('Backup: registry/_backups/sample-skill/pi-');
    applyNext(run,preview);
    expect(fs.readFileSync(path.join(installed,'SKILL.md'),'utf8')).not.toContain('Outside edit.');
    expect(fs.readdirSync(path.join(root,'registry/_backups/sample-skill')).length).toBeGreaterThan(0);
  });
  it.each(['approve','deny'])('renders and applies a request %s through the shared renderer',decision=>{
    const {root,run}=fixture(),id='prop-text-preview';
    const file=path.join(root,'registry/_requests',id+'.json');
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify({id,skill:'new-draft',action:'propose',status:'pending',requested_at:new Date().toISOString(),
      files:[{path:'SKILL.md',content:'---\nname: new-draft\ndescription: Review synthetic notes.\n---\n# Notes\n'}]}));
    const preview=run(['requests',decision,id,'--reason','reviewed']);
    expect(preview.stdout).not.toContain('for []');
    expect(preview.stdout).not.toContain('0 answer(s)');
    if(decision==='deny')expect(preview.stdout).toContain('deny propose new-draft');
    applyNext(run,preview);
    expect(JSON.parse(fs.readFileSync(file,'utf8')).status).toBe(decision==='approve'?'approved':'denied');
    expect(fs.existsSync(path.join(root,'skills/inbox/misc/new-draft/SKILL.md'))).toBe(decision==='approve');
  });
  it.each(['changed','invalid','newer'])('explains a %s installed copy without offering a no-op apply',kind=>{
    const {root,home,run}=fixture(),installed=path.join(home,'.pi/agent/skills/sample-skill');
    fs.cpSync(path.join(root,'skills/active/meta/sample-skill'),installed,{recursive:true});
    const file=path.join(installed,'SKILL.md');
    if(kind==='invalid'){fs.rmSync(file);fs.writeFileSync(path.join(installed,'notes.txt'),'Keep these notes.');}
    else if(kind==='newer')fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('version: 1.0.0','version: 2.0.0'));
    else fs.appendFileSync(file,'Outside edit.\n');
    const preview=run(['sync','sample-skill','--target','pi']);
    expect(preview.status,preview.stdout+preview.stderr).toBe(0);
    expect(preview.stdout).toMatch(/^SKIP sample-skill -> pi: /m);
    expect(preview.stdout).toContain('--replace-divergent');
    expect(preview.stdout).not.toContain('--require-plan --json');
    expect(preview.stdout).not.toMatch(/^Next: /m);
    expect(preview.stdout).not.toContain('WARN install-conflict:');
    if(kind==='invalid')expect(preview.stdout).toContain('invalid installation');
    else{
      expect(preview.stdout).toContain('pitbox diff sample-skill --target pi');
      expect(preview.stdout).toContain('keep the installed version');
    }
  });
  it('names the exact fresh text preview after the installed copy changes',()=>{
    const {root,home,run}=fixture(),installed=path.join(home,'.pi/agent/skills/sample-skill');
    fs.cpSync(path.join(root,'skills/active/meta/sample-skill'),installed,{recursive:true});
    fs.appendFileSync(path.join(installed,'SKILL.md'),'Outside edit.\n');
    const args=['sync','sample-skill','--target','pi','--replace-divergent'];
    const preview=JSON.parse(run([...args,'--json']).stdout);
    fs.appendFileSync(path.join(installed,'SKILL.md'),'Another edit.\n');
    const stale=run([...args,'--yes','--expect',preview.data.plan_ref]);
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('fresh preview: pitbox sync sample-skill --target pi --replace-divergent');
    expect(stale.stderr).not.toContain('JSON preview');
  });
  it('documents activation preview and bound apply in command help',()=>{
    const {run}=fixture(),help=run(['activate','--help']);
    expect(help.stdout).toContain('pitbox activate <name> --json');
    expect(help.stdout).toContain('pitbox activate <name> --yes --expect <plan_ref>');
  });
  it.each(['<name...>', '--source <source_id|owner/repo>'])('documents activation preview and bound apply for %s', selection=>{
    const {run}=fixture(),help=run(['activate','--help']);
    expect(help.stdout).toContain(`pitbox activate ${selection} --json`);
    expect(help.stdout).toContain(`pitbox activate ${selection} --yes --expect <plan_ref>`);
  });
  it.each([['mixed results', '<name...>']])(
    'documents fresh activation previews after %s', (symptom, selection)=>{
      const docs=fs.readFileSync(new URL('../docs/site/how-to/troubleshoot.md',import.meta.url),'utf8');
      const entry=docs.split(/\r?\n/).find(line=>line.includes(symptom)) || '';
      expect(entry).toContain(`pitbox activate ${selection} --json`);
      expect(entry).toMatch(/fresh plan/i);
    }
  );
});

describe('init adoption review',()=>{
  it('shows every adoption, skip and scan before init and applies its Next command',()=>{
    const home=tempDir(),base=tempDir(),target=path.join(base,'workspace');
    for(const [folder,name,body] of [['.agents/skills','foo','same'],['.claude/skills','foo','same'],['.agents/skills','bar','one'],['.claude/skills','bar','two']]){
      const dir=path.join(home,folder,name);fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nname: '+name+'\ndescription: Review synthetic notes.\n---\n'+body+'\n');
    }
    const run=args=>runCli(cli,base,args,home),args=['init',target,'--adopt','all'];
    const preview=run(args);
    expect(preview.stdout).toContain('PLAN adopt: foo');
    expect(preview.stdout).toContain('SKIP bar: divergent-copies');
    expect(preview.stdout).toContain('Summary');
    expect(preview.stdout).toContain('High: 0');
    expect(fs.existsSync(target)).toBe(false);
    const json=JSON.parse(run([...args,'--json']).stdout);
    expect(json.plan.filter(item=>item.type==='adopt').map(item=>item.target)).toEqual(['foo']);
    expect(json.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    const stale=run([...args,'--yes','--expect','0'.repeat(64)]);
    expect(stale.status).toBe(1);
    expect(fs.existsSync(target)).toBe(false);
    const applied=applyNext(run,preview);
    expect(applied.stdout).toContain('PLAN adopt: foo');
    expect(applied.stdout).toContain('PASS adopted');
    expect(fs.existsSync(path.join(target,'skills/inbox/knowledge/foo/SKILL.md'))).toBe(true);
  });
});

it.each(['--yes', '--json', '--help', '-h', '-H', '--all', '--C%3A%2Ffixture', '--ghp_'+'a'.repeat(36)])('returns a structured argument error for activate %s', flag => {
  const result=spawnSync(process.execPath,[cli,'activate',flag+'=1','--json'],{encoding:'utf8'});
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).errors).toEqual([{code:'invalid-arguments',message:expect.stringMatching(/\S/),hint:expect.stringMatching(/\S/)}]);
  expect(result.stdout).not.toMatch(/%3A|ghp_/);
});

it('formats the top-level help banner without mojibake', () => {
  const result=spawnSync(process.execPath,[cli,'--help'],{encoding:'utf8'});
  expect(result.status).toBe(0);
  expect(result.stdout).not.toMatch(/[\u00c2\u00c3\ufffd]/);
});

it.each([
  [['update','--all=1','--json']],
  [['sync','--strict=1','--json']],
  [['connect','--project=1','--json']],
  [['activate','--json=1']],
  [['--help=1','--json']]
])('shares structured switch errors across routes (%j)', args => {
  const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).errors[0]).toMatchObject({code:'invalid-arguments',message:expect.stringContaining('switch'),hint:expect.stringContaining('pitbox')});
});
