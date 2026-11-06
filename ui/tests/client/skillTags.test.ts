import { describe, expect, it } from 'vitest'
import { changedLabels, normalizeLabels, tagVocabulary, validateLabels, sessionTagVocabulary } from '../../app/utils/skillTags'

describe('tag suggestions', () => {
  it('shares draft and add-all tags across rows without changing saved vocabulary', () => {
    const known = [{ label: 'Design', count: 2 }]
    const draft = { one: ['design', 'cafe\u0301'], two: ['CAFÉ'] }
    expect(sessionTagVocabulary(known, draft, ['Review', 'review'])).toEqual([
      { label: 'Design', count: 2 }, { label: 'café', count: 0 }, { label: 'Review', count: 0 }
    ])
    expect(sessionTagVocabulary(known, { one: [], two: [] }, [])).toEqual(known)
    expect(known).toEqual([{ label: 'Design', count: 2 }])
  })
  it('uses workspace spelling in single and bulk edits', () => {
    const vocabulary = tagVocabulary([{ labels: ['Design', 'review'] }, { labels: ['REVIEW'] }])
    expect(vocabulary).toEqual([{ label: 'review', count: 2 }, { label: 'Design', count: 1 }])
    expect(changedLabels({ one: ['Design'] }, { one: ['design', 'DESIGN'] }, vocabulary)).toBeNull()
    expect(changedLabels({ one: [] }, { one: ['cafe\u0301', 'CAFÉ'] }, vocabulary)).toEqual({ one: ['café'] })
    expect(normalizeLabels(['REVIEW'], vocabulary)).toEqual(['review'])
    expect(() => validateLabels(['a,b'])).toThrow('Invalid tag')
  })
  it('provides all 2,000 suggestions in usage order', () => {
    const rows = Array.from({ length: 2000 }, (_, i) => ({ labels: [`tag-${i}`] }))
    const vocabulary = tagVocabulary([...rows, { labels: ['tag-1999'] }])
    expect(vocabulary).toHaveLength(2000)
    expect(vocabulary[0]).toEqual({ label: 'tag-1999', count: 2 })
    expect(vocabulary.filter(tag => tag.label.includes('199'))).toHaveLength(12)
  })
})
