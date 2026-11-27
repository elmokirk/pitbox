import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {withWorkspaceRead} from './concurrency.mjs';
import {sha256,textSha256,lfBytes,lfContent,readBoundedFile,walkFiles,hashTree} from './hashing.mjs';

export {sha256};
export const CATEGORIES=['pm','meta','business','knowledge','engineering','creative','productivity','misc'];
export const LIFECYCLES=['active','inbox','deprecated'];
export const PUBLICATIONS=['private','eligible','published'];
export const FINGERPRINT_VERSION=4;

const LEGACY_LIFECYCLE=['in','progress'].join('-');
const SEMVER=/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const KEBAB_NAME=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const YAML_OPTIONS={sortMapEntries:true,lineWidth:0};
const PRIVACY_FLAGS=['personal_context','personal_workflow','personal_dependencies'];
export const REQUIRED_MANIFEST_FIELDS=[
  'schema_version','name','version','author','category','library','lifecycle','publication',
  'artifact_type','runtime_scope','privacy','customization','dependencies','targets'
];
// Metadata keys mirrored from skill.yaml (or timestamps) that must not count as behavior changes.
const VOLATILE_METADATA=['author','version','schema_version','created_at','updated_at'];

// The installed package folder: product assets (scripts, templates, bridges, defaults) resolve from here, workspace data from root.
export const PACKAGE_DIR=fileURLToPath(new URL('../../',import.meta.url));

// Package defaults: harnesses/libraries ship read-only with the package; a workspace copy takes precedence.
export function registryFile(root,name){
  const own=path.join(root,'registry',`${name}.yaml`);
  return fs.existsSync(own)?own:path.join(PACKAGE_DIR,'registry',`${name}.yaml`);
}

export function readYaml(file){
  return YAML.parse(fs.readFileSync(file,'utf8'));
}

export function writeYaml(file,value){
  fs.writeFileSync(file,YAML.stringify(value,YAML_OPTIONS),'utf8');
}

function rel(root,target){
  return path.relative(root,target).replaceAll(path.sep,'/');
}

export function validateSkillDescription(frontmatter,file='SKILL.md'){
  if(typeof frontmatter.description!=='string'||!frontmatter.description.trim())throw Object.assign(new Error(file+' description must be a non-empty string'),{code:'invalid-frontmatter'});
}

export function parseSkill(text,{file}={}){
  const normalized=String(text).replace(/^\uFEFF/,'').replaceAll('\r\n','\n');
  try{
    if(!normalized.startsWith('---\n'))throw new Error('missing opening --- delimiter');
    const end=normalized.indexOf('\n---\n',4);
    if(end<0)throw new Error('missing closing --- delimiter');
    // Include the opening line as a comment so YAML locations match SKILL.md.
    const frontmatter=YAML.parse('# frontmatter\n'+normalized.slice(4,end))??{};
    if(typeof frontmatter!=='object'||Array.isArray(frontmatter))throw new Error('expected a YAML mapping');
    return {frontmatter,body:normalized.slice(end+5)};
  }catch(error){
    if(file)throw Object.assign(new Error(`${file}: invalid SKILL.md frontmatter: ${error.message}`),{code:'invalid-frontmatter'});
    return null;
  }
}

function stable(value){
  if(Array.isArray(value))return value.map(stable);
  if(value&&typeof value==='object'){
    return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));
  }
  return value;
}

export function normalizedSkill(text){
  const parsed=parseSkill(text);
  if(!parsed)return String(text);
  const frontmatter=structuredClone(parsed.frontmatter);
  if(frontmatter.metadata){
    for(const key of VOLATILE_METADATA)delete frontmatter.metadata[key];
    if(!Object.keys(frontmatter.metadata).length)delete frontmatter.metadata;
  }
  return YAML.stringify(stable(frontmatter),YAML_OPTIONS)+'\n'+parsed.body;
}

function hashable(relative,file){
  const name=path.basename(file);
  return name!=='skill.yaml'&&name!=='.gitkeep'&&!name.endsWith('.pyc')&&!path.basename(path.dirname(file)).startsWith('__pycache__');
}

