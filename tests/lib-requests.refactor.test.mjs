import {describe,expect,it} from 'vitest';
import {parseRequest,sortForTriage,triagePlan} from '../scripts/lib/requests.mjs';

const base={skill:'a',action:'sync',status:'pending'};
const make=(id,requested_at)=>parseRequest(JSON.stringify({...base,id,requested_at}),`${id}.json`);

describe('requests hardening',()=>{
  it.each(['../x','a/b','a\b','.hidden','a b',''])('rejects unsafe id %j',id=>{
    expect(parseRequest(JSON.stringify({...base,id}),'f')).toBeNull();
  });

  it('accepts generated and legacy ids',()=>{
    for(const id of ['req-6f1c2d3e-0000-4000-8000-000000000001','prop-1','p1'])expect(make(id,'2026-01-01T00:00:00Z').id).toBe(id);
  });

  it('sorts an unparseable requested_at as oldest and keeps newest duplicate',()=>{
    const bad=make('r-bad','garbage');
    const old=make('r-old','2026-01-01T00:00:00Z');
    const fresh=make('r-new',new Date().toISOString());
    expect(sortForTriage([fresh,bad,old]).map(r=>r.id)).toEqual(['r-bad','r-old','r-new']);
    const {dupes}=triagePlan([make('d1',new Date(Date.now()-1000).toISOString()),make('d2',new Date().toISOString())]);
    expect(dupes.map(r=>r.id)).toEqual(['d1']);
  });
});
