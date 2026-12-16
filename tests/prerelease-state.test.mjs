import {afterEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {copyPath} from '../scripts/lib/fs-safe.mjs';
import {createWorkspaceFixture,nestHelperInBundle} from './fixtures/workspace.mjs';

const cli=fileURLToPath(new URL('../scripts/skillctl.mjs',import.meta.url));
const roots=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
function fixture(){
  const root=createWorkspaceFixture();roots.push(root);
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-guidance-')));roots.push(home);
  const env={...process.env,PITBOX_ROOT:root,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:'',XDG_CONFIG_HOME:'',GIT_CONFIG_GLOBAL:path.join(home,'gitconfig')};
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:root,env,encoding:'utf8',timeout:20000});
  const skill=path.join(root,'skills/active/meta/sample-skill');
  const install=(folder='.agents')=>{
    const dest=path.join(home,folder,'skills/sample-skill');
    fs.cpSync(skill,dest,{recursive:true});return dest;
  };
  const git=(...args)=>{const r=spawnSync('git',args,{cwd:root,env,encoding:'utf8',timeout:10000});expect(r.status,r.stderr).toBe(0);};
  return {root,home,skill,run,install,git};
}
const output=result=>result.stdout+result.stderr;
const treeBytes=dir=>fs.readdirSync(dir,{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile()).map(entry=>{
  const file=path.join(entry.parentPath,entry.name);
  return [path.relative(dir,file),fs.readFileSync(file).toString('hex')];
}).sort(([a],[b])=>a.localeCompare(b));

describe('pre-release guidance',()=>{
  for(const version of ['versionless','equal'])it(`D1 guards a committed edit against a ${version} harness copy`,()=>{
    const f=fixture(),installed=f.install(),file=path.join(installed,'SKILL.md');
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('  version: 1.0.0\n',version==='versionless'?'':'  version: 1.0.1\n'));
    const manifest=path.join(f.skill,'skill.yaml');
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('version: 1.0.0','version: 1.0.1'));
    fs.appendFileSync(path.join(f.skill,'SKILL.md'),'Preserve this reviewed workspace-only instruction.\n');
    expect(f.run('metadata-sync','sample-skill','--yes').status).toBe(0);
    expect(f.run('registry','build','--yes').status).toBe(0);
    f.git('init');f.git('add','.');
    f.git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-m','Reviewed workspace');
    // Plan 0.1.1 (kept edits): an installed copy is taken only when named with --from.
    const args=['update','sample-skill','--from','agents','--no-sync'];
    const result=f.run(...args,'--json');expect(result.status,output(result)).toBe(0);
    const preview=JSON.parse(result.stdout),ref=preview.data.plan_ref;
    // Plan 0.1.1 AC-C1: equal versions with changed content warn as content-diverged,
    // and the text names no version direction.
    expect(preview.warnings).toContainEqual({
      type:'content-diverged',
      message:`The installed copy and the workspace copy have diverged. Review ${f.skill} against ${installed}. `+
        'Applying replaces the workspace content with the installed copy.'
    });
    const before=treeBytes(f.root);
    const refused=f.run(...args,'--yes');expect(refused.status).toBe(1);
    expect(output(refused)).toContain(`Next: pitbox update sample-skill --from agents --no-sync --yes --expect ${ref}`);
    // A folder the user typed is printed back as typed, so the line runs as printed (plan 0.1.1, F3T-03).
    const byPath=JSON.parse(f.run('update','sample-skill','--from',installed,'--no-sync','--json').stdout).data.plan_ref;
    expect(output(f.run('update','sample-skill','--from',installed,'--no-sync','--yes')))
      .toContain(`Next: pitbox update sample-skill --from ${/^[a-zA-Z0-9_./:=,@+-]+$/.test(installed)?installed:`"${installed}"`} --no-sync --yes --expect ${byPath}`);
    expect(treeBytes(f.root)).toEqual(before);
    expect(f.run(...args,'--expect','0'.repeat(64),'--json').status).toBe(1);
    const text=f.run(...args,'--check');
    expect(text.stdout).toContain('--- workspace/SKILL.md\n+++ installed/SKILL.md\n@@ ');
    expect(text.stdout).toContain('-Preserve this reviewed workspace-only instruction.');
    const confirmed=f.run(...args,'--yes','--expect',ref,'--json');
    expect(confirmed.status,output(confirmed)).toBe(0);
    expect(fs.readFileSync(path.join(f.skill,'SKILL.md'),'utf8')).not.toContain('workspace-only instruction');
  });

  it('D1 requires a reference for workspace-newer warnings and bounds the text diff',()=>{
    const f=fixture(),installed=f.install();
    fs.writeFileSync(path.join(installed,'SKILL.md'),fs.readFileSync(path.join(installed,'SKILL.md'),'utf8').replace('1.0.0','0.9.0'));
    fs.appendFileSync(path.join(f.skill,'SKILL.md'),Array.from({length:60},(_,i)=>`Reviewed line ${i}.\n`).join(''));
    const result=f.run('update','sample-skill','--from',installed,'--yes','--no-sync');
    expect(result.status).toBe(1);
    const lines=result.stdout.split('\n'),start=lines.indexOf('--- workspace/SKILL.md');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(lines[start+40]).toMatch(/^\.\.\. \d+ more lines$/);
    expect(output(result)).toContain('--yes --expect');
    expect(fs.existsSync(path.join(f.root,'private/updates'))).toBe(false);
  });

  it.each(['target id','path'])('D1 preserves upstream tracking when recovering a harness copy (--from %s)',from=>{
    const f=fixture(),file=path.join(f.skill,'skill.yaml');
    const manifest=YAML.parse(fs.readFileSync(file,'utf8'));
    const upstream={origin:'github',origin_url:'https://github.com/example/skills',origin_ref:'reviewed-base',origin_branch:'main',upstream_name:'sample-skill',upstream_path:'skills/sample-skill'};
    Object.assign(manifest.provenance_meta,upstream);
    fs.writeFileSync(file,YAML.stringify(manifest));
    f.git('init');f.git('add','.');
    f.git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-m','Recorded upstream');
    const installed=f.install(),installedFile=path.join(installed,'SKILL.md');
    fs.appendFileSync(installedFile,'Reviewed installed instruction.\n');
    const installedBefore=fs.readFileSync(installedFile,'utf8');
    const args=['update','sample-skill','--from',from==='path'?installed:'agents','--no-sync'];
    const preview=JSON.parse(f.run(...args,'--json').stdout);
    // Plan 0.1.1 AC-C1: the equal-version content difference warns as content-diverged.
    expect(preview.warnings.some(w=>w.type==='content-diverged')).toBe(true);
    expect(preview.warnings.some(w=>w.type==='source-tracking-change')).toBe(false);
    expect(f.run(...args,'--yes','--json').status).toBe(1);
    const applied=f.run(...args,'--yes','--expect',preview.data.plan_ref,'--json');
    expect(applied.status,output(applied)).toBe(0);
    const recovered=YAML.parse(fs.readFileSync(file,'utf8'));
    expect(recovered.provenance_meta).toMatchObject(upstream);
    expect(recovered.provenance_meta.previous_origin).toBeUndefined();
    expect(recovered.provenance_meta.updated_by).toBe('upstream:harness-copy');
    expect(recovered.provenance_meta.updated_at).toEqual(expect.any(String));
    expect(recovered.lifecycle).toBe(manifest.lifecycle);
    expect(fs.readFileSync(path.join(f.skill,'SKILL.md'),'utf8')).toContain('Reviewed installed instruction.');
    expect(fs.readFileSync(installedFile,'utf8')).toBe(installedBefore);
    const scope=f.run('update','--all','--json');
    expect(scope.status,output(scope)).toBe(0);
    expect(JSON.parse(scope.stdout).plan).toContainEqual(expect.objectContaining({type:'check-update',target:'sample-skill'}));
    const entries=YAML.parse(fs.readFileSync(path.join(f.root,'ingest/ledger.yaml'),'utf8')).entries;
    expect(entries).toContainEqual(expect.objectContaining({candidate_name:'sample-skill',source_path:installed,status:'updated'}));
    const ops=JSON.parse(f.run('ops','log','20','--json').stdout).data.entries;
    expect(ops).toContainEqual(expect.objectContaining({command:'update',skill:'sample-skill',actor:'upstream:harness-copy'}));
  });

  it('D2 binds snapshot restore to reviewed identity and both trees before any writes',()=>{
    const f=fixture(),snap=path.join(f.root,'private/updates/sample-skill/2026-01-01-v1');
    fs.cpSync(f.skill,snap,{recursive:true});
    const snapshotManifest=fs.readFileSync(path.join(snap,'skill.yaml'),'utf8');
    fs.appendFileSync(path.join(f.skill,'SKILL.md'),'Current instructions.\n');
    f.git('init','-q');
    const args=['update','sample-skill','--restore-snapshot'];
    const result=f.run(...args,'--json');expect(result.status,output(result)).toBe(0);
    const preview=JSON.parse(result.stdout),ref=preview.data.plan_ref;
    expect(ref).toMatch(/^[a-f0-9]{64}$/);
    const before=treeBytes(f.root);
    for(const extra of [['--yes'],['--yes','--expect','0'.repeat(64)],['--expect','0'.repeat(64)]]){
      const refused=f.run(...args,...extra,'--json');expect(refused.status,output(refused)).toBe(1);
      expect(treeBytes(f.root)).toEqual(before);
    }
    const text=f.run(...args);expect(text.status).toBe(0);
    expect(output(text)).toContain(`Next: pitbox update sample-skill --restore-snapshot --yes --expect ${ref}`);
    const snapFile=path.join(snap,'reference.txt');fs.writeFileSync(snapFile,'Snapshot reference.');
    const snapshotChanged=JSON.parse(f.run(...args,'--json').stdout).data.plan_ref;
    expect(snapshotChanged).not.toBe(ref);
    expect(f.run(...args,'--yes','--expect',ref,'--json').status).toBe(1);
    fs.rmSync(snapFile);
    const liveFile=path.join(f.skill,'reference.txt');fs.writeFileSync(liveFile,'Workspace reference.');
    expect(JSON.parse(f.run(...args,'--json').stdout).data.plan_ref).not.toBe(ref);
    expect(f.run(...args,'--yes','--expect',ref,'--json').status).toBe(1);
    fs.rmSync(liveFile);
    const renamed=snap+'-renamed';fs.renameSync(snap,renamed);
    expect(JSON.parse(f.run(...args,'--json').stdout).data.plan_ref).not.toBe(ref);
    fs.renameSync(renamed,snap);
    const applied=f.run(...args,'--yes','--expect',ref,'--json');
    expect(applied.status,output(applied)).toBe(0);
    expect(treeBytes(f.skill).filter(([file])=>file!=='skill.yaml')).toEqual(treeBytes(snap).filter(([file])=>file!=='skill.yaml'));
    const restored=YAML.parse(fs.readFileSync(path.join(f.skill,'skill.yaml'),'utf8'));
    expect(restored.provenance_meta.updated_by).toBe('cli');
    expect(restored.provenance_meta.updated_at).toEqual(expect.any(String));
    delete restored.provenance_meta.updated_by;delete restored.provenance_meta.updated_at;
    expect(restored).toEqual(YAML.parse(snapshotManifest));
    expect(fs.readFileSync(path.join(snap,'skill.yaml'),'utf8')).toBe(snapshotManifest);
  });

  it('B1 rejects ambiguous sources: each divergent copy is named with its folder and keep command',()=>{
    const f=fixture(),first=f.install(),second=f.install('.claude');
    for(const [i,dir] of [first,second].entries())fs.appendFileSync(path.join(dir,'SKILL.md'),`Different instructions ${i}.\n`);
    const before=fs.readFileSync(path.join(f.skill,'SKILL.md'),'utf8');
    const result=f.run('update','sample-skill','--yes','--json');
    expect(result.status).toBe(1);
    const {message,hint}=JSON.parse(result.stdout).errors[0],text=message+' '+hint;
    expect(result.json?.errors?.[0]?.code??JSON.parse(result.stdout).errors[0].code).toBe('divergent-copies');
    for(const dir of [first,second])expect(message).toContain(dir);
    for(const id of ['agents','claude-code'])expect(text).toContain(`pitbox update sample-skill --from ${id}`);
    expect(fs.readFileSync(path.join(f.skill,'SKILL.md'),'utf8')).toBe(before);
  });

  it('B1 shows source, files and newer-workspace warning',()=>{
    const f=fixture(),installed=f.install();
    fs.writeFileSync(path.join(installed,'SKILL.md'),fs.readFileSync(path.join(installed,'SKILL.md'),'utf8').replace('1.0.0','0.9.0'));
    fs.appendFileSync(path.join(f.skill,'SKILL.md'),'Reviewed workspace addition.\n');
    const args=['update','sample-skill','--from',installed];
    const text=f.run(...args,'--check');
    expect(text.status,output(text)).toBe(0);
    expect(text.stdout).toContain(`source: harness-copy ${installed}`);
    expect(text.stdout).toContain('changed: SKILL.md');
    expect(output(text)).toContain('WARN The workspace version is higher than the installed version');
    const preview=JSON.parse(f.run(...args,'--json').stdout);
    expect(preview.plan[0].source).toBe(installed);
    expect(preview.plan[0].files.changed).toEqual(['SKILL.md']);
    expect(preview.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    const applied=f.run(...args,'--yes','--expect',preview.data.plan_ref,'--no-sync','--json');
    // --no-sync changes the plan, so approval for the original plan must be refused.
    expect(applied.status).toBe(1);
    const fresh=JSON.parse(f.run(...args,'--no-sync','--json').stdout);
    const confirmed=f.run(...args,'--yes','--expect',fresh.data.plan_ref,'--no-sync','--json');
    expect(confirmed.status,output(confirmed)).toBe(0);
  });

  it('B1 warns on committed-state edits',()=>{
    const f=fixture(),installed=f.install();
    f.git('init');f.git('add','skills');
    f.git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-m','Fixture baseline');
    fs.appendFileSync(path.join(f.skill,'SKILL.md'),'New reviewed workspace instructions.\n');
    const preview=f.run('update','sample-skill','--from',installed,'--json');
    expect(preview.status,output(preview)).toBe(0);
    expect(JSON.parse(preview.stdout).warnings.some(w=>w.type==='workspace-newer')).toBe(true);
    const data=JSON.parse(preview.stdout).data;
    expect(data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
  });

  it('uses the recorded upstream after commit when the installed copy matches the workspace baseline',()=>{
    const f=fixture(),name='sample-skill';
    const upstream=path.join(f.home,'upstream',name);
    copyPath(f.skill,upstream,{recursive:true});
    const installed=f.install();
    expect(f.run('registry','build','--yes').status).toBe(0);
    const ledger=path.join(f.root,'ingest','ledger.yaml');
    fs.mkdirSync(path.dirname(ledger),{recursive:true});
    fs.writeFileSync(ledger,YAML.stringify({entries:[
      {candidate_name:name,source_path:upstream,created_at:'2026-01-01T00:00:00.000Z'},
      {candidate_name:name,source_path:installed,created_at:'2026-01-02T00:00:00.000Z'}
    ]}));
    f.git('init');f.git('add','skills');
    f.git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-m','Baseline');
    const skillFile=path.join(f.skill,'SKILL.md');
    fs.appendFileSync(skillFile,'Owner workspace edit.\n');
    fs.appendFileSync(path.join(upstream,'SKILL.md'),'Upstream revision.\n');
    const refused=f.run('update',name,'--yes','--no-sync','--json');
    expect(refused.status).toBe(1);
    expect(output(refused)).toContain('has uncommitted changes');
    f.git('add','skills');
    f.git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-m','Owner workspace edit');
    const preview=f.run('update',name,'--no-sync','--json');
    expect(preview.status,output(preview)).toBe(0);
    const plan=JSON.parse(preview.stdout).plan[0];
    expect(plan.source).toBe(upstream);
    expect(plan.skill_md_diff).toContain('+Upstream revision.');
    expect(fs.readFileSync(skillFile,'utf8')).toContain('Owner workspace edit.');
  });

  it('B1 warns on recorded bundle edits',()=>{
    const f=fixture(),reference=path.join(f.skill,'reference.md');
    fs.writeFileSync(reference,'Recorded reference.\n');
    expect(f.run('registry','build','--yes').status).toBe(0);
    const installed=f.install();fs.writeFileSync(reference,'New workspace reference.\n');
    const preview=f.run('update','sample-skill','--from',installed,'--json');
    expect(preview.status,output(preview)).toBe(0);
    expect(JSON.parse(preview.stdout).warnings).toContainEqual({type:'workspace-newer',message:expect.stringContaining('last recorded workspace state')});
  });

  for(const args of [['sync','sample-skill','--target','agents'],['deactivate','sample-skill'],['deactivate','sample-skill','--harness','agents']])it(`${args.join(' ')} explains both safe conflict directions`,()=>{
    const f=fixture(),installed=f.install();
    fs.appendFileSync(path.join(installed,'SKILL.md'),'Installed edits to preserve.\n');
    const result=f.run(...args,'--yes');
    expect(result.status).toBe(1);
    expect(output(result)).toContain(installed);
    expect(output(result)).toContain(f.skill);
    const retry=`pitbox ${args.join(' ')}${args[0]==='sync'?' --yes':''}`;
    expect(output(result)).toContain(
      `keep the workspace version: move ${installed} out of the harness folder after review, then rerun ${retry}`);
    expect(output(result)).toContain('keep the installed version: pitbox update sample-skill');
    expect(fs.readFileSync(path.join(installed,'SKILL.md'),'utf8')).toContain('Installed edits to preserve.');
  });

  it('B2 avoids blind update hints',()=>{
    const f=fixture(),one=f.install(),two=f.install('.claude');
    fs.appendFileSync(path.join(one,'SKILL.md'),'One.\n');fs.appendFileSync(path.join(two,'SKILL.md'),'Two.\n');
    const result=f.run('sync','sample-skill','--target','agents','--yes');
    expect(output(result)).not.toContain('keep the installed version: pitbox update sample-skill');
    expect(output(result)).toContain('multiple divergent harness copies');
  });

  it('B2 normalizes BOM and CRLF',()=>{
    const f=fixture(),installed=f.install();
    const file=path.join(installed,'SKILL.md');
    fs.writeFileSync(file,'\uFEFF'+fs.readFileSync(file,'utf8').replaceAll('\n','\r\n'));
    const synced=f.run('sync','sample-skill','--target','agents','--yes','--json');
    expect(synced.status,output(synced)).toBe(0);
    expect(JSON.parse(synced.stdout).data.already_installed).toBe(true);
    const deactivated=f.run('deactivate','sample-skill','--harness','agents','--json','--require-plan');
    expect(deactivated.status,output(deactivated)).toBe(0);
    const update=f.run('update','sample-skill','--check');
    expect(output(update)).toContain('no update source found');
  });

  it('B3 separates coverage and drift',()=>{
    const f=fixture();f.install();
    const manifest=path.join(f.skill,'skill.yaml');
    fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('targets: [codex, opencode]','targets: [codex, opencode, claude-code]'));
    fs.appendFileSync(path.join(f.root,'registry/harnesses.yaml'),'  claude-code: {enabled: true}\n');
    const result=f.run('harness','audit');
    expect(result.status,output(result)).toBe(0);
    expect(result.stdout).toContain('COVERAGE');
    const row=result.stdout.split('\n').find(line=>line.startsWith('sample-skill '));
    // Plan 0.1.1 AC-C4: coverage counts folders, not declared targets.
    expect(row).toMatch(/Not installed yet\s+\| In sync\s+.*In 1 of 2 folders$/);
    expect(result.stdout).toContain('\nHARNESSES\n  claude-code=0\n  agents=1\n\nINSTALLATION STATES\n');
    const json=JSON.parse(f.run('harness','audit','--json').stdout);
    expect(json.data.skills.find(s=>s.name==='sample-skill').coverage).toEqual({installed:1,total:2});
  });

  it('B3 reports per-target older-copy labels and preserves JSON drift fields',()=>{
    const f=fixture(),installed=f.install();
    fs.writeFileSync(path.join(installed,'SKILL.md'),fs.readFileSync(path.join(installed,'SKILL.md'),'utf8').replace('  version: 1.0.0\n','  version: 0.9.0\n'));
    const result=f.run('harness','audit');
    expect(result.status,output(result)).toBe(0);
    const row=result.stdout.split('\n').find(line=>line.startsWith('sample-skill '));
    expect(row).toContain('Older copy installed');
    const countsLine=result.stdout.split('\n').find(line=>line.startsWith('  Not installed='));
    expect(countsLine).toContain('Older copy installed=1');
    const json=JSON.parse(f.run('harness','audit','--json').stdout);
    const skill=json.data.skills.find(s=>s.name==='sample-skill');
    expect(skill.status).toBe('drifted');
    expect(skill.drift).toMatchObject({direction:'behind',kind:'version'});
    expect(json.data.counts.drifted).toBe(1);
  });

  it('B4 reports validation errors',()=>{
    const f=fixture();
    fs.writeFileSync(path.join(f.skill,'SKILL.md'),'---\nname: sample-skill\ndescription: bad: yaml\n---\n');
    const machine=f.run('status','--json');expect(JSON.parse(machine.stdout).ok).toBe(false);
    const human=f.run('status');expect(human.status).toBe(1);
    expect(human.stdout.trim().split('\n').at(-1)).toBe('1 Skill has errors; run pitbox validate');
  });

  it('B4 counts nested Skills once',()=>{
    const f=fixture(),nested=nestHelperInBundle(f.root);
    fs.writeFileSync(path.join(nested,'SKILL.md'),'---\nname: wrong-name\n---\n');
    const result=f.run('status');
    expect(result.status).toBe(1);
    expect(result.stdout.trim().split('\n').at(-1)).toBe('1 Skill has errors; run pitbox validate');
  });

});
