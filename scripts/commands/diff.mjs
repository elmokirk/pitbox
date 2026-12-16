import fs from 'node:fs';
import path from 'node:path';
import {fail,root,report} from '../lib/cli/core.mjs';
import {installTargets,isOwnTarget,scanTargetInstallations,unsupportedTarget} from '../lib/harness-paths.mjs';
import {loadWorkspace,normalizedBundleHash} from '../lib/workspace.mjs';
import {detectDrift,installationState,probeInstalledCopy} from '../lib/drift.mjs';
import {skipSkillCopyEntry} from '../lib/hashing.mjs';
import {INSTALL_STATE_LABELS} from '../lib/install-state-labels.mjs';
import {backupPlan} from '../lib/target-install.mjs';
import {assessFolderTarget} from './harness.mjs';
import {registryNames} from './ingest.mjs';
import {compareSides,directorySide} from '../lib/copy-diff.mjs';

const USAGE='pitbox diff <name> --target <target> [--json] | pitbox diff <name> --path <folder> [--json]';

function comparedDirectory(name,opts){
  if(Boolean(opts.target)===Boolean(opts.path))fail(`Choose exactly one comparison side. Usage: ${USAGE}`);
  if(opts.target){
    const destinations=Object.fromEntries(installTargets().map(target=>[target.id,target.destination]));
    destinations.codex=destinations.agents;
    const id=String(opts.target);
    if(!Object.hasOwn(destinations,id))throw unsupportedTarget([id]);
    const dir=path.join(destinations[id],name);
    if(!fs.existsSync(path.join(dir,'SKILL.md')))fail(`"${name}" is not installed in ${id} (expected ${dir}). Install or adopt it first.`);
    return {dir,compared:{target:id,path:dir}};
  }
  const dir=path.resolve(String(opts.path));
  if(!fs.existsSync(dir)||!fs.statSync(dir).isDirectory())fail(`path is not a directory: ${dir}`);
  if(!fs.existsSync(path.join(dir,'SKILL.md')))fail(`no SKILL.md under ${dir}; an installed copy is required.`);
  return {dir,compared:{path:dir}};
}

export function diffCommand(name,opts){
  if(!name)fail(`Usage: ${USAGE}`);
  const rs=loadWorkspace(root,{withBundleHashes:false,names:[name]});
  if(!registryNames(rs).has(name)){
    // A named folder that exists can be adopted as printed; otherwise the command reads as usage only.
    const target=opts.target&&installTargets().find(entry=>entry.id===(opts.target==='codex'?'agents':String(opts.target)));
    const folder=opts.path?path.resolve(String(opts.path)):target?path.join(target.destination,name):'';
    // adopt takes an installed name or a folder, not both.
    fail(`"${name}" is not in the workspace. `+(folder&&fs.existsSync(path.join(folder,'SKILL.md'))
      ?`Adopt the installed copy first: ${opts.path?`pitbox adopt --path "${folder}"`:`pitbox adopt ${name}`}`
      :`To adopt an installed copy, the usage is: pitbox adopt <name> or pitbox adopt --path <folder>`));
  }
  const rec=rs.find(record=>record.manifest?.name===name);
  const {dir,compared}=comparedDirectory(name,opts);
  const result=compareSides(directorySide(rec.dir),directorySide(dir));
  const id=compared.target==='codex'?'agents':compared.target;
  const target=id&&installTargets().find(entry=>entry.id===id);
  const copies=id?scanTargetInstallations(undefined,[name]):null;
  const copy=copies?.get(name)?.perHarness[target?.linked_to||id]??{realpath:fs.realpathSync(dir)};
  const hashOptions={skip:id&&!isOwnTarget(id)?skipSkillCopyEntry:undefined};
  const observed=probeInstalledCopy(copy,{...hashOptions,withHash:true});
  const drift=observed.reason?null:detectDrift({installedVersion:observed.version,registryVersion:String(rec.manifest.version),
    installedSkillSha:observed.sha,registrySkillSha:normalizedBundleHash(rec.dir,hashOptions)});
  const data={skill:name,workspace:{path:rec.dir},compared,...result,drift};
  const keepInstalled=`pitbox update ${name} --from ${compared.target||`"${dir}"`}`;
  // The command that keeps the compared copy, for agents that read JSON (preview first, like every update).
  const differs=result.counts.added+result.counts.changed+result.counts.removed>0;
  const suggestions=differs?[{type:'keep-installed',target:name,payload:{command:keepInstalled}}]:[];
  if(opts.json){report(opts,{command:'diff',data,suggestions});return;}
  console.log(`Skill:     ${name}`);
  console.log(`Workspace: ${rec.dir}`);
  console.log(`Compared:  ${compared.target?`${compared.target} `:''}${dir}`);
  const newer=result.newer===null||result.newer===undefined?'unknown':result.newer==='workspace'?'workspace (by newest mtime)':result.newer==='compared'?'compared (by newest mtime)':'same mtime';
  console.log(`Newer:     ${newer}`);
  const state=installationState({kind:observed.reason?'invalid':'copy',governed:true,drift});
  const label=!target&&drift?.kind==='version'
    ? (drift.direction==='behind'?'Compared version is lower':'Compared version is higher')
    : INSTALL_STATE_LABELS[state];
  const detail=drift?.content_changed?' + content differs':'';
  console.log(`Copy:      ${label}${detail}`);
  console.log(`Files:     ${result.counts.added} added, ${result.counts.changed} changed, ${result.counts.removed} removed, ${result.counts.same} same; ${result.total_changed_lines} changed lines`);
  for(const file of result.files){
    if(file.status==='same')continue;
    const lines=file.lines_added===null?'':` +${file.lines_added} -${file.lines_removed}`;
    console.log(`--- ${file.path}  ${file.status}${file.binary?'  binary':''}${lines}`);
    for(const hunk of file.hunks||[])console.log(hunk);
    if(file.hunks_truncated)console.log('... more hunks truncated');
    if(file.note)console.log(`(${file.note})`);
  }
  if(result.truncated)console.log('NOTE partial tree: over 512 files on one side.');
  if(result.hunks_omitted)console.log('NOTE hunk output reached the 512 KiB bound; later files list statuses only.');
  const assessment=target&&!target.linked_to&&target.available&&target.visible_to.some(agent=>rec.manifest.targets?.includes(agent))
    ? assessFolderTarget(rec,id,copies)
    : null;
  let keepWorkspace='preview pitbox sync for the intended target';
  if(assessment){
    keepWorkspace=`preview pitbox sync ${name} --target ${id}`;
    if(assessment.action==='refresh'){
      keepWorkspace+=' (refresh replaces the compared copy, including any differing content';
      keepWorkspace+=copy.kind==='copy'?`. Backup: ${backupPlan(name,id)})`:'. Links are not backed up)';
    }else if(assessment.action==='skip'){
      keepWorkspace+=' (review the conflict shown in the preview)';
    }
  }
  console.log(`Read-only; nothing was written. Keep the installed version: ${keepInstalled}. `+
    `Keep the workspace version: ${keepWorkspace}.`);
}
