import {describe,it,expect} from 'vitest';
import {searchMatch} from '../scripts/lib/search-rank.mjs';

describe('search ranking',()=>{
  it('places an exact name above a description match',()=>{
    expect(searchMatch('sample-library','sample-library','Entry router')).toBeGreaterThan(searchMatch('sample-library','sample-upgrade','Use sample library for upgrades'));
  });
  it('excludes a generic skill word without the requested term',()=>{
    expect(searchMatch('skill-installer','pixel-library','Entry router for 19 skills')).toBe(0);
  });
  it('keeps both query terms mandatory',()=>{
    expect(searchMatch('skill installer','evaluation-helper','Skill evaluation')).toBe(0);
  });
});
