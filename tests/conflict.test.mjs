import {describe,it,expect} from 'vitest';
import {findNearCollisions} from '../scripts/lib/conflict.mjs';

describe('findNearCollisions (Q6 near-collision detection)',()=>{
  it('flags nuxt-ui-whitelabel against nuxt-library (the real E1 case)',()=>{
    const hits=findNearCollisions('nuxt-ui-whitelabel-kickstart',['nuxt-library','skill-lab','brand-voice']);
    expect(hits).toEqual(['nuxt-library']);
  });
  it('flags exact-name matches as strongest',()=>{
    expect(findNearCollisions('archify',['archify','other'])).toEqual(['archify']);
  });
  it('returns empty for unrelated names',()=>{
    expect(findNearCollisions('archify',['brand-voice','skill-lab','postgresql-upgrades'])).toEqual([]);
  });
  it('ignores very short shared tokens only',()=>{
    expect(findNearCollisions('a-ui',['b-ui'])).toEqual([]);
  });
});