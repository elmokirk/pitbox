import { describe, expect, it } from 'vitest'
import { filterSkills, groupAndPage, isBundleRoot, type SkillFacets } from '../../app/utils/skillFacets'
import type { RegistrySkill } from '../../shared/types/pitbox'

const rows: RegistrySkill[] = [
  { name: 'bundle-root', artifact_type: 'bundle', bundle: 'Kit', category: 'design', labels: ['vue'], lifecycle: 'active', installed_in: ['codex'] },
  { name: 'member-a', artifact_type: 'skill', bundle: 'Kit', category: 'design', labels: ['vue', 'nuxt'], lifecycle: 'active', installed_in: ['claude'] },
  { name: 'member-b', artifact_type: 'skill', bundle: 'Kit', category: 'engineering', labels: ['typescript'], lifecycle: 'draft', installed_in: ['codex'] },
  { name: 'standalone', category: 'engineering', labels: ['nuxt'], lifecycle: 'active', installed_in: ['codex'] },
  { name: 'unlabeled', category: 'design', lifecycle: 'active' }
]

const emptyFacets = (): SkillFacets => ({ areas: [], tags: [], lifecycle: '', installed: '' })
const names = (skills: RegistrySkill[]) => skills.map(skill => skill.name)

describe('skill facets', () => {
  it('ORs multiple choices within a facet and ANDs distinct facets', () => {
    const facets: SkillFacets = { areas: ['design', 'engineering'], tags: ['vue', 'typescript'], lifecycle: 'active', installed: 'codex' }
    expect(names(filterSkills(rows, null, facets))).toEqual(['bundle-root'])
    expect(names(filterSkills(rows, null, { ...facets, lifecycle: '' }))).toEqual(['bundle-root', 'member-b'])
    expect(names(filterSkills(rows, null, { ...facets, tags: [] }))).toEqual(['bundle-root', 'standalone'])
  })

  it('intersects search hits with selected facets and treats an empty hit set as no matches', () => {
    const facets = { ...emptyFacets(), tags: ['nuxt'] }
    expect(names(filterSkills(rows, new Set(['member-a', 'member-b', 'standalone']), facets))).toEqual(['member-a', 'standalone'])
    expect(filterSkills(rows, new Set(), facets)).toEqual([])
    expect(names(filterSkills(rows, null, facets))).toEqual(['member-a', 'standalone'])
  })

  it('distinguishes Bundle roots, their members, and standalone skills', () => {
    expect(isBundleRoot(rows[0]!)).toBe(true)
    expect(isBundleRoot({ name: 'alternate-root', artifact_type: 'bundle-root' })).toBe(true)
    expect(isBundleRoot(rows[1]!)).toBe(false)
    expect(isBundleRoot(rows[3]!)).toBe(false)
    expect(groupAndPage(rows.slice(0, 4), 1).groups.map(group => [group.name, names(group.skills)])).toEqual([
      ['Kit', ['bundle-root', 'member-a', 'member-b']],
      ['No Bundle', ['standalone']]
    ])
  })

  it('paginates before grouping and reports the full filtered count', () => {
    const filtered = filterSkills(rows, null, { ...emptyFacets(), areas: ['design'] })
    expect(groupAndPage(filtered, 2, 2)).toEqual({
      total: 3,
      groups: [{ name: 'No Bundle', skills: [rows[4]] }]
    })
    expect(groupAndPage(filtered, 3, 2)).toEqual({ total: 3, groups: [] })
  })
})
