import {describe,it,expect} from 'vitest';
import {materialSourceDiffFromMaps} from '../scripts/lib/source-diff.mjs';

const old=new Map([
  ['SKILL.md',Buffer.from('---\nname: demo\nmetadata:\n  version: 1.0.0\n---\n# Task\nUseful body.')],
  ['skill.yaml',Buffer.from('name: demo\nversion: 1.0.0')]
]);

describe('batch update source comparison',()=>{
  it('ignores registry metadata and mirror-only version fields',()=>{
    const incoming=new Map([['SKILL.md',Buffer.from('---\nname: demo\nmetadata:\n  version: 2.0.0\n---\n# Task\nUseful body.')]]);
    const result=materialSourceDiffFromMaps(old,incoming);
    expect(result.changed).toBe(false);
    expect(result.effectiveChanged).toEqual([]);
  });
  it('counts a real body edit or a source file removal',()=>{
    const incoming=new Map([['SKILL.md',Buffer.from('---\nname: demo\n---\n# Task\nDifferent instructions.')]]);
    expect(materialSourceDiffFromMaps(old,incoming).changed).toBe(true);
    const withAsset=new Map(old);withAsset.set('reference.md',Buffer.from('Reference'));
    expect(materialSourceDiffFromMaps(withAsset,incoming).diff.removed).toEqual(['reference.md']);
  });
  it('ignores legacy and prefixed mirrors for both bundle roots and members',()=>{
    const root='SKILL.md',member='members/demo/SKILL.md';
    const legacy=Buffer.from('---\nname: demo\nmetadata: {schema_version: 1, updated_at: 2026-01-02}\n---\nInstructions.\n');
    const current=Buffer.from('---\nname: demo\nmetadata: {pitbox_schema_version: "1", pitbox_updated_at: "2026-01-03"}\n---\nInstructions.\n');
    const before=new Map([[root,legacy],[member,legacy]]),after=new Map([[root,current],[member,current]]);
    expect(materialSourceDiffFromMaps(before,after)).toMatchObject({changed:false,mdClass:'mirror-only'});
    after.set(member,Buffer.concat([current,Buffer.from('Member edit.\n')]));
    expect(materialSourceDiffFromMaps(before,after).effectiveChanged).toEqual([member]);
  });
});