export function bundleHash(dir,{raw=false}={}){
  return hashTree(dir,{include:hashable,content:raw?undefined:lfContent});
}

export function normalizedBundleHash(dir,{skillText,normalizedSkills,skip}={}){
  const normalize=(relative,raw)=>{
    const text=lfBytes(raw).toString('utf8');
    if(normalizedSkills?.has(text))return normalizedSkills.get(text);
    const bytes=Buffer.from(normalizedSkill(text));
    if(normalizedSkills&&normalizedSkills.size<2048&&text.length<=16384)normalizedSkills.set(text,bytes);
    return bytes;
  };
  // Audit has already read the root SKILL.md. Reuse only those bytes; every
  // bundled file is still read and hashed, even across byte-identical copies.
  const skillFile=path.join(dir,'SKILL.md');
  const readFile=file=>skillText!==undefined&&file===skillFile?Buffer.from(skillText):fs.readFileSync(file);
  return hashTree(dir,{include:hashable,readFile,skip,contentFor:relative=>/(^|\/)SKILL\.md$/.test(relative)?normalize:lfContent});
}

function behaviorContract(manifest){
  return stable({
    name:manifest.name,
    artifact_type:manifest.artifact_type,
    runtime_scope:manifest.runtime_scope,
    module:manifest.module??null,
    dependencies:manifest.dependencies||[],
    targets:manifest.targets||[],
    customization:manifest.customization||{supported:false}
  });
}

export function scanSkillDirs(root){
  const directories=new Set();
  for(const lifecycle of LIFECYCLES){
    const base=path.join(root,'skills',lifecycle);
    walkFiles(base,(file,entry)=>{
      if(entry.isFile()&&['skill.yaml','SKILL.md'].includes(path.basename(file)))directories.add(path.dirname(file));
    });
  }
  return [...directories].sort();
}

export function recordForDir(root,dir,{withBundleHashes=true}={}){
  const manifestPath=path.join(dir,'skill.yaml');
  const skillPath=path.join(dir,'SKILL.md');
  let manifestText='';
  let manifest=null,skillText='',loadError=null,manifestError=null;
  try{
    if(fs.existsSync(manifestPath)){
      manifestText=readBoundedFile(manifestPath,'utf8',root);
      try{
        manifest=YAML.parse(manifestText);
      }catch(error){manifestError=`${rel(root,dir)}: invalid skill.yaml: ${error.message.split('\n')[0]}`;}
    }
    skillText=fs.existsSync(skillPath)?readBoundedFile(skillPath,'utf8',root):'';
  }catch(error){
    if(error.code!=='scan-limit')throw error;
    loadError={code:error.code,message:error.message};
  }
  const record={
    dir,
    relDir:rel(root,dir),
    manifestPath,
    skillPath,
    manifestText,
    manifest,
    ...(manifestError?{manifestError}:{}),
    skillText,
    ...(loadError?{invalid:true,loadError}:{}),
    manifestSha256:textSha256(manifestText),
    skillSha256:textSha256(skillText)
  };
  if(manifest&&skillText&&withBundleHashes){
    record.contentSha256=bundleHash(dir);
    const behavior=normalizedBundleHash(dir);
    record.behaviorSha256=sha256(`${FINGERPRINT_VERSION}\0${behavior}\0${JSON.stringify(behaviorContract(manifest))}`);
  }
  return record;
}

export function loadWorkspace(root,options){
  return withWorkspaceRead(root,()=>readWorkspace(root,options));
}

