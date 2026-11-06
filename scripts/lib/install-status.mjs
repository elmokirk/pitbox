// Read-only registry projection builder shared by the report command and agent tools.
import {loadWorkspace,validateWorkspace} from './workspace.mjs';
import {withWorkspaceRead} from './concurrency.mjs';
import {scanHarnessInstallations} from './harness-paths.mjs';
import {normalizeLabels,tagVocabulary} from './labels.mjs';
import {isLegacyInstallId,isUnusableInstall,parseSkillLoose} from './cli/core.mjs';

export function buildInstallStatus(root,{includeSkillText=false}={}){
  return withWorkspaceRead(root,()=>readInstallStatus(root,includeSkillText));
}

function readInstallStatus(root,includeSkillText){
  const records=loadWorkspace(root,{withBundleHashes:false});
  validateWorkspace(root,records,{enforceBaseline:false});
  const installed=scanHarnessInstallations();
  const skills=records.filter(record=>record.manifest?.name).sort((a,b)=>a.manifest.name.localeCompare(b.manifest.name)).map(record=>{
    const m=record.manifest,meta=m.provenance_meta,installation=installed.get(m.name);
    const targets=Object.keys(installation?.perHarness||{});
    const usable=id=>!isUnusableInstall(installation.perHarness[id].kind);
    const description=parseSkillLoose(record.skillText)?.frontmatter?.description;
    return {
      name:m.name,description:typeof description==='string'?description:'',version:String(m.version),
      author:m.author,category:m.category,library:m.library,lifecycle:m.lifecycle,
      publication:m.publication,artifact_type:m.artifact_type,path:record.relDir,
      installed_in:targets.filter(id=>!isLegacyInstallId(id)&&usable(id)),
      legacy_installed_in:targets.filter(id=>isLegacyInstallId(id)&&usable(id)),
      invalid_installed_in:targets.filter(id=>!usable(id)),
      layer:meta?.layer??null,author_handle:meta?.author_handle??null,origin:meta?.origin??null,
      origin_tool:meta?.origin_tool??null,labels:meta?.labels??[],custom:meta?.custom??{},
      added:meta?.ingested_at??null,updated:meta?.updated_at??meta?.ingested_at??null,
      updated_by:meta?.updated_by??'unknown (before v0.1)',origin_url:meta?.origin_url??null,
      ...(includeSkillText?{skill_md_excerpt:record.skillText?.slice(0,4000)||'',...(record.loadError?{skill_md_error:record.loadError.message}:{})}:{})
    };
  });
  const tag_vocabulary=tagVocabulary(skills);
  for(const row of skills)row.labels=normalizeLabels(row.labels,tag_vocabulary);
  return {generated:new Date().toISOString(),skills,tag_vocabulary};
}
