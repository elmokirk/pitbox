import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {expect} from 'vitest';
import {cli,writeSkill} from './isolated-cli.mjs';
import {hashTree} from '../../scripts/lib/hashing.mjs';
import {redact} from '../../scripts/lib/redact.mjs';

// A real CLI journey with only the external installer replaced, always in an isolated home.
export function addInstallRecovery(f,name='recovery-tool',failures=['early','late']){
  const names=failures.map(failure=>failure==='late'?name+'-partial':name);
  for(const [index,failure] of failures.entries())recover(f,names[index],failure==='late');
  // One final workspace read checks every recovered Skill; validation covers the complete workspace.
  // Single-variant stress callers still run these checks on each of their five cycles.
  const status=f.run(['status']);
  for(const recovered of names)expect(status.data.skills.filter(entry=>entry.name===recovered)).toHaveLength(1);
  expect(f.run(['validate']).ok).toBe(true);
}

function recover(f,name,late){
  const source=path.join(f.base,name);
  writeSkill(source,name);
  fs.appendFileSync(path.join(source,'SKILL.md'),'\nRead [the guide](references/guide.md) before using the bundled data.\n');
  fs.mkdirSync(path.join(source,'references'));
  fs.writeFileSync(path.join(source,'references/guide.md'),'# Required reference\nSafe fixture guidance.\n');
  fs.writeFileSync(path.join(source,'references/data.bin'),Buffer.from([0,13,10,255]));
  const sourceHash=hashTree(source);
  const destination=path.join(f.home,'.agents/skills',name);
  const neighbor=path.join(path.dirname(destination),name+'-neighbor');
  writeSkill(neighbor,name+'-neighbor');
  fs.writeFileSync(path.join(neighbor,'notes.bin'),Buffer.from([0,255,13,10]));
  const neighbors=fs.readdirSync(path.dirname(destination)).map(entry=>{
    const dir=path.join(path.dirname(destination),entry);
    return [dir,hashTree(dir)];
  });
  expect(fs.existsSync(destination)).toBe(false); // NEW target: no prior copy to restore.
  const args=['add',source,'--category','knowledge','--install','agents'];
  const preview=f.run(args);
  const installer=path.join(f.env.PITBOX_NPM_CLI_DIR,'npx-cli.js');
  const original=fs.readFileSync(installer);
  try{
    fs.writeFileSync(installer,late?String.raw`
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const args=process.argv.slice(2),source=args[args.indexOf('add')+1],name=args[args.indexOf('--skill')+1];
const destination=path.join(process.env.HOME,'.agents/skills',name);
assert(!fs.existsSync(destination));
fs.mkdirSync(destination,{recursive:true});
for(const file of ['SKILL.md','skill.yaml'])fs.copyFileSync(path.join(source,file),path.join(destination,file));
process.stderr.write('Installer authorization failed after partial copy\n');process.exit(1);
`:"if(process.argv.includes('add')){process.stderr.write('Installer authorization failed\\n');process.exit(1);}");
    const failed=spawnSync(process.execPath,[cli,...args,'--yes','--expect',preview.data.plan_ref],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000});
    expect(failed.status,failed.stdout+failed.stderr).toBe(1);
    const diagnostic=failed.stdout+failed.stderr;
    expect(diagnostic.match(/Installer authorization failed/g)||[],redact(diagnostic)).toHaveLength(1);
    expect(failed.stdout+failed.stderr).toContain('do not repeat pitbox add');
    expect(failed.stdout+failed.stderr).toContain(`pitbox sync ${name} --target agents`);
  }finally{fs.writeFileSync(installer,original);}
  const active=path.join(f.root,'skills/active/knowledge',name);
  const skill=fs.readFileSync(path.join(active,'SKILL.md'));
  const manifest=fs.readFileSync(path.join(active,'skill.yaml'));
  expect(manifest.toString()).toContain('lifecycle: active');
  // Activation mirrors governance metadata into SKILL.md; the instruction body is retained.
  expect(skill.toString()).toContain('# '+name+'\nSafe fixture instructions.');
  const activeHash=hashTree(active);
  expect(fs.existsSync(path.join(f.root,'registry/_backups',name))).toBe(false);
  const preserved=()=>{
    expect(hashTree(source),'original input bundle unchanged').toBe(sourceHash);
    expect(hashTree(active),'complete canonical bundle unchanged').toBe(activeHash);
    for(const [dir,hash] of neighbors)expect(hashTree(dir),'neighbor installation unchanged').toBe(hash);
  };
  for(const file of ['references/guide.md','references/data.bin'])expect(fs.readFileSync(path.join(active,file))).toEqual(fs.readFileSync(path.join(source,file)));
  preserved();
  // Recovery reuses the existing canonical source, with a freshly reviewed sync plan.
  const retry=['sync',name,'--target','agents','--require-plan'];
  const plan=f.run(retry);
  expect(plan.ok).toBe(true);
  expect(plan.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
  expect(plan.data.plan_ref).not.toBe(preview.data.plan_ref);
  let repaired;
  if(late){
    expect(fs.readFileSync(path.join(destination,'SKILL.md'))).toEqual(skill);
    expect(fs.existsSync(path.join(destination,'references/guide.md'))).toBe(false);
    const partialHash=hashTree(destination);
    expect(partialHash).not.toBe(activeHash);
    expect(plan.plan.some(step=>step.type==='skip')).toBe(true);
    expect(plan.warnings.some(warning=>warning.type==='install-conflict')).toBe(true);
    const workspaceHash=hashTree(f.root),homeHash=hashTree(f.home);
    const refused=spawnSync(process.execPath,[cli,...retry,'--yes','--expect',plan.data.plan_ref,'--json'],{cwd:f.base,env:f.env,encoding:'utf8',timeout:30000});
    expect(refused.status,refused.stdout+refused.stderr).toBe(1);
    expect(JSON.parse(refused.stdout).errors.some(error=>/conflicting installs/.test(error.message))).toBe(true);
    expect(hashTree(destination),'normal apply must not change the partial copy').toBe(partialHash);
    expect(hashTree(f.root),'refused apply must not change workspace files').toBe(workspaceHash);
    expect(hashTree(f.home),'refused apply must not change home files').toBe(homeHash);
    preserved();
    const replace=[...retry,'--replace-divergent'];
    const replacement=f.run(replace);
    expect(replacement.data.plan_ref).toMatch(/^[a-f0-9]{64}$/);
    expect(replacement.data.plan_ref).not.toBe(plan.data.plan_ref);
    const step=replacement.plan.find(step=>step.type==='replace-divergent');
    expect(step.diff.added).toEqual(expect.arrayContaining(['references/guide.md','references/data.bin']));
    expect(step.backup_dir).toContain(`registry/_backups/${name}/`);
    expect(hashTree(destination),'replacement preview must not write').toBe(partialHash);
    preserved();
    repaired=f.run([...replace,'--yes','--expect',replacement.data.plan_ref]);
    const backup=repaired.data.backups.find(receipt=>receipt.target==='agents');
    expect(backup.backup_dir).toMatch(new RegExp(`^registry/_backups/${name}/agents-`));
    expect(hashTree(path.join(f.root,backup.backup_dir)),'backup retains the reviewed partial copy').toBe(partialHash);
  }else{
    expect(fs.existsSync(destination)).toBe(false);
    repaired=f.run([...retry,'--yes','--expect',plan.data.plan_ref]);
  }
  expect(repaired.ok).toBe(true);
  expect(hashTree(destination),'installed bundle includes every canonical file').toBe(activeHash);
  preserved();
  expect(fs.readFileSync(path.join(destination,'SKILL.md'))).toEqual(skill);
  expect(fs.readFileSync(path.join(active,'SKILL.md'))).toEqual(skill);
  expect(fs.readFileSync(path.join(active,'skill.yaml'))).toEqual(manifest);
}
