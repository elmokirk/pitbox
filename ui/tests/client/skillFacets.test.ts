import { describe, expect, it } from 'vitest'
import { filterSkills, groupAndPage, isLibraryRoot, type SkillFacets } from '../../app/utils/skillFacets'
import type { RegistrySkill } from '../../shared/types/pitbox'

const rows: RegistrySkill[] = [
  { name: 'library-root', artifact_type: 'library', library: 'Library', category: 'design', labels: ['vue'], lifecycle: 'active', installed_in: ['codex'] },
  { name: 'member-a', artifact_type: 'skill', library: 'Library', category: 'design', labels: ['vue', 'nuxt'], lifecycle: 'active', installed_in: ['claude'] },
  { name: 'member-b', artifact_type: 'skill', library: 'Library', category: 'engineering', labels: ['typescript'], lifecycle: 'draft', installed_in: ['codex'] },
  { name: 'standalone', category: 'engineering', labels: ['nuxt'], lifecycle: 'active', installed_in: ['codex'] },
  { name: 'unlabeled', category: 'design', lifecycle: 'active' }
]

const emptyFacets = (): SkillFacets => ({ areas: [], tags: [], lifecycle: '', installed: '' })
const names = (skills: RegistrySkill[]) => skills.map(skill => skill.name)

describe('skill facets', () => {
  it('ORs multiple choices within a facet and ANDs distinct facets', () => {
    const facets: SkillFacets = { areas: ['design', 'engineering'], tags: ['vue', 'typescript'], lifecycle: 'active', installed: 'codex' }
    expect(names(filterSkills(rows, null, facets))).toEqual(['library-root'])
    expect(names(filterSkills(rows, null, { ...facets, lifecycle: '' }))).toEqual(['library-root', 'member-b'])
    expect(names(filterSkills(rows, null, { ...facets, tags: [] }))).toEqual(['library-root', 'standalone'])
  })

  it('intersects search hits with selected facets and treats an empty hit set as no matches', () => {
    const facets = { ...emptyFacets(), tags: ['nuxt'] }
    expect(names(filterSkills(rows, new Set(['member-a', 'member-b', 'standalone']), facets))).toEqual(['member-a', 'standalone'])
    expect(filterSkills(rows, new Set(), facets)).toEqual([])
    expect(names(filterSkills(rows, null, facets))).toEqual(['member-a', 'standalone'])
  })

  it('distinguishes library roots, their members, and standalone skills', () => {
    expect(isLibraryRoot(rows[0]!)).toBe(true)
    expect(isLibraryRoot({ name: 'alternate-root', artifact_type: 'library-root' })).toBe(true)
    expect(isLibraryRoot(rows[1]!)).toBe(false)
    expect(isLibraryRoot(rows[3]!)).toBe(false)
    expect(groupAndPage(rows.slice(0, 4), 1).groups.map(group => [group.name, names(group.skills)])).toEqual([
      ['Library', ['library-root', 'member-a', 'member-b']],
      ['Standalone skills', ['standalone']]
    ])
  })

  it('paginates before grouping and reports the full filtered count', () => {
    const filtered = filterSkills(rows, null, { ...emptyFacets(), areas: ['design'] })
    expect(groupAndPage(filtered, 2, 2)).toEqual({
      total: 3,
      groups: [{ name: 'Standalone skills', skills: [rows[4]] }]
    })
    expect(groupAndPage(filtered, 3, 2)).toEqual({ total: 3, groups: [] })
  })
})
