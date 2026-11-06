import { describe, it, expect } from 'vitest';
import { parseRequest, staleness, triagePlan, applyDecision, sortForTriage } from '../scripts/lib/requests.mjs';

const NOW = Date.parse('2026-09-21T12:00:00Z');
const req = (id, ageDays, skill = 'a', action = 'activate', status = 'pending') => JSON.stringify({
  id, skill, action, status, requested_at: new Date(NOW - ageDays * 86400000).toISOString(), requested_by: 'test'
});

describe('parseRequest', () => {
  it('retains draft files and structured target scope for later owner review', () => {
    const request=parseRequest(JSON.stringify({id:'p1',skill:'draft',action:'propose',files:[{path:'SKILL.md',content:'# draft'}],questions:[{q:'Scope?'}],targets:['codex']}),'p1.json');
    const approved=applyDecision(request,'approved');
    expect(approved.files).toEqual([{path:'SKILL.md',content:'# draft'}]);
    expect(approved.questions).toEqual([{q:'Scope?'}]);
    expect(approved.targets).toEqual(['codex']);
  });
  it('parses a valid request', () => {
    const r = parseRequest(req('r1', 0), 'x.json');
    expect(r.id).toBe('r1');
    expect(r.skill).toBe('a');
    expect(r.status).toBe('pending');
  });
  it('returns null for garbage', () => {
    expect(parseRequest('not json', 'x')).toBeNull();
    expect(parseRequest('{}', 'x')).toBeNull();
  });
});

describe('staleness', () => {
  it('fresh within ttl', () => {
    expect(staleness(parseRequest(req('q1', 2), 'f'), NOW, 7).stale).toBe(false);
  });
  it('stale beyond ttl', () => {
    const s = staleness(parseRequest(req('q2', 9), 'f'), NOW, 7);
    expect(s.stale).toBe(true);
    expect(s.ttl_days).toBe(7);
  });
  it('unparseable timestamps are stale', () => {
    const r = parseRequest(JSON.stringify({ id: 'q3', skill: 'a', action: 'sync', status: 'pending' }), 'f');
    expect(staleness(r, NOW).stale).toBe(true);
  });
});

describe('triagePlan', () => {
  it('keeps removal requests for distinct targets separate',()=>{
    const base={skill:'your-skill',action:'unsync',status:'pending',requested_at:new Date(NOW).toISOString()};
    const requests=['pi','opencode'].map((target,index)=>parseRequest(JSON.stringify({...base,id:`r${index}`,targets:[target]}),'f'));
    expect(triagePlan(requests,{nowMs:NOW}).fresh).toHaveLength(2);
  });
  it('keeps distinct sync targets and distinct proposal drafts', () => {
    const base={skill:'draft',status:'pending',requested_at:new Date(NOW).toISOString()};
    const requests=[
      parseRequest(JSON.stringify({...base,id:'s1',action:'sync',targets:['codex']}),'s1'),
      parseRequest(JSON.stringify({...base,id:'s2',action:'sync',targets:['opencode']}),'s2'),
      parseRequest(JSON.stringify({...base,id:'p1',action:'propose',files:[{path:'SKILL.md',content:'first'}]}),'p1'),
      parseRequest(JSON.stringify({...base,id:'p2',action:'propose',files:[{path:'SKILL.md',content:'second'}]}),'p2'),
      parseRequest(JSON.stringify({...base,id:'p3',action:'propose',files:[{path:'SKILL.md',content:'first'}],questions:[{q:'Different scope?'}]}),'p3')
    ];
    expect(triagePlan(requests,{nowMs:NOW}).dupes).toEqual([]);
  });
  it('dedupes same skill+action keeping the newest', () => {
    const reqs = [
      parseRequest(req('d1', 3, 'a', 'sync'), 'f1'),
      parseRequest(req('d2', 1, 'a', 'sync'), 'f2'),
      parseRequest(req('d3', 1, 'b', 'sync'), 'f3')
    ];
    const plan = triagePlan(reqs, { nowMs: NOW });
    expect(plan.fresh.length).toBe(2);
    expect(plan.dupes.length).toBe(1);
    expect(plan.dupes[0].id).toBe('d1');
  });
  it('separates stale from fresh', () => {
    const reqs = [parseRequest(req('s1', 10, 'x', 'sync'), 'f'), parseRequest(req('s2', 1, 'y', 'sync'), 'f')];
    const plan = triagePlan(reqs, { nowMs: NOW });
    expect(plan.stale.length).toBe(1);
    expect(plan.stale[0].request.id).toBe('s1');
    expect(plan.fresh.length).toBe(1);
  });
});

describe('applyDecision', () => {
  it('records status + answers + decision metadata', () => {
    const r = parseRequest(req('a1', 1, 'z', 'activate'), 'f');
    const d = applyDecision(r, 'approved', { answers: ['yes to q1'], decided_by: 'owner', reason: 'ok' });
    expect(d.status).toBe('approved');
    expect(d.decided_by).toBe('owner');
    expect(d.answers).toContain('yes to q1');
    expect(d.decided_at).toBeTruthy();
  });
});

describe('sortForTriage', () => {
  it('oldest first', () => {
    const reqs = [parseRequest(req('n1', 1, 'a', 'sync'), 'f'), parseRequest(req('n2', 5, 'a', 'sync'), 'f')];
    expect(sortForTriage(reqs)[0].id).toBe('n2');
  });
});