function readWorkspace(root,options){
  const legacyRoot='skills/'+LEGACY_LIFECYCLE;
  const legacyRaw=legacyRoot+'/inbox';
  const oldPaths=[legacyRoot,legacyRaw].filter(file=>fs.existsSync(path.join(root,file)));
  if(oldPaths.length)throw Object.assign(new Error('Legacy workspace paths found: '+oldPaths.join(', ')),{
    code:'legacy-layout',
    hint:(oldPaths.includes(legacyRaw)?'Move raw drops from '+legacyRaw+' to ingest/raw first. ':'')
      +'Move governed Skills to skills/inbox, set their lifecycle to inbox in skill.yaml, and remove the empty '+legacyRoot+' tree. Then run pitbox validate.'
  });

  const dirs=scanSkillDirs(root);
  const legacyManifests=new Set();
  const checkLifecycle=(file,manifest)=>{
    if(manifest?.lifecycle===LEGACY_LIFECYCLE)legacyManifests.add(rel(root,file));
  };
  const selected=options?.names?dirs.filter(dir=>{
    const file=path.join(dir,'skill.yaml');
    let manifest;
    try{manifest=YAML.parse(readBoundedFile(file,'utf8',root));}catch{return options.names.includes(path.basename(dir));}
    checkLifecycle(file,manifest);
    return options.names.includes(path.basename(dir))||options.names.includes(manifest?.name);
  }):dirs;
  const records=selected.map(dir=>recordForDir(root,dir,options));
  for(const {manifestPath,manifest} of records)checkLifecycle(manifestPath,manifest);
  if(legacyManifests.size)throw Object.assign(new Error('Legacy lifecycle in: '+[...legacyManifests].join(', ')),{
    code:'legacy-layout',
    hint:'For each listed skill.yaml, move Skills awaiting review or previously switched off to skills/inbox and set lifecycle to inbox. For other Skills, set lifecycle to match their folder. Then run pitbox validate.'
  });
  if(options?.names){
    const validation=validateWorkspace(root,records,{enforceBaseline:false,checkDependencies:false});
    if(validation.errors.length)throw new Error(`Invalid workspace Skill "${options.names.join(', ')}": ${validation.errors.join('; ')}. Repair the selected Skill metadata, then run pitbox validate and retry Compare.`);
  }
  return records;
}

function baseline(root){
  try{
    const registry=readYaml(path.join(root,'registry','skills.yaml'));
    return new Map((registry.skills||[]).map(skill=>[skill.name,skill]));
  }catch{
    return new Map();
  }
}

function cycles(records){
  const manifests=new Map(records.filter(r=>r.manifest?.name).map(r=>[r.manifest.name,r.manifest]));
  const state=new Map();
  const stack=[];
  const found=[];
  function visit(name){
    const status=state.get(name)||0;
    if(status===1){
      found.push([...stack.slice(stack.indexOf(name)),name]);
      return;
    }
    if(status===2)return;
    state.set(name,1);
    stack.push(name);
    for(const dependency of manifests.get(name)?.dependencies||[]){
      if(dependency?.skill&&!dependency.optional&&manifests.has(dependency.skill))visit(dependency.skill);
    }
    stack.pop();
    state.set(name,2);
  }
  for(const name of manifests.keys())visit(name);
  return found;
}

function readRegistryFile(root,file,key,errors){
  try{
    return readYaml(registryFile(root,file))[key]||{};
  }catch(error){
    errors.push(`${file} unreadable: ${error.message}`);
    return {};
  }
}

function checkMirrors(record,errors,warnings){
  const manifest=record.manifest;
  const tag=record.relDir;
  if(!fs.existsSync(record.skillPath)){
    errors.push(`${tag}: missing SKILL.md`);
    return;
  }
  let frontmatter;
  try{frontmatter=parseSkill(record.skillText,{file:`${tag}/SKILL.md`}).frontmatter;}
  catch(error){
    errors.push(error.message);
    return;
  }
  try{validateSkillDescription(frontmatter,tag+'/SKILL.md');}catch(error){warnings.push(error.message);}
  if(frontmatter.name!==manifest.name)errors.push(`${tag}: name mirror mismatch`);
  if(frontmatter.metadata?.author!==manifest.author)errors.push(`${tag}: author mirror mismatch`);
  if(String(frontmatter.metadata?.version??'')!==String(manifest.version))errors.push(`${tag}: version mirror mismatch`);
  if(Number(frontmatter.metadata?.schema_version)!==Number(manifest.schema_version))errors.push(`${tag}: schema mirror mismatch`);
}

