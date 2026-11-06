// pitbox diff: read-only comparison of the workspace copy with an installed copy.
import fs from 'node:fs';
import path from 'node:path';
import {fail,root,report} from '../lib/cli/core.mjs';
import {installTargets} from '../lib/harness-paths.mjs';
import {loadWorkspace} from '../lib/workspace.mjs';
import {registryNames} from './ingest.mjs';
import {compareSides,directorySide} from '../lib/copy-diff.mjs';

const USAGE='pitbox diff <name> --target <target> [--json] | pitbox diff <name> --path <folder> [--json]';

// Use the same folder targets as sync; Codex remains an alias for shared agents.
function comparedDirectory(name,opts){
  if(Boolean(opts.target)===Boolean(opts.path))fail(`Choose exactly one comparison side. Usage: ${USAGE}`);
  if(opts.target){
    const destinations=Object.fromEntries(installTargets().map(target=>[target.id,target.destination]));
    destinations.codex=destinations.agents;
    const id=String(opts.target);
    if(!Object.hasOwn(destinations,id))fail(`unknown target: ${id} (known: ${Object.keys(destinations).join(', ')})`);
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
  if(!registryNames(rs).has(name))fail(`"${name}" is not in the workspace. Adopt the installed copy first: pitbox adopt ${name} --path <folder>`);
  const rec=rs.find(record=>record.manifest?.name===name);
  const {dir,compared}=comparedDirectory(name,opts);
  const result=compareSides(directorySide(rec.dir),directorySide(dir));
  const data={skill:name,workspace:{path:rec.dir},compared,...result};
  if(opts.json){report(opts,{command:'diff',data});return;}
  console.log(`Skill:     ${name}`);
  console.log(`Workspace: ${rec.dir}`);
  console.log(`Compared:  ${compared.target?`${compared.target} `:''}${dir}`);
  const newer=result.newer===null||result.newer===undefined?'unknown':result.newer==='workspace'?'workspace (by newest mtime)':result.newer==='compared'?'compared (by newest mtime)':'same mtime';
  console.log(`Newer:     ${newer}`);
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
  const keepWorkspace=compared.target
    ?`pitbox sync ${name} --target ${compared.target} (refuses while this copy diverges; review it first)`
    :'pitbox sync (refuses while a divergent copy exists; review this copy first)';
  console.log(`Read-only; nothing was written. Keep the installed version: pitbox adopt ${name} --path "${dir}". Keep the workspace version: ${keepWorkspace}.`);
}
