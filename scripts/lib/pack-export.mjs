import fs from 'node:fs';
import {removePath} from './fs-safe.mjs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import {readPacks,packName} from './packs.mjs';
import {loadWorkspace,offBundleMember,publishAudit,sha256,bundleHash,PRIVACY_FLAGS} from './workspace.mjs';
import {skillFiles} from './skill-files.mjs';
import {scanSkillFiles} from './skill-scan.mjs';
import {countOf} from './skill-name.mjs';
import {hashFileEntries,lfBytes} from './hashing.mjs';
import {validateRepo} from './publish-hosts.mjs';
import {leakScan,readDenyTerms,DEFAULT_DENY_TERMS_FILE} from '../commands/export.mjs';

// https://code.claude.com/docs/en/plugins/marketplace-reference (2026-10-22).
const RESERVED=new Set(('claude-code-marketplace claude-code-plugins claude-plugins-official anthropic-marketplace anthropic-plugins agent-skills anthropic-agent-skills life-sciences knowledge-work-plugins claude-for-legal claude-for-financial-services financial-services-plugins first-party-plugins claude-tag-plugins claude-community claude-plugins-community healthcare anthropic-plugin-directory claude-plugin-directory inline builtin skills-dir synced claude-plugin-test npm pip uv cargo github gh constructor hasownproperty isprototypeof propertyisenumerable tolocalestring tostring valueof').split(' '));
export function marketplaceName(name){
  const key=String(name).toLowerCase(),alias=key.replace(/[.]+$/,'').replace(/[.]/g,'-');
  if(typeof name!=='string'||name.length>100||!name.match(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)||name.includes('..')||RESERVED.has(key)||RESERVED.has(alias)||key.startsWith('claudeai-')||/(?:claude|anthropic).*(?:official|plugin|marketplace)|official.*(?:claude|anthropic)/.test(key))throw new Error('Invalid or reserved marketplace name');
  return name;
}
export function validatePackReference(member){
  if(typeof member?.name!=='string'||member.name.length>100)throw new Error('Invalid reference name');
  packName(member.name);
  if(typeof member.origin_url!=='string'||!/^https:\/\/github\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(member.origin_url)||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(member.origin_ref||''))throw new Error(`${member.name}: external Skill requires a supported pinned GitHub source (repository URL and full commit); archives, other URLs and external local paths are unsupported`);
  return member;
}
export function readPackReferences(directory){
  const file=path.join(directory,'skillpack.yaml');
  if(!fs.existsSync(file))return null;
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>256*1024)throw new Error('Invalid skillpack.yaml file');
  const text=fs.readFileSync(file,'utf8'),doc=YAML.parse(text,{maxAliasCount:0});
  if(doc?.schema_version!==1||doc.generator!=='pitbox'||!Array.isArray(doc.members)||doc.members.length>100)throw new Error('Invalid skillpack.yaml manifest');
  const names=new Set();
  for(const member of doc.members){
    packName(member?.name);
    if(names.has(member.name)||typeof member.copied!=='boolean')throw new Error('Invalid or duplicate Pack member');
    names.add(member.name);
    if(member.bytes_sha256!==undefined&&!/^[a-f0-9]{64}$/.test(member.bytes_sha256))throw new Error('Invalid Pack member byte hash');
    if(!member.copied)validatePackReference(member);
  }
  return {members:doc.members,sha256:sha256(text)};
}
const externalSource=record=>{
  const {layer,origin,origin_url:url}=record.manifest.provenance_meta||{};
  if(layer==='internal')return false;
  return layer==='external'||(origin!==undefined&&origin!=='directory')||/^(?:[a-z][a-z0-9+.-]+:|[^\s/\\]+@[^\s/:\\]+:)/i.test(url||'')||/\.(zip|skill)$/i.test(url||'');
};
const plainText=value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[`\\[\]*_{}#!|~]/g,char=>`&#${char.codePointAt(0)};`).replace(/[\r\n]+/g,' ');
// A private publish keeps every member's publication value; a shareable tree (public publish, export) marks members eligible.
export function buildPackExport(root,name,{owner,repo,license,copyExternal=false,allowFindings,denyTerms,visibility='public'}={}){
  marketplaceName(name);
  const pack=readPacks(root).packs.find(pack=>pack.name===name);
  if(!pack)throw new Error(`Unknown Pack: ${name}`);
  if(repo!==undefined)validateRepo(repo);
  owner??=repo?.split('/')[0];
  if(typeof owner!=='string'||!owner.trim()||owner.length>200||/[\x00-\x1f\x7f<>`]/.test(owner))throw new Error('Supply --owner <name>, --repo <owner>/<name> or configure git user.name');
  if(allowFindings!==undefined&&(typeof allowFindings!=='string'||!allowFindings.trim()||allowFindings.length>1000))throw new Error('--allow-findings requires a review reason (1 to 1000 characters)');
  if(pack.members.length>100)throw new Error('A Pack can export at most 100 members');
  if(typeof pack.description!=='string'||pack.description.length>1000)throw new Error('Invalid Pack description');
  const files=new Map(),members=[],errors=[],warnings=[],plan=[],records=loadWorkspace(root),byName=new Map(records.map(record=>[record.manifest?.name,record]));
  const error=(code,message)=>errors.push({code,message});
  let bytesTotal=0;
  // Publishing a Pack clears its members for sharing; only Skills marked personal still block.
  const personal=record=>PRIVACY_FLAGS.filter(flag=>record.manifest?.privacy?.[flag]===true);
  const memberDirs=records.filter(record=>pack.members.includes(record.manifest?.name)).map(record=>record.dir);
  const clearable=new Set(records.filter(record=>memberDirs.some(dir=>record.dir===dir||inside(dir,record.dir))&&record.manifest?.publication==='private'&&!personal(record).length).map(record=>record.manifest.name)),shareable=[];
  const auditMessage=(other,message)=>{
    const flags=personal(other);
    if(message==='publication is private'||(clearable.has(message.match(/^dependency (\S+) is not publication-safe$/)?.[1]))||PRIVACY_FLAGS.includes(message)&&message!==flags[0])return null;
    if(PRIVACY_FLAGS.includes(message))return `marked personal (${flags.join(', ')}); take it out of the Pack, or review it and set these flags to false under privacy in its skill.yaml`;
    return message+(message==='external layer requires origin_url'?`; if you own this Skill, review it, then run pitbox provenance set ${other.manifest.name} --layer internal --handle <public-handle> --json`:'');
  };
  for(const name of [...pack.members].sort()){
    const matches=records.filter(record=>record.manifest?.name===name),record=matches[0];
    if(matches.length!==1){error('missing-member',`${name}: missing or ambiguous member`);continue;}
    const off=offBundleMember(record,records);
    if(off){
      const code='off-skill';
      const hint='Run pitbox activate '+off.manifest.name+' to review turning it on, then preview the export again.';
      warnings.push({type:code,code,skill:name,message:code+': '+name+' is excluded from export because '+off.manifest.name+' is Off. '+hint,hint});
      continue;
    }
    const bundleRecords=records.filter(other=>other===record||inside(record.dir,other.dir));
    const auditErrors=bundleRecords.flatMap(other=>publishAudit(root,other,{byName}).errors.map(message=>auditMessage(other,message)).filter(Boolean).map(message=>`${other.manifest?.name}: ${message}`));
    for(const message of auditErrors)error('publish-blocked',message);
    if(auditErrors.length){plan.push({type:'blocked',target:name,detail:'Publication audit failed'});continue;}
    for(const other of bundleRecords)if(visibility==='public'&&clearable.has(other.manifest.name)){shareable.push(other.manifest.name);plan.push({type:'mark-shareable',target:other.manifest.name,detail:'publication: eligible'});}
    const provenance=record.manifest.provenance_meta||{},external=externalSource(record),copied=!external||copyExternal;
    const member={name,source:external?'external':'own',copied,sha256:record.contentSha256||bundleHash(record.dir)};
    if(external){
      Object.assign(member,{origin_url:provenance.origin_url,origin_ref:provenance.origin_ref});
      // Ingest records local folders as layer external; name the way out for a Skill the user owns.
      const local=!provenance.origin||provenance.origin==='directory';
      try{validatePackReference(member);}catch(e){error('invalid-reference',e.message+(local?`. If you own this Skill, review it, then run pitbox provenance set ${name} --layer internal --handle <public-handle> --json`:''));continue;}
    }
    plan.push({type:copied?'copy':'reference',target:name,detail:external?`${member.origin_url} at ${member.origin_ref}`:'Full audited bundle'});
    if(copied){
      const nestedExternal=bundleRecords.filter(other=>other!==record&&externalSource(other));
      let blocked=false;
      for(const nested of nestedExternal){
        const nestedName=nested.manifest.name,p=nested.manifest.provenance_meta;
        if(!copyExternal){error('nested-external',`${name}: nested external Skill ${nestedName} cannot be separated; use --copy-external with its LICENSE`);blocked=true;continue;}
        try{validatePackReference({name:nestedName,...p});}catch(e){error('invalid-reference',e.message);blocked=true;}
        if(!fs.readdirSync(nested.dir).some(file=>/^LICENSE(?:\.[a-z0-9]+)?$/i.test(file)&&fs.lstatSync(path.join(nested.dir,file)).isFile())){error('license-required',`${nestedName}: --copy-external requires a root LICENSE file`);blocked=true;}
      }
      if(blocked)continue;
      if(nestedExternal.length)member.bundled_external=nestedExternal.map(other=>({name:other.manifest.name,origin_url:other.manifest.provenance_meta.origin_url,origin_ref:other.manifest.provenance_meta.origin_ref}));
    }
    members.push(member);
    if(!copied)continue;
    const tree=skillFiles(root,name);
    if(tree.data.truncated||tree.data.files.some(file=>file.kind!=='file')){error('unsafe-bundle',`${name}: linked, unsafe or incomplete bundle`);continue;}
    if(external&&!tree.data.files.some(file=>/^LICENSE(?:\.[a-z0-9]+)?$/i.test(file.path))){error('license-required',`${name}: --copy-external requires a root LICENSE file`);continue;}
    const bundleFiles=new Map();
    for(const file of tree.data.files){
      if(path.posix.basename(file.path)==='skill.yaml')continue;
      if(file.size>1024*1024||(bytesTotal+=file.size)>32*1024*1024){error('unsafe-bundle',`${name}: export exceeds 1 MiB per file or 32 MiB total`);break;}
      const abs=path.join(record.dir,file.path),stat=fs.lstatSync(abs);
      if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1)throw new Error(`${name}: bundle changed during export`);
      const bytes=lfBytes(fs.readFileSync(abs));
      bundleFiles.set(file.path,bytes);files.set(`skills/${name}/${file.path}`,bytes);
    }
    // Inspect the exact copied bytes, rather than a separate read of the source tree.
    member.bytes_sha256=hashFileEntries(bundleFiles);
    const scan=scanSkillFiles(bundleFiles);
    for(const finding of scan.findings)warnings.push({type:'scan-finding',message:`${name}: ${finding.severity} ${finding.rule} ${finding.file}:${finding.line}`,skill:name,...finding});
    if(scan.summary.high&&!allowFindings)error('scan-high',`${name}: ${countOf(scan.summary.high,'High finding')}; review or supply --allow-findings <reason>`);
    if(scan.summary.high&&allowFindings)member.scan_override={rules:[...new Set(scan.findings.filter(f=>f.severity==='high').map(f=>f.rule))].sort(),reason:allowFindings};
    if(scan.findings.some(finding=>finding.rule==='unscanned'))error('unsafe-bundle',`${name}: the scanner could not inspect the full bundle`);
  }
  // A Pack of only references is valid: pitbox add <repo> installs them from their Sources.
  if(!errors.length&&!members.length)error('no-copied-skills','The Pack has no exportable Skills; add at least one Skill to the Pack.');
  if(!repo)warnings.push({type:'no-repository',message:'Supply --repo <owner>/<name> before applying; install commands require the destination repository.'});
  if(license){
    const stat=fs.lstatSync(license);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>1024*1024)throw new Error('--license must be a plain file no larger than 1 MiB');
    files.set('LICENSE',fs.readFileSync(license));
  // A Pack of only references ships none of your content, so it needs no Pack LICENSE.
  }else if(members.some(member=>member.copied))warnings.push({type:'no-license',message:'No Pack LICENSE supplied; recipients get no reuse rights for your own content. Use --license <file>.'});
  if(allowFindings)warnings.push({type:'scan-override',message:`High scan findings explicitly allowed: ${allowFindings}`});
  const description=pack.description||`Skills in ${pack.name}`;
  // text=auto: Git normalizes text only; binary assets keep their exact bytes.
  files.set('.gitattributes',Buffer.from('* text=auto eol=lf\n'));
  const copies=members.some(member=>member.copied);
  if(copies)files.set('.claude-plugin/marketplace.json',Buffer.from(JSON.stringify({name:pack.name,owner:{name:owner.trim()},description,plugins:[{name:pack.name,source:'.',description}]},null,2)+'\n'));
  files.set('skillpack.yaml',Buffer.from(YAML.stringify({schema_version:1,generator:'pitbox',name:pack.name,repository:repo??null,description:pack.description,members},{lineWidth:0})));
  const readme=[
    `# ${pack.name}`,'',...(pack.description?[plainText(pack.description),'']:[]),
    ...(repo?['## Install with Pitbox','','Installs every Skill, including external references from their Sources:','','```bash',`pitbox add ${repo}`,'```','',
      ...(copies?['## Install with the skills CLI','','```bash',`npx skills add ${repo}`,'```','','## Install in Claude Code','','From your terminal:','','```bash',`claude plugin marketplace add ${repo}`,`claude plugin install ${pack.name}@${pack.name}`,'```','','In a Claude Code session:','','```text',`/plugin marketplace add ${repo}`,`/plugin install ${pack.name}@${pack.name}`,'```']:[])]:['Repository pending: supply --repo when exporting.']),'',
    ...(copies?['Pitbox is not required by recipients.','']:['This Pack only references Skills from their Sources. Install them with Pitbox or with the commands below.','']),
    ...(members.length?['## Contents','']:[]),
    ...members.map(member=>`- ${plainText(member.name)}: ${member.copied?'included':'external reference'}${member.origin_url?` (${plainText(member.origin_url)}, commit ${member.origin_ref})`:''}`),
    ...members.flatMap(member=>(member.bundled_external||[]).map(nested=>`- ${nested.name}: included in ${member.name} (${nested.origin_url}, commit ${nested.origin_ref})`)),
    ...(members.some(member=>!member.copied)?['','## External references','']:[]),
    ...members.filter(member=>!member.copied).flatMap(member=>[`- ${member.name}: ${member.origin_url} (recorded commit: ${member.origin_ref}; the installer may use its current default branch).`,'','```bash',`npx skills add ${member.origin_url} --skill ${member.name}`,'```','']),'',
    ...(members.some(member=>!member.copied)?['External references are not included by the plugin or the skills installer. pitbox add resolves their pinned commits.','']:[]),
    ...(members.some(member=>member.copied&&(member.source==='external'||member.bundled_external?.length))?['Included third-party bundles retain their LICENSE files.','']:[]),
    'Generated from the workspace. Do not edit generated files; use pitbox pack export --check to detect drift.','',
    '[Made with Pitbox](https://github.com/elmokirk/pitbox).',''
  ].join('\n');
  files.set('README.md',Buffer.from(readme));
  // Scan every generated file, including manifests and prose supplied by the user.
  const generated=scanSkillFiles([...files].filter(([file])=>!file.startsWith('skills/')));
  for(const finding of generated.findings)warnings.push({type:'scan-finding',message:`Generated: ${finding.severity} ${finding.rule} ${finding.file}:${finding.line}`, ...finding});
  if(generated.summary.high)error('scan-high',`Generated files: ${countOf(generated.summary.high,'High finding')}; fix the generated input. High findings in generated files cannot be overridden`);
  if(generated.findings.some(f=>f.rule==='unscanned'))error('unsafe-bundle','Generated files could not be fully scanned');
  const terms=denyTerms??readDenyTerms(path.join(root,DEFAULT_DENY_TERMS_FILE));
  if(!terms.length)warnings.push({type:'no-deny-terms',message:'No local deny terms configured; personal names and handles were not checked.'});
  const scan=leakScan([...files].map(([rel,bytes])=>({rel,bytes})),{allowSkillPaths:true,denyTerms:terms});
  errors.push(...scan.errors);warnings.push(...scan.warnings);
  const plan_ref=sha256(JSON.stringify({name,owner,copyExternal,allowFindings:allowFindings||null,shareable,files:[...files].map(([name,bytes])=>[name,sha256(bytes)]),errors,warnings}));
  return {files,members,plan,errors,warnings,plan_ref,shareable};
}
// Per-member copy or reference decision with its reason, for previews (never written to the export).
export function memberModes(members){
  return members.map(({name,source,copied,origin_url})=>({name,mode:copied?'copied':'referenced',
    reason:source==='own'?'Own Skill: copied into the Pack':copied?'External Skill: copied with --copy-external and its LICENSE':`External Skill: installs from its Source ${origin_url}`}));
}
// Managed folders live outside every workspace: PITBOX_CACHE_DIR, XDG_CACHE_HOME/pitbox or ~/.cache/pitbox.
export function pitboxCacheDir(env=process.env){
  const dir=env.PITBOX_CACHE_DIR||path.join(env.XDG_CACHE_HOME||path.join(os.homedir(),'.cache'),'pitbox');
  if(!path.isAbsolute(dir))throw new Error('PITBOX_CACHE_DIR and XDG_CACHE_HOME must be absolute');
  return dir;
}
const inside=(parent,child)=>{const relative=path.relative(parent,child);return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);};
export function packExportTarget(root,out,{check=false,replace=false}={}){
  if(typeof out!=='string'||!out)throw new Error('--out <directory> is required');
  const target=path.resolve(out),parentPath=path.dirname(target);
  if(!fs.existsSync(parentPath))throw new Error(`Output parent does not exist: ${parentPath}`);
  const parent=fs.realpathSync(parentPath);
  if(parent!==path.dirname(target)||inside(fs.realpathSync(root),target))throw new Error('--out must be outside the workspace, with no linked ancestors');
  if(fs.existsSync(target)){
    const stat=fs.lstatSync(target);
    if(stat.isSymbolicLink()||!stat.isDirectory())throw new Error('--out must be a plain directory');
    if(!check&&!replace&&fs.readdirSync(target).length)throw new Error('--out must be empty or absent');
  }else if(check)throw new Error('--check requires an existing output directory');
  return target;
}
export function writePackExport(result,root,out,{replace=false}={}){
  if(result.errors.length)throw new Error('Export is blocked; review the plan');
  const target=packExportTarget(root,out,{replace}),temporary=fs.mkdtempSync(path.join(path.dirname(target),'.pitbox-pack-'));
  try{
    for(const [relative,bytes] of result.files){const dest=path.join(temporary,relative);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes);}
    packExportTarget(root,out,{replace});
    if(fs.existsSync(target))replace?removePath(target,{recursive:true}):fs.rmdirSync(target);
    fs.renameSync(temporary,target);
  }finally{if(fs.existsSync(temporary))removePath(temporary,{recursive:true,force:true});}
  return target;
}
export function checkPackExport(result,out){
  const actual=new Map();let visited=0;
  const walk=(dir,prefix='',depth=0)=>{
    if(depth>16)throw new Error('Output exceeds comparison depth limit');
    const entries=fs.readdirSync(dir,{withFileTypes:true});
    if(prefix&&!entries.length)actual.set(prefix,null);
    for(const entry of entries){
      if(++visited>52000)throw new Error('Output exceeds comparison entry limit');
      if(!prefix&&entry.name!=='skills')continue;
      const relative=prefix+entry.name,abs=path.join(dir,entry.name);
      if(entry.isDirectory())walk(abs,relative+'/',depth+1);
      else actual.set(relative,entry.isFile()&&fs.lstatSync(abs).size<=1024*1024?fs.readFileSync(abs):null);
    }
  };
  walk(out);
  for(const relative of result.files.keys()){
    if(relative.startsWith('skills/'))continue;
    const segments=relative.split('/');let abs=out,safe=true;
    for(const segment of segments){abs=path.join(abs,segment);const stat=fs.lstatSync(abs,{throwIfNoEntry:false});if(!stat||stat.isSymbolicLink()){safe=false;break;}}
    const stat=safe?fs.lstatSync(abs):null;
    actual.set(relative,stat?.isFile()&&stat.size<=1024*1024?fs.readFileSync(abs):null);
  }
  return [...new Set([...result.files.keys(),...actual.keys()])].filter(name=>!actual.get(name)||!result.files.has(name)||!lfBytes(result.files.get(name)).equals(lfBytes(actual.get(name)))).sort();
}
