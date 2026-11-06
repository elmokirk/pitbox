// Reviewed local edits preserve lifecycle and never install the changed bundle.
import {projectionPlan,refreshProjections} from './registry.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {TextDecoder} from 'node:util';
import YAML from 'yaml';
import {sleepSync} from '../lib/concurrency.mjs';
import {writeManifest} from '../lib/manifest.mjs';
import {actionLock,checkPlanReference,emitFailure,fail,opsAppend,planReference,records,report,root} from '../lib/cli/core.mjs';
import {bundleRelativePath,skillFile,skillFiles} from '../lib/skill-files.mjs';
import {assertUnlinkedPath,compareSides,directorySide,inMemorySide} from '../lib/copy-diff.mjs';
import {hashTree} from '../lib/hashing.mjs';
import {bumpSemVer} from '../lib/naming.mjs';
import {parseSkill} from '../lib/workspace.mjs';
import {replaceDirectoryFromCopy} from '../lib/directory-swap.mjs';
import {inspectSkill,recordScans,scanHash} from '../lib/scan-state.mjs';
import {scanHarnessInstallations,isInstallTargetId,installTargets} from '../lib/harness-paths.mjs';

export const EDIT_TEXT_LIMIT=256*1024;
function copyBundle(source,destination){
  fs.cpSync(source,destination,{recursive:true,filter:file=>{
    const stat=fs.lstatSync(file);
    if(stat.isSymbolicLink()||stat.isFile()&&stat.nlink!==1)fail('Links and junctions are blocked');
    return true;
  }});
}
export function editText(bytes){
  if(bytes.length>EDIT_TEXT_LIMIT)throw new Error('Text exceeds 256 KiB edit limit');
  if(bytes.some(byte=>byte<32&&![9,10,13].includes(byte)||byte===127))throw new Error('Binary content cannot be edited');
  return new TextDecoder('utf8',{fatal:true}).decode(bytes);
}
function readProposal(file){
  assertUnlinkedPath(file);
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.nlink!==1||stat.size>EDIT_TEXT_LIMIT)fail('Content file must be a regular unlinked text file up to 256 KiB');
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    const bytes=Buffer.alloc(EDIT_TEXT_LIMIT+1),size=fs.readSync(fd,bytes,0,bytes.length,0),after=fs.fstatSync(fd);
    if(after.ino!==stat.ino||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||size!==stat.size)fail('Content file changed during read');
    return editText(bytes.subarray(0,size));
  }finally{fs.closeSync(fd);}
}
function changedFrontmatter(text,change){
  const parsed=parseSkill(text),match=text.match(/^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
  if(!match)fail('SKILL.md requires valid frontmatter');
  const document=YAML.parseDocument(match[0].replace(/^(?:\uFEFF)?---\r?\n/,'').replace(/\r?\n---(?:\r?\n|$)$/,''));
  change(document,parsed.frontmatter);
  return '---\n'+document.toString()+'---\n'+text.slice(match[0].length);
}
export async function editCommand(name,opts={}){
  const lock=actionLock();
  try{return await editLocked(name,opts);}finally{lock.release();}
}

async function editLocked(name,opts){
  globalThis.__jsonCommand='edit';
  if(!name||Boolean(opts.description!==undefined)===Boolean(opts.file||opts.contentFile)||opts.description===undefined&&(!opts.file||!opts.contentFile))fail('Use edit <name> --file <relative-path> --content-file <file>, or --description <text>');
  if(opts.description!==undefined&&(typeof opts.description!=='string'||!opts.description.trim()||Buffer.byteLength(opts.description)>EDIT_TEXT_LIMIT))fail('Description must be nonempty bounded text');
  if(opts.description!==undefined)editText(Buffer.from(opts.description));
  if(opts.allowFindings!==undefined&&(!opts.allowFindings.trim()||opts.allowFindings.length>1000))fail('--allow-findings requires a reason up to 1000 characters');
  const relative=bundleRelativePath(opts.description!==undefined?'SKILL.md':opts.file);
  // Keep the full hashed workspace validation, but share its records for this
  // locked preparation instead of rediscovering every Skill for each file read.
  const inventory={records:records()};
  const existing=skillFile(root,name,relative,inventory);
  if(!['markdown','text'].includes(existing.kind))fail('Only bounded text files can be edited');
  const rec=inventory.records.find(record=>record.manifest?.name===name);
  const listing=skillFiles(root,name,inventory).data;
  if(listing.truncated||listing.files.some(file=>file.kind==='blocked'))fail('Bundle must be fully bounded and unlinked before editing');
  if(!listing.files.some(file=>file.path===relative))fail('Use the exact path casing shown by skill-files');
  const beforeHash=scanHash(rec.dir,name),beforeBytes=hashTree(rec.dir),side=directorySide(rec.dir);
  if(side.truncated)fail('Bundle is too large to edit safely');
  const proposal=opts.description!==undefined?changedFrontmatter(existing.content,doc=>doc.set('description',opts.description)):readProposal(opts.contentFile);
  if(relative.endsWith('/skill.yaml')){
    const before=YAML.parse(existing.content),after=YAML.parse(proposal);
    if(!after||Array.isArray(after)||typeof after!=='object'||after.name!==before.name||after.lifecycle!==before.lifecycle)fail('Manifest name and lifecycle must remain unchanged');
  }
  const newVersion=bumpSemVer(rec.manifest.version,'patch');
  let skillMd=relative==='SKILL.md'?proposal:skillFile(root,name,'SKILL.md',inventory).content;
  skillMd=changedFrontmatter(skillMd,(doc,fm)=>{
    if(fm.name!==name)fail('SKILL.md name must remain unchanged');
    if(fm.metadata?.version!==undefined)doc.setIn(['metadata','version'],newVersion);
  });
  const manifestDoc=YAML.parseDocument(relative==='skill.yaml'?proposal:fs.readFileSync(path.join(rec.dir,'skill.yaml'),'utf8'));
  if(manifestDoc.errors.length||!YAML.isMap(manifestDoc.contents)||manifestDoc.get('name')!==name||manifestDoc.get('lifecycle')!==rec.manifest.lifecycle)fail('Manifest name and lifecycle must remain unchanged');
  manifestDoc.set('version',newVersion);
  editText(Buffer.from(skillMd));editText(Buffer.from(manifestDoc.toString()));
  // Resolve only our newly created scratch directory: macOS's OS temp path
  // can contain /var -> /private/var. User-supplied paths still reject links.
  const temp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'pitbox-edit-'))),candidate=path.join(temp,'candidate');
  try{
    copyBundle(rec.dir,candidate);
    fs.writeFileSync(path.join(candidate,...relative.split('/')),proposal);
    fs.writeFileSync(path.join(candidate,'SKILL.md'),skillMd);
    fs.writeFileSync(path.join(candidate,'skill.yaml'),manifestDoc.toString());
    const scanned=inspectSkill(candidate,name),candidateSide=directorySide(candidate);
    // Copy comparisons omit manifests; include the explicitly edited one so
    // the same bounded diff rules still cover every reviewed YAML field.
    if(relative.endsWith('skill.yaml')){
      side.files.set(relative,inMemorySide([[relative,Buffer.from(existing.content)]]).files.get(relative));
      candidateSide.files.set(relative,inMemorySide([[relative,fs.readFileSync(path.join(candidate,relative))]]).files.get(relative));
    }
    const diff=compareSides(side,candidateSide);
    const plan=[{type:'edit',target:name,file:relative,from_version:String(rec.manifest.version),to_version:newVersion,lifecycle:rec.manifest.lifecycle,diff,scan:scanned.scan},...projectionPlan];
    const planRef=planReference('edit',{name,file:relative,before:beforeBytes,manifest:rec.manifestSha256,after:hashTree(candidate),allow_findings:opts.allowFindings||null});
    const data={skill:name,plan_ref:planRef,from_version:String(rec.manifest.version),to_version:newVersion};
    checkPlanReference(opts,planRef);
    if(scanned.scan.summary.high&&!opts.allowFindings){
      emitFailure('edit',[{code:'scan-high',message:'High findings block this edit; review and provide --allow-findings <reason> to override.'}],{plan,data});return;
    }
    if(!opts.yes){report(opts,{command:'edit',plan,data},JSON.stringify({plan,...data},null,2));return;}
    if(!opts.expect)fail('Saving requires --expect <plan_ref> from a fresh preview');
    for(const relative of ['private/local/edit.lock','registry/_edits','registry/scan-state.json','registry/operations.jsonl'])assertUnlinkedPath(path.join(root,relative));
    // Re-resolve identity without the preparation inventory: external writers
    // need not respect our lock, and may have introduced a duplicate or link.
    skillFile(root,name,relative);directorySide(rec.dir);assertUnlinkedPath(rec.dir);
    if(scanHash(rec.dir,name)!==beforeHash||hashTree(rec.dir)!==beforeBytes)fail('Plan changed; request a fresh preview');
    const staging=path.join(root,'registry','_edits');assertUnlinkedPath(staging);
    writeManifest(rec,manifestDoc.toJS(),undefined,{destination:path.join(candidate,'skill.yaml')});
    const stamped=inspectSkill(candidate,name);
    const result=replaceDirectoryFromCopy({source:candidate,destination:rec.dir,stagingRoot:staging,copy:copyBundle,rename(from,to){
      for(let attempt=1;;attempt++){
        try{return fs.renameSync(from,to);}
        catch(error){
          if(!['EPERM','EACCES'].includes(error.code)||attempt>=5)throw error;
          sleepSync(10*attempt);
        }
      }
    }});
    const applied=inspectSkill(rec.dir,name);
    if(applied.hash!==stamped.hash)fail('Saved bytes changed; rescan before continuing');
    recordScans([applied]);
    opsAppend({command:'edit',skill:name,harnesses:[],result:0,...(opts.allowFindings?{allow_findings:opts.allowFindings}:{})});
    const installed=scanHarnessInstallations(installTargets().map(target=>[target.id,target.destination])).get(name)?.perHarness||{};
    const targets=Object.entries(installed).filter(([target,entry])=>isInstallTargetId(target)&&!['missing','broken','invalid'].includes(entry.kind)).map(([target])=>target);
    const {warnings}=refreshProjections();
    report(opts,{command:'edit',actions:[{type:'edit',target:name,result:'updated'}],warnings:[...warnings,...(result.cleanupWarning?[{type:'cleanup',message:result.cleanupWarning}]:[])],data:{...data,installed_targets:targets}},`Updated ${name} to ${newVersion}. Lifecycle unchanged.`);
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
