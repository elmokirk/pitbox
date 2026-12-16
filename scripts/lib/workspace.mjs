import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {atomicWriteFile,withWorkspaceRead} from './concurrency.mjs';
import {recordWrite} from './history.mjs';
import {sha256,textSha256,lfBytes,lfContent,readBoundedFile,walkFiles,hashTree} from './hashing.mjs';
import {skipNonInstalledEntry} from './copy-set.mjs';
import {upgradeManifest} from './legacy-manifest.mjs';

export {sha256};
export const CATEGORIES=['pm','meta','business','knowledge','engineering','creative','productivity','misc'];
export const LIFECYCLES=['active','inbox','deprecated'];
export const PUBLICATIONS=['private','eligible','published'];
export const FINGERPRINT_VERSION=4;

const LEGACY_LIFECYCLE=['in','progress'].join('-');
const SEMVER=/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const KEBAB_NAME=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const YAML_OPTIONS={sortMapEntries:true,lineWidth:0};
export const PRIVACY_FLAGS=['personal_context','personal_workflow','personal_dependencies'];
export const REQUIRED_MANIFEST_FIELDS=[
  'schema_version','name','version','author','category','bundle','lifecycle','publication',
  'artifact_type','runtime_scope','privacy','customization','dependencies','targets'
];
// Metadata keys mirrored from skill.yaml (or timestamps) that must not count as behavior changes.
const VOLATILE_METADATA=['author','version','pitbox_schema_version','pitbox_created_at','pitbox_updated_at'];
const LEGACY_METADATA=['schema_version','created_at','updated_at'];
const DATE_ONLY=/^\d{4}-\d{2}-\d{2}$/;

// Legacy keys are migrated only by an explicit `metadata-sync` and only when their value equals what
// Pitbox itself wrote: the manifest schema, the import date, the last recorded change date.
// Imports, edits and updates never remove unprefixed keys; any other value is author data.
export function legacyMetadataKeys(metadata,manifest){
  const value=key=>metadata[key]==null?'':String(metadata[key]);
  const provenance=manifest?.provenance_meta||{};
  const pitboxWrote={
    schema_version:()=>!manifest||value('schema_version')===String(manifest.schema_version),
    created_at:()=>DATE_ONLY.test(value('created_at'))&&(!manifest||value('created_at')===provenance.ingested_at?.slice(0,10)),
    updated_at:()=>DATE_ONLY.test(value('updated_at'))&&(!manifest||value('updated_at')===(provenance.updated_at||provenance.ingested_at)?.slice(0,10))
  };
  return LEGACY_METADATA.filter(key=>Object.hasOwn(metadata??{},key)&&pitboxWrote[key]());
}

// The installed package folder: product assets (scripts, templates, bridges, defaults) resolve from here, workspace data from root.
export const PACKAGE_DIR=fileURLToPath(new URL('../../',import.meta.url));

// Package defaults: harnesses ship read-only with the package; a workspace copy takes precedence.
export function registryFile(root,name){
  const own=path.join(root,'registry',`${name}.yaml`);
  return fs.existsSync(own)?own:path.join(PACKAGE_DIR,'registry',`${name}.yaml`);
}

export function readYaml(file){
  return YAML.parse(fs.readFileSync(file,'utf8'));
}

export function writeYaml(file,value){
  atomicWriteFile(file,YAML.stringify(value,YAML_OPTIONS));
}

function rel(root,target){
  return path.relative(root,target).replaceAll(path.sep,'/');
}

export function validateSkillDescription(frontmatter,file='SKILL.md'){
  if(typeof frontmatter.description!=='string'||!frontmatter.description.trim())throw Object.assign(new Error(file+' description must be a non-empty string'),{code:'invalid-frontmatter'});
}

