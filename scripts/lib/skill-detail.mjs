import {buildInstallStatus} from './install-status.mjs';

export const auditHint='Ask the owner to run `pitbox harness audit --json`, or run it if you have shell access.';

export function readInstallStatus(root,options){
  const hint=auditHint;
  try{
    // A live read is current: no hint, so agents are not sent to run an audit for nothing.
    return {report:buildInstallStatus(root,options),freshness:{stale:false,source:'live'}};
  }catch(error){
    const details=['legacy-layout','workspace-swapping'].includes(error.code)?{code:error.code,message:error.message,hint:error.hint}:error.code==='workspace-busy'?{code:error.code,hint:error.hint}:{hint};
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
    const {declared_author,source_owner,prefix,changed_at,ingested_at,library,source_id,source_label}=s;
    return {name:s.name,version:s.version,lifecycle:s.lifecycle,...(s.enabled!==undefined?{enabled:s.enabled}:{}),layer:s.layer,origin:s.origin,source_id,source_label,labels:s.labels,custom:s.custom,updated:s.updated??s.added??null,updated_by:s.updated_by||'unknown (before v0.1)',actor_note:'reported by the client',installed_in:s.installed_in,path:s.path,skill_md_excerpt:s.skill_md_excerpt,
      declared_author,source_owner,prefix,changed_at,ingested_at,library:library??undefined,...status.freshness};
  }catch(e){return {error:e.message};}
}
