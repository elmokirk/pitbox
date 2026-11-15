import {expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {adoptionSelectionFixture} from './fixtures/adoption-selection.mjs';
import {hashTree} from '../scripts/lib/hashing.mjs';

it('validates selection intent and rejects source IDs, paths, duplicate roots and stale plans without writes',()=>{
  const f=adoptionSelectionFixture();
  try{
    const dir=f.install('chosen-one');f.install('chosen-one',{harness:'.claude'});
    const c=f.run(['adopt','--all','--catalog']).data,ids=c.units[0].sources.map(source=>source.source_id),id=ids[0];
    const args=['adopt','--all','--sources',id],preview=f.run(args),before=hashTree(path.join(f.root,'skills'));
    for(const bad of [
      ['adopt','--sources',id],['adopt','--catalog'],['adopt','--all','--catalog','--yes'],
      ['adopt','--all','--catalog','--sources',id],['adopt','--all','--sources',dir],
      ['adopt','--all','--sources','0'.repeat(64)],['adopt','--all','--sources',`${id},${id}`],
      ['adopt','--all','--sources',ids.join(',')],['adopt','--all','--sources',`${id},`],
      ['adopt','--all',`--sources=${id}`,'extra'],['adopt','--all',`--sources=${id}`,'--sources',id],
      [...args,'--yes'],['adopt','--all','--rename','other-name']
    ])expect(f.attempt(bad).status,bad.join(' ')).toBe(1);
    expect(hashTree(path.join(f.root,'skills'))).toBe(before);
    fs.writeFileSync(path.join(dir,'companion.txt'),'Changed after catalog\n');
    expect(f.attempt([...args,'--yes','--expect',preview.data.plan_ref]).status).toBe(1);
    expect(hashTree(path.join(f.root,'skills'))).toBe(before);
    expect(fs.existsSync(path.join(f.root,'ingest/ledger.yaml'))).toBe(false);
  }finally{f.cleanup();}
});

it('does not report an unresolved empty selection as successful apply',()=>{
  const f=adoptionSelectionFixture();
  try{
    f.install('blocked-bundle',{member:'sample-helper'});
    const before=hashTree(path.join(f.root,'skills')),preview=f.run(['adopt','--all']);
    expect(preview.data.adoptable).toBe(0);
    const applied=f.attempt(['adopt','--all','--yes','--expect',preview.data.plan_ref]);
    expect(applied.status).toBe(1);expect(applied.data.errors[0].code).toBe('nothing-to-adopt');
    expect(applied.data.actions).toEqual([]);expect(hashTree(path.join(f.root,'skills'))).toBe(before);
  }finally{f.cleanup();}
});
