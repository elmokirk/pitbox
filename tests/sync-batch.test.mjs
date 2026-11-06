import {describe,it,expect} from 'vitest';
import {groupSyncBatches} from '../scripts/lib/sync-batch.mjs';

describe('sync batching',()=>{
  it('groups siblings by target and never crosses a source or target boundary',()=>{
    const batches=groupSyncBatches([
      {name:'one',dir:'/root/meta/one',targets:['codex','pi']},
      {name:'two',dir:'/root/meta/two',targets:['codex']},
      {name:'three',dir:'/root/other/three',targets:['codex']}
    ]);
    expect(batches).toEqual([
      {source:'/root/meta',target:'codex',skills:['one','two']},
      {source:'/root/meta',target:'pi',skills:['one']},
      {source:'/root/other',target:'codex',skills:['three']}
    ]);
  });
});