function checkIdentity(record,context){
  const {errors,libs,names}=context;
  const manifest=record.manifest;
  const tag=record.relDir;
  for(const field of REQUIRED_MANIFEST_FIELDS){
    if(!(field in manifest))errors.push(`${tag}: missing ${field}`);
  }
  if(manifest.name){
    if(names.has(manifest.name))errors.push(`${tag}: duplicate ${manifest.name}`);
    names.set(manifest.name,tag);
    if(!KEBAB_NAME.test(manifest.name))errors.push(`${tag}: invalid name`);
  }
  if(!SEMVER.test(String(manifest.version||'')))errors.push(`${tag}: invalid SemVer`);
  if(manifest.schema_version!==1)errors.push(`${tag}: unsupported schema_version`);
  if(!CATEGORIES.includes(manifest.category))errors.push(`${tag}: invalid category`);
  const library=manifest.library;
  if(library!=null&&!libs[library]&&!String(library).endsWith('-library'))errors.push(`${tag}: invalid library ${library}`);
  if(!LIFECYCLES.includes(manifest.lifecycle))errors.push(`${tag}: invalid lifecycle`);
  if(manifest.enabled!==undefined&&typeof manifest.enabled!=='boolean')errors.push(`${tag}: enabled must be a boolean`);
  if(!PUBLICATIONS.includes(manifest.publication))errors.push(`${tag}: invalid publication`);
  if(manifest.publication==='published'&&!manifest.repository)errors.push(`${tag}: published requires repository`);
}

function checkContracts(record,errors){
  const manifest=record.manifest;
  const tag=record.relDir;
  const privacy=manifest.privacy||{};
  for(const flag of PRIVACY_FLAGS){
    if(typeof privacy[flag]!=='boolean')errors.push(`${tag}: privacy.${flag} must be boolean`);
  }
  const customization=manifest.customization||{};
  if(typeof customization.supported!=='boolean')errors.push(`${tag}: customization.supported must be boolean`);
  if(customization.supported&&(!customization.setup_command||!Number.isInteger(customization.schema_version))){
    errors.push(`${tag}: customization contract incomplete`);
  }
}

function checkDependencyList(record,errors){
  const manifest=record.manifest;
  const tag=record.relDir;
  if(!Array.isArray(manifest.dependencies)){
    errors.push(`${tag}: dependencies must be array`);
    return;
  }
  const seen=new Set();
  for(const dependency of manifest.dependencies){
    if(!dependency?.skill){
      errors.push(`${tag}: dependency missing skill`);
      continue;
    }
    if(dependency.skill===manifest.name)errors.push(`${tag}: self dependency`);
    if(seen.has(dependency.skill))errors.push(`${tag}: duplicate dependency ${dependency.skill}`);
    seen.add(dependency.skill);
  }
}

function checkTargets(record,{errors,warnings,harnesses}){
  const tag=record.relDir;
  if(!Array.isArray(record.manifest.targets)){
    errors.push(`${tag}: targets must be array`);
    return;
  }
  for(const target of record.manifest.targets){
    if(!harnesses[target])warnings.push(`${tag}: undeclared target ${target}`);
  }
}

function validateRecord(record,context){
  const {errors}=context;
  if(record.loadError){errors.push(record.loadError.message);return;}
  if(record.manifestError){errors.push(record.manifestError);return;}
  if(!fs.existsSync(record.manifestPath)){
    errors.push(`${record.relDir}: missing skill.yaml`);
    return;
  }
  if(!record.manifest||typeof record.manifest!=='object'||Array.isArray(record.manifest)){
    errors.push(`${record.relDir}: invalid skill.yaml`);
    return;
  }
  checkMirrors(record,errors,context.warnings);
  checkIdentity(record,context);
  checkContracts(record,errors);
  checkDependencyList(record,errors);
  checkTargets(record,context);
}

