import {sha256} from './hashing.mjs';
import {loadWorkspace,offBundleMember} from './workspace.mjs';
import {installTargets,scanTargetInstallations} from './harness-paths.mjs';

// Generated ids are req-<uuid> / prop-<uuid>; older queues hold hand-made ids, so only unsafe characters are refused.
const SAFE_REQUEST_ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
export const isRequestId=id=>typeof id==='string'&&SAFE_REQUEST_ID.test(id);

function requestedMs(request){
  return Date.parse(request.requested_at||'')||0;
}

export function parseRequest(json, file){
  try{
    const r=JSON.parse(json);
    if(!r||typeof r!=='object'||Array.isArray(r)||!r.id||!r.skill||!r.action)return null;
    if(!isRequestId(String(r.id)))return null;
    return {
      ...r,
      id:String(r.id),
      requested_at:String(r.requested_at||''),
      skill:String(r.skill),
      action:String(r.action),
      reason:String(r.reason||''),
      requested_by:String(r.requested_by||'unknown'),
      status:r.status==='rejected'?'denied':String(r.status||'pending'),
      targets:Array.isArray(r.targets)?r.targets.filter(t=>typeof t==='string'):[],
      answers:Array.isArray(r.answers)?r.answers:(r.answers?[r.answers]:[]),
      file
    };
  }catch{return null;}
}

// Derived from current metadata only. Reuse the context when reading a whole queue.
// Unknown scopes and unreadable state stay pending; this never records completion.
export function requestCompleted(request,root,context={}){
  if(request.action==='install-source')return request.status==='approved'&&Array.isArray(request.installed)&&request.installed.length>0;
  if(request.status!=='approved'||!['activate','deactivate','sync','unsync','remove'].includes(request.action))return false;
  try{
    context.records??=loadWorkspace(root,{withBundleHashes:false});
    const record=context.records.find(record=>record.manifest?.name===request.skill);
    if(request.action==='remove')return !record;
    if(!record)return false;
    if(request.action==='activate')return record.manifest.lifecycle==='active'&&record.manifest.enabled!==false;
    if(request.action==='deactivate')return record.manifest.lifecycle==='active'&&record.manifest.enabled===false;
    if(!request.targets?.length||request.action==='sync'&&offBundleMember(record,context.records))return false;
    context.targets??=installTargets();
    context.installations??=scanTargetInstallations();
    return request.targets.every(id=>{
      const target=context.targets.find(target=>target.id===(id==='codex'?'agents':id));
      if(!target)return false;
      const copy=context.installations.get(request.skill)?.perHarness[target.linked_to||target.id];
      return request.action==='unsync'?!copy:!!copy&&['copy','junction'].includes(copy.kind);
    });
  }catch{return false;}
}

export function staleness(request, nowMs, ttlDays=7){
  const t=Date.parse(request.requested_at||'');
  if(!Number.isFinite(t))return {stale:true,age_days:null,reason:'unparseable requested_at'};
  const ageMs=nowMs-t;
  return {stale:ageMs>ttlDays*86400000, age_days:Math.round(ageMs/86400000*100)/100, ttl_days:ttlDays};
}

export function triagePlan(requests, {ttlDays=7, nowMs=Date.now()}={}){
  const pending=requests.filter(r=>r.status==='pending');
  const stale=pending.map(r=>({request:r,...staleness(r,nowMs,ttlDays)})).filter(x=>x.stale);
  const staleIds=new Set(stale.map(s=>s.request.id));
  const fresh=pending.filter(r=>!staleIds.has(r.id));
  const byRequestScope=new Map();
  for(const r of fresh){
    const requestedTargets=['sync','unsync'].includes(r.action)?[...(r.targets||[])].sort():[];
    const draftFingerprint=r.action==='propose'?sha256(JSON.stringify([r.files||[],r.questions||[]])):null;
    const key=JSON.stringify([r.skill,r.action,r.requested_by,r.reason,requestedTargets,draftFingerprint]);
    if(!byRequestScope.has(key))byRequestScope.set(key,[]);
    byRequestScope.get(key).push(r);
  }
  const dupes=[];
  const dupeIds=new Set();
  for(const group of byRequestScope.values()){
    if(group.length>1){
      const keep=group.sort((a,b)=>requestedMs(b)-requestedMs(a))[0];
      for(const r of group)if(r.id!==keep.id){dupes.push(r);dupeIds.add(r.id);}
    }
  }
  const dedupedFresh=fresh.filter(r=>!dupeIds.has(r.id));
  return {fresh:dedupedFresh,stale,dupes};
}

export function applyDecision(request, decision, {answers=[], decided_by='human', reason=''}={}){
  const merged=[...(request.answers||[]),...answers].filter(Boolean);
  return {
    ...request,
    status:decision,
    decided_at:new Date().toISOString(),
    decided_by,
    decision_reason:String(reason||''),
    answers:merged
  };
}

export function sortForTriage(requests){
  return [...requests].sort((a,b)=>requestedMs(a)-requestedMs(b));
}
