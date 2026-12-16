import fs from 'node:fs';
import path from 'node:path';
import {previewCommand, report, root} from '../lib/cli/core.mjs';
import {withWorkspaceRead} from '../lib/concurrency.mjs';
import {walkFiles} from '../lib/hashing.mjs';
import {sortForTriage} from '../lib/requests.mjs';
import {inspectSkill} from '../lib/scan-state.mjs';
import {isWithheldFinding,withheldFindingLocation,withheldFindingNote} from '../lib/scan-report.mjs';
import {countOf, isSkillName} from '../lib/skill-name.mjs';
import {scanFileName} from '../lib/skill-scan.mjs';
import {sourceOf} from '../lib/source-id.mjs';
import {parseSkill, recordForDir} from '../lib/workspace.mjs';
import {readRequests} from './requests.mjs';

function ownFinding(dir, file, stagedDirs) {
  for (let parent = path.posix.dirname(file); parent !== '.'; parent = path.posix.dirname(parent)) {
    if (stagedDirs.has(`${dir}/${parent}`)) return false;
  }
  return true;
}

function skillRow(record, stagedDirs) {
  const {manifest, relDir, manifestPath, skillPath, skillText, loadError} = record;
  const name = isSkillName(manifest?.name) ? manifest.name : scanFileName(path.basename(relDir)).slice(0, 128);
  const invalid = (reason, extra) => ({
    name, lifecycle: 'inbox', state: 'invalid', reason, findings: [], next: previewCommand({args: ['validate']}), ...extra
  });
  if (record.invalidReason) return invalid(record.invalidReason);
  if (!fs.lstatSync(manifestPath, {throwIfNoEntry: false})?.isFile()) return invalid('Missing regular skill.yaml');
  if (loadError && !manifest) return invalid('Manifest exceeds size limit', {scan_status: 'limit'});
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return invalid('Invalid skill.yaml');
  if (!isSkillName(manifest.name)) return invalid('Invalid Skill name');
  if (manifest.lifecycle !== 'inbox') return invalid('Lifecycle differs from folder');
  if (!fs.lstatSync(skillPath, {throwIfNoEntry: false})?.isFile()) return invalid('Missing regular SKILL.md');
  if (loadError) return invalid('SKILL.md exceeds size limit', {scan_status: 'limit'});
  if (!parseSkill(skillText)) return invalid('Invalid SKILL.md frontmatter');
  try {
    const {scan} = inspectSkill(record.dir, name);
    const dir = scanFileName(record.relDir);
    const findings = scan.findings.filter(({file, severity}) => severity !== 'low' && ownFinding(dir, file, stagedDirs))
      .map(finding=>({
        rule:finding.rule,severity:finding.severity,
        ...(isWithheldFinding(finding)&&{file:finding.file,line:finding.line,note:withheldFindingNote})
      }));
    const scanArgs = ['scan', name, ...(scan.summary.medium ? ['--severity', 'medium'] : [])];
    const next = scan.summary.high || scan.summary.medium || record.relDir.split('/').length > 4
      ? scanCommand(scanArgs) : previewCommand({args: ['activate', name]});
    return {name, lifecycle: 'inbox', findings, next};
  } catch (error) {
    if (error.code !== 'scan-limit') throw error;
    return {name, lifecycle: 'inbox', findings: [], scan_status: 'limit', next: scanCommand(['scan', name])};
  }
}

function stagedRecord(dir) {
  const relDir = path.relative(root, dir).split(path.sep).join('/');
  try {
    for (const file of ['skill.yaml', 'SKILL.md']) {
      const stat = fs.lstatSync(path.join(dir, file), {throwIfNoEntry: false});
      if (stat && !stat.isFile()) return {dir, relDir, invalidReason: `${file} is not a regular file`};
    }
    return recordForDir(root, dir, {withBundleHashes: false});
  } catch (error) {
    if (error.code !== 'EACCES' && error.code !== 'EPERM') throw error;
    return {dir, relDir, invalidReason: 'Unreadable Skill metadata'};
  }
}