function checkRelations(valid,byName,errors,checkDependencies){
  for(const record of valid){
    for(const dependency of checkDependencies&&Array.isArray(record.manifest.dependencies)?record.manifest.dependencies:[]){
      if(dependency?.skill&&!dependency.optional&&!byName.has(dependency.skill)){
        errors.push(`${record.relDir}: missing required dependency ${dependency.skill}`);
      }
    }
    const external=record.manifest.provenance?.external;
    if(external&&(!external.repository||!external.ref)){
      errors.push(`${record.relDir}: external provenance requires repository+ref`);
    }
  }
  for(const cycle of checkDependencies?cycles(valid):[])errors.push(`required dependency cycle: ${cycle.join(' -> ')}`);
}

function checkNestedMembers(root,valid,warnings){
  for(const record of valid){
    const parts=record.relDir.split('/');
    if(parts.length<6||!/^skills\/(active|inbox|deprecated)\//.test(record.relDir))continue;
    const bundleDir=path.join(root,parts[0],parts[1],parts[2],parts[3]);
    if(!fs.existsSync(path.join(bundleDir,'SKILL.md'))||!fs.existsSync(path.join(bundleDir,'skill.yaml'))){
      const bundle=path.relative(root,bundleDir).replaceAll(path.sep,'/');
      warnings.push(
        `${record.relDir}: nested library member without bundle root at ${bundle} `
        +'(library membership not enforced; run bundle-root generation or move to flat layout)'
      );
    }
  }
}

function checkBaseline(root,valid,errors){
  const previous=baseline(root);
  for(const record of valid){
    const old=previous.get(record.manifest.name);
    const sameVersion=String(old?.version)===String(record.manifest.version);
    if(old?.fingerprint_version===FINGERPRINT_VERSION&&old.behavior_sha256&&old.behavior_sha256!==record.behaviorSha256&&sameVersion){
      errors.push(`${record.relDir}: behavior changed without version bump (${record.manifest.version})`);
    }
  }
}

export function validateWorkspace(root,records=loadWorkspace(root),{enforceBaseline=true,checkDependencies=true}={}){
  const errors=[];
  const warnings=[];
  const libs=readRegistryFile(root,'libraries','libraries',errors);
  const harnesses=readRegistryFile(root,'harnesses','harnesses',errors);
  const context={errors,warnings,libs,harnesses,names:new Map()};
  for(const record of records)validateRecord(record,context);
  const valid=records.filter(record=>record.manifest?.name&&!record.invalid);
  const byName=new Map(valid.map(record=>[record.manifest.name,record]));
  checkRelations(valid,byName,errors,checkDependencies);
  checkNestedMembers(root,valid,warnings);
  if(enforceBaseline)checkBaseline(root,valid,errors);
  return {errors:[...new Set(errors)],warnings:[...new Set(warnings)],records,byName,libraries:libs,harnesses};
}

export function bundleManifestDigests(dir,records){
  return records.filter(record=>record.dir===dir||record.dir.startsWith(dir+path.sep))
    .map(record=>[record.relDir,sha256(record.manifestText)]);
}

export function offBundleMember(record,records){
  return records.find(other=>other.manifest?.enabled===false&&(
    other.dir===record.dir||other.dir.startsWith(record.dir+path.sep)||record.dir.startsWith(other.dir+path.sep)
  ));
}

export function portableActiveSkills(records){
  return records.filter(r=>{
    const manifest=r.manifest;
    return manifest?.lifecycle==='active'&&manifest.artifact_type==='skill'&&manifest.runtime_scope==='portable'&&!offBundleMember(r,records);
  });
}

export function libraryMembers(records,lib){
  return records.filter(r=>r.manifest?.lifecycle==='active'&&r.manifest.artifact_type==='skill'&&r.manifest.library===lib&&!offBundleMember(r,records));
}

function validatedOrThrow(root,records){
  const validation=validateWorkspace(root,records.filter(record=>!record.invalid),{enforceBaseline:false});
  if(validation.errors.length)throw new Error(validation.errors.join('\n'));
  return validation;
}

function namedRecords(records){
  return records.filter(r=>r.manifest?.name&&!r.invalid).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name));
}

