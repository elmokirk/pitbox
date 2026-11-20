import { expect, it } from 'vitest'
import { sourceError, reviewStatus } from '../../app/utils/importReview'
it.each(['invalid-frontmatter','invalid-name','duplicate-unit-name','source-unreadable','unavailable-source','invalid-source','ENOENT','EACCES','EPERM','ENOTDIR','source-changed','candidate-review-failed','unsupported-entry','unknown'])('explains %s with a repair hint', code => {
  expect(sourceError({ code, message: 'internal detail' })).toMatch(/\S+: \S+/)
})
it('derives a decided badge from the chosen copy', () => {
  expect(reviewStatus({ divergent: true, sources: [{source_id:'a',errors:[],conflicts:[]}] } as any, 'a')).toBe('Decided · Copy 1')
})
