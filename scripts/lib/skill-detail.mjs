import {buildInstallStatus} from './install-status.mjs';

export function readInstallStatus(root,options){
  const hint='run pitbox registry report --json to refresh the projection';
  try{
    return {report:buildInstallStatus(root,options),freshness:{stale:false,source:'live',hint}};
  }catch(error){
    const details=error.code==='legacy-layout'?{code:error.code,message:error.message,hint:error.hint}:{hint};
    return {error:error.message,stale:true,source:'live',...details};
  }
}

export function skillDetail(root,name){
  const status=readInstallStatus(root,{includeSkillText:true});
  if(status.error)return status;
  try{
    const s=(status.report.skills||[]).find(x=>x.name===name);
    if(!s)return {error:`unknown skill: ${name}`};
    if(s.skill_md_error)return {error:s.skill_md_error};
    const {declared_author,source_owner,prefix,changed_at,ingested_at,library}=s;
    return {name:s.name,version:s.version,lifecycle:s.lifecycle,...(s.enabled!==undefined?{enabled:s.enabled}:{}),layer:s.layer,origin:s.origin,labels:s.labels,custom:s.custom,updated:s.updated??s.added??null,updated_by:s.updated_by||'unknown (before v0.1)',actor_note:'reported by the client',installed_in:s.installed_in,path:s.path,skill_md_excerpt:s.skill_md_excerpt,
      declared_author,source_owner,prefix,changed_at,ingested_at,library:library??undefined,...status.freshness};
  }catch(e){return {error:e.message};}
}