function registryEntry(record){
  const manifest=record.manifest;
  return {
    name:manifest.name,
    version:manifest.version,
    schema_version:manifest.schema_version,
    author:manifest.author,
    category:manifest.category,
    library:manifest.library,
    lifecycle:manifest.lifecycle,
    publication:manifest.publication,
    repository:manifest.repository,
    artifact_type:manifest.artifact_type,
    runtime_scope:manifest.runtime_scope,
    privacy:manifest.privacy,
    customization:manifest.customization,
    dependencies:manifest.dependencies,
    targets:manifest.targets,
    path:record.relDir,
    fingerprint_version:FINGERPRINT_VERSION,
    manifest_sha256:record.manifestSha256,
    skill_sha256:record.skillSha256,
    content_sha256:record.contentSha256,
    behavior_sha256:record.behaviorSha256,
    ...(manifest.provenance?{provenance:manifest.provenance}:{})
  };
}

export function registryObject(root,records){
  validatedOrThrow(root,records);
  return {
    schema_version:1,
    generated_from:'skill.yaml',
    product:'pitbox', // workspace marker for the upward search (cli/core.mjs isWorkspace)
    skills:namedRecords(records).map(registryEntry)
  };
}

export function registryText(root,records){
  return YAML.stringify(registryObject(root,records),YAML_OPTIONS);
}

export function repoMapText(root,records){
  validatedOrThrow(root,records);
  let text='# Repository Map\n\n> GENERATED. DO NOT EDIT.\n\n## Skills\n\n';
  text+='| Skill | Category | Library | Publication | Version | Path |\n';
  text+='| --- | --- | --- | --- | --- | --- |\n';
  for(const record of namedRecords(records)){
    const manifest=record.manifest;
    text+=`| ${manifest.name} | ${manifest.category} | ${manifest.library??'-'} | ${manifest.publication} | ${manifest.version} | \`${record.relDir}\` |\n`;
  }
  return text;
}

export function syncMirrors(record){
  const parsed=parseSkill(record.skillText,{file:`${record.relDir}/SKILL.md`});
  parsed.frontmatter.name=record.manifest.name;
  const provenance=record.manifest.provenance_meta||{};
  const added=provenance.ingested_at?.slice(0,10);
  const updated=(provenance.updated_at||provenance.ingested_at)?.slice(0,10);
  parsed.frontmatter.metadata={
    ...(parsed.frontmatter.metadata||{}),
    author:record.manifest.author,
    version:String(record.manifest.version),
    schema_version:record.manifest.schema_version
  };
  if(!parsed.frontmatter.metadata.created_at&&added)parsed.frontmatter.metadata.created_at=added;
  if(updated&&String(parsed.frontmatter.metadata.updated_at||'').slice(0,10)!==updated)parsed.frontmatter.metadata.updated_at=updated;
  const next='---\n'+YAML.stringify(parsed.frontmatter,{lineWidth:0})+'---\n'+parsed.body;
  if(next!==record.skillText)fs.writeFileSync(record.skillPath,next,'utf8');
}

export function publishAudit(root,record,validation){
  const errors=[];
  const manifest=record.manifest;
  const provenance=manifest.provenance_meta||{};
  if(manifest.publication==='private')errors.push('publication is private');
  for(const flag of PRIVACY_FLAGS)if(manifest.privacy?.[flag])errors.push(flag);
  if(provenance.layer==='external'&&!provenance.origin_url)errors.push('external layer requires origin_url');
  if(provenance.layer==='internal'&&!provenance.author_handle)errors.push('internal layer requires author_handle');
  for(const dependency of manifest.dependencies||[]){
    if(dependency.optional)continue;
    const required=validation.byName.get(dependency.skill);
    if(!required)errors.push(`missing dependency ${dependency.skill}`);
    else if(required.manifest.publication==='private'||PRIVACY_FLAGS.some(flag=>required.manifest.privacy?.[flag])){
      errors.push(`dependency ${dependency.skill} is not publication-safe`);
    }
  }
  return {errors:[...new Set(errors)],warnings:['static audit does not prove semantic privacy']};
}