// Agent Skills spec limits that agents enforce when they load a Skill (agentskills.io/specification).
export function specWarnings(frontmatter,file='SKILL.md'){
  const warnings=[];
  if(typeof frontmatter.name==='string'&&frontmatter.name.length>64)warnings.push(`${file} name has ${frontmatter.name.length} characters; the Agent Skills specification allows at most 64`);
  if(typeof frontmatter.description==='string'&&frontmatter.description.length>1024)warnings.push(`${file} description has ${frontmatter.description.length} characters; the Agent Skills specification allows at most 1024`);
  const metadata=frontmatter.metadata;
  if(metadata!==undefined&&(metadata===null||typeof metadata!=='object'||Array.isArray(metadata)))warnings.push(`${file} metadata must be a map of string keys to string values`);
  else if(metadata){
    // Values Pitbox manages are rewritten as strings by the next mirror write (pitbox metadata-sync).
    const managed=[...VOLATILE_METADATA,...legacyMetadataKeys(metadata)];
    const keys=Object.keys(metadata).filter(key=>typeof metadata[key]!=='string'&&!managed.includes(key));
    if(keys.length)warnings.push(`${file} metadata values must be strings (${keys.join(', ')}); quote them in SKILL.md`);
  }
  return warnings;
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

// Agent Skills spec: metadata maps string keys to string values. Quote values that a YAML 1.1
// reader (PyYAML and friends) would turn into a number, date, boolean or null.
const YAML11_AMBIGUOUS=/^(?:[-+.]?\d|(?:y|yes|n|no|true|false|on|off|null|~)$)/i;
// Pitbox-managed metadata keys become strings; author keys keep their value and only gain quotes.
export function quoteMetadata(doc){
  const metadata=doc.get('metadata',true);
  if(YAML.isMap(metadata))for(const {key,value} of metadata.items){
    if(!YAML.isScalar(value))continue;
    if(VOLATILE_METADATA.includes(YAML.isScalar(key)?key.value:key)&&value.value!=null&&typeof value.value!=='string')value.value=String(value.value);
    if(typeof value.value==='string'&&YAML11_AMBIGUOUS.test(value.value))value.type='QUOTE_DOUBLE';
  }
  return doc;
}
export function frontmatterText(frontmatter,manifest,options){
  const doc=new YAML.Document(frontmatter);
  return '---\n'+(manifest?mirrorMetadata(doc,manifest,options):quoteMetadata(doc)).toString({lineWidth:0})+'---\n';
}

export function mirrorMetadata(doc,manifest,{migrate=false}={}){
  const metadata=doc.get('metadata',true);
  const current=YAML.isMap(metadata)?metadata.toJSON():{};
  if(!YAML.isMap(metadata))doc.set('metadata',doc.createNode({}));
  const legacy=migrate?legacyMetadataKeys(current,manifest):[];
  const provenance=manifest.provenance_meta||{};
  const created=current.pitbox_created_at||(legacy.includes('created_at')?current.created_at:provenance.ingested_at?.slice(0,10));
  const updated=(provenance.updated_at||provenance.ingested_at)?.slice(0,10)||current.pitbox_updated_at||
    (legacy.includes('updated_at')?current.updated_at:undefined);
  for(const key of legacy)doc.deleteIn(['metadata',key]);
  for(const [key,value] of Object.entries({author:manifest.author,version:manifest.version,
    pitbox_schema_version:manifest.schema_version,pitbox_created_at:created,pitbox_updated_at:updated})){
    if(value!=null)doc.setIn(['metadata',key],doc.createNode(String(value)));
  }
  return quoteMetadata(doc);
}

export function stripMirroredMetadata(frontmatter){
  if(!frontmatter.metadata)return;
  for(const key of [...VOLATILE_METADATA,...LEGACY_METADATA])delete frontmatter.metadata[key];
  if(!Object.keys(frontmatter.metadata).length)delete frontmatter.metadata;
}

export function normalizedSkill(text){
  const parsed=parseSkill(text);
  if(!parsed)return String(text);
  const frontmatter=structuredClone(parsed.frontmatter);
  stripMirroredMetadata(frontmatter);
  return YAML.stringify(stable(frontmatter),YAML_OPTIONS)+'\n'+parsed.body;
}

export function bundleHash(dir,{raw=false}={}){
  return hashTree(dir,{skip:skipNonInstalledEntry,content:raw?undefined:lfContent});
}

const isSkillMarkdown=relative=>/(^|\/)SKILL\.md$/.test(relative);

function normalizeSkillBytes(_relative,bytes,normalizedSkills){
  const text=bytes.toString('utf8');
  if(normalizedSkills?.has(text))return normalizedSkills.get(text);
  const normalized=Buffer.from(normalizedSkill(text));
  if(normalizedSkills&&normalizedSkills.size<2048&&text.length<=16384)normalizedSkills.set(text,normalized);
  return normalized;
}

export function normalizedBundleHash(dir,{skillText,normalizedSkills,skip}={}){
  const normalize=(relative,raw)=>normalizeSkillBytes(relative,lfBytes(raw),normalizedSkills);
  // Audit has already read the root SKILL.md. Reuse only those bytes; every
  // bundled file is still read and hashed, even across byte-identical copies.
  const skillFile=path.join(dir,'SKILL.md');
  const readFile=file=>skillText!==undefined&&file===skillFile?Buffer.from(skillText):fs.readFileSync(file);
  return hashTree(dir,{readFile,skip:entry=>skipNonInstalledEntry(entry)||skip?.(entry),
    contentFor:relative=>isSkillMarkdown(relative)?normalize:lfContent});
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
  let manifest=null,skillBytes,skillText='',loadError=null,manifestError=null,legacyManifest=false;
  try{
    if(fs.existsSync(manifestPath)){
      manifestText=readBoundedFile(manifestPath,'utf8',root);
      try{
        const parsed=YAML.parse(manifestText);
        manifest=upgradeManifest(parsed);
        legacyManifest=manifest!==parsed;
      }catch(error){manifestError=`${rel(root,dir)}: invalid skill.yaml: ${error.message.split('\n')[0]}`;}
    }
    if(fs.existsSync(skillPath)){
      skillBytes=readBoundedFile(skillPath,null,root);
      skillText=skillBytes.toString('utf8');
    }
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
    ...(legacyManifest?{legacyManifest}:{}),
    skillText,
    ...(loadError?{invalid:true,loadError}:{}),
    manifestSha256:textSha256(manifestText),
    skillSha256:textSha256(skillText)
  };
  if(manifest&&skillText&&withBundleHashes){
    const [content,behavior]=hashTree(dir,{
      skip:skipNonInstalledEntry,content:lfContent,
      readFile:file=>file===skillPath?skillBytes:fs.readFileSync(file),
      additionalContentFor:relative=>isSkillMarkdown(relative)?normalizeSkillBytes:undefined
    });
    record.contentSha256=content;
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
  warnings.push(...specWarnings(frontmatter,tag+'/SKILL.md'));
  if(frontmatter.name!==manifest.name)errors.push(`${tag}: name mirror mismatch`);
  if(frontmatter.metadata?.author!==manifest.author)errors.push(`${tag}: author mirror mismatch`);
  if(String(frontmatter.metadata?.version??'')!==String(manifest.version))errors.push(`${tag}: version mirror mismatch`);
  const metadata=frontmatter.metadata;
  if(legacyMetadataKeys(metadata,manifest).length){
    warnings.push(`${tag}: legacy Pitbox metadata keys. Preview with \`pitbox metadata-sync ${manifest.name} --json\`.`);
  }
  if((Object.hasOwn(metadata??{},'pitbox_schema_version')||!Object.hasOwn(metadata??{},'schema_version'))&&
    Number(metadata?.pitbox_schema_version)!==Number(manifest.schema_version))errors.push(`${tag}: schema mirror mismatch`);
}

function checkIdentity(record,context){
  const {errors,names}=context;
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
  const bundle=manifest.bundle;
  if(bundle!=null&&!KEBAB_NAME.test(String(bundle)))errors.push(`${tag}: invalid bundle ${bundle}`);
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

// The cross-Skill checks of validateWorkspace (duplicate names, required dependencies, cycles) over rows of
// {relDir, manifest}: the incremental history check reads unchanged Skills as rows without checking them out.
export function relationErrors(rows){
  const errors=[],names=new Map();
  for(const row of rows){
    if(names.has(row.manifest.name))errors.push(`${row.relDir}: duplicate ${row.manifest.name}`);
    names.set(row.manifest.name,row);
  }
  checkRelations(rows,names,errors,true);
  return [...new Set(errors)];
}

function checkNestedMembers(root,valid,warnings){
  for(const record of valid){
    const parts=record.relDir.split('/');
    if(parts.length<6||!/^skills\/(active|inbox|deprecated)\//.test(record.relDir))continue;
    const bundleDir=path.join(root,parts[0],parts[1],parts[2],parts[3]);
    if(!fs.existsSync(path.join(bundleDir,'SKILL.md'))||!fs.existsSync(path.join(bundleDir,'skill.yaml'))){
      const bundle=path.relative(root,bundleDir).replaceAll(path.sep,'/');
      warnings.push(
        `${record.relDir}: nested Bundle member without bundle root at ${bundle} `
        +'(Bundle membership not enforced; run bundle-root generation or move to flat layout)'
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
  const harnesses=readRegistryFile(root,'harnesses','harnesses',errors);
  const context={errors,warnings,harnesses,names:new Map()};
  for(const record of records)validateRecord(record,context);
  const valid=records.filter(record=>record.manifest?.name&&!record.invalid);
  const byName=new Map(valid.map(record=>[record.manifest.name,record]));
  checkRelations(valid,byName,errors,checkDependencies);
  checkNestedMembers(root,valid,warnings);
  if(enforceBaseline)checkBaseline(root,valid,errors);
  return {errors:[...new Set(errors)],warnings:[...new Set(warnings)],records,byName,harnesses};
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
    bundle:manifest.bundle,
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

// A registry projection written before 0.1.1 has no bundle key on its Skill rows.
export const OLDER_REGISTRY_HINT='registry/skills.yaml and REPO_MAP.md were written by Pitbox 0.1.0. '
  +'Run pitbox registry build --yes once to refresh them.';
export function olderRegistryFormat(root){
  try{
    const skills=readYaml(path.join(root,'registry','skills.yaml'))?.skills;
    return Array.isArray(skills)&&skills.some(skill=>skill&&typeof skill==='object'&&!Object.hasOwn(skill,'bundle'));
  }catch{return false;}
}

export function registryText(root,records){
  return YAML.stringify(registryObject(root,records),YAML_OPTIONS);
}

export function repoMapText(root,records){
  validatedOrThrow(root,records);
  let text='# Repository Map\n\n> GENERATED. DO NOT EDIT.\n\n## Skills\n\n';
  text+='| Skill | Category | Bundle | Publication | Version | Path |\n';
  text+='| --- | --- | --- | --- | --- | --- |\n';
  for(const record of namedRecords(records)){
    const manifest=record.manifest;
    text+=`| ${manifest.name} | ${manifest.category} | ${manifest.bundle??'-'} | ${manifest.publication} | ${manifest.version} | \`${record.relDir}\` |\n`;
  }
  return text;
}

export function syncMirrors(record,options){
  const parsed=parseSkill(record.skillText,{file:`${record.relDir}/SKILL.md`});
  parsed.frontmatter.name=record.manifest.name;
  const next=frontmatterText(parsed.frontmatter,record.manifest,options)+parsed.body;
  if(next===record.skillText)return;
  fs.writeFileSync(record.skillPath,next,'utf8');
  // The history commit holds what this run wrote (plan 0.1.1 A2).
  recordWrite(null,record.skillPath,'write');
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