function stagedRecords() {
  const inbox = path.join(root, 'skills', 'inbox');
  if (!fs.lstatSync(inbox, {throwIfNoEntry: false})?.isDirectory()) return [];
  const dirs = new Set();
  walkFiles(inbox, (file, entry) => {
    const dir = path.dirname(file);
    if (dir !== inbox && path.dirname(dir) !== inbox && ['skill.yaml', 'SKILL.md'].includes(entry.name)) dirs.add(dir);
  });
  // Root folders still count when both metadata files are gone.
  for (const category of fs.readdirSync(inbox, {withFileTypes: true})) {
    if (!category.isDirectory()) continue;
    const categoryDir = path.join(inbox, category.name);
    for (const folder of fs.readdirSync(categoryDir, {withFileTypes: true})) {
      if (!folder.isDirectory() || folder.name.startsWith('.')) continue;
      dirs.add(path.join(categoryDir, folder.name));
    }
  }
  return [...dirs].sort().map(stagedRecord);
}

function stagedSources() {
  const staged = stagedRecords();
  const stagedDirs = new Set(staged.map(({relDir}) => scanFileName(relDir)));
  const groups = new Map();
  for (const record of staged) {
    const {source_id: source, source_label: label} = sourceOf(record);
    if (!groups.has(source)) groups.set(source, {source, label: scanFileName(label), skills: [], high: 0, medium: 0});
    const group = groups.get(source);
    const row = skillRow(record, stagedDirs);
    group.skills.push(row);
    for (const {severity} of row.findings) group[severity]++;
  }
  return [...groups.values()];
}

// An agent reads the JSON next: scan --json carries no excerpts of unreviewed Skill text. The person reads the text report.
const scanCommand = args => previewCommand({json: true, args: [...args, '--json']});
const personCommand = next => next.replace(/ --json$/, '');

function inboxLines(sources, requests) {
  const sourceLimit = 12, skillLimit = 6, findingLimit = 3, requestLimit = 10;
  const staged = sources.reduce((total, {skills}) => total + skills.length, 0);
  const invalid = sources.reduce((total, {skills}) => total + skills.filter(skill => skill.state === 'invalid').length, 0);
  const clipped = sources.length > sourceLimit || requests.length > requestLimit || sources.some(({skills}) =>
    skills.length > skillLimit || skills.some(({findings}) => findings.length > findingLimit));
  const problemCount = invalid ? ` (${invalid} invalid)` : '';
  return [
    `Inbox: ${countOf(staged, 'staged Skill')}${problemCount} from ${countOf(sources.length, 'Source')}.`,
    ...sources.slice(0, sourceLimit).flatMap(({source, label, skills, high, medium}) => [
      `${label} (${source}): ${countOf(skills.length, 'Skill')}, ${high} High, ${medium} Medium`,
      ...skills.slice(0, skillLimit).flatMap(({name, state, reason, findings, scan_status: status, next}) => [
        state === 'invalid' ? `  ${name} (invalid): ${reason}` : `  ${name} (Inbox)`,
        ...findings.slice(0, findingLimit).map(finding=>{
          const label=isWithheldFinding(finding)?withheldFindingLocation(finding):finding.rule;
          return `    ${finding.severity==='high'?'High':'Medium'} ${label}`;
        }),
        ...(findings.length > findingLimit ? [`    ${findings.length - findingLimit} more findings`] : []),
        ...(status === 'limit' ? ['    Scan limit reached. Counts exclude findings for this Skill.'] : []),
        `    Next: ${personCommand(next)}`
      ]),
      ...(skills.length > skillLimit ? [`  ${skills.length - skillLimit} more staged Skills`] : [])
    ]),
    '',
    `Pending requests (${requests.length})`,
    ...requests.slice(0, requestLimit).map(({id, next}) => `  ${id} (pending)\n    Next: ${next}`),
    ...(clipped ? ['Run pitbox inbox --json for all Sources, staged Skills, findings and pending requests.'] : [])
  ];
}

export function inboxCommand(opts) {
  const sources = withWorkspaceRead(root, stagedSources);
  const pending = sortForTriage(readRequests().filter(request => request.status === 'pending'));
  const requests = pending.map(({id, file}) => ({
    id,
    status: 'pending',
    // Older queues can contain IDs or filenames that requests show cannot open.
    next: previewCommand({args: /^[a-z0-9-]+$/.test(id) && file === `${id}.json`
      ? ['requests', 'show', id]
      : ['requests', 'list']})
  }));
  report(opts, {command: 'inbox', data: {sources, requests}}, opts.json ? [] : inboxLines(sources, requests));
}
