import { skillColumnValues, type ColumnFilters, type FilterColumn } from './skillColumnMenu'
import { bundleName } from './sourceKey'
import { PAGE_SIZE } from '#shared/constants'
import type { RegistrySkill } from '#shared/types/pitbox'

export interface SkillFacets {
  columns?: ColumnFilters
  areas: string[]
  tags: string[]
  lifecycle: string
  installed: string
}

export function filterSkills(rows: RegistrySkill[], hitNames: { has(name: string): boolean } | null, facets: SkillFacets) {
  return rows.filter(s =>
    (!hitNames || hitNames.has(s.name)) &&
    (!facets.areas.length || facets.areas.includes(s.category || '')) &&
    (!facets.tags.length || facets.tags.some(tag => s.labels?.includes(tag))) &&
    (!facets.lifecycle || s.lifecycle === facets.lifecycle) &&
    (!facets.installed || (facets.installed === 'None' ? !s.installed_in?.length : s.installed_in?.includes(facets.installed))) &&
    Object.entries(facets.columns || {}).every(([column, values]) => !values?.length || values.some(value => skillColumnValues(s, column as FilterColumn).includes(value))))
}

export function groupAndPage(rows: RegistrySkill[], page: number, size = PAGE_SIZE) {
  const visible = rows.slice((page - 1) * size, page * size)
  const groups = new Map<string, RegistrySkill[]>()
  for (const skill of visible) {
    const key = bundleName(skill) || 'No Bundle'
    groups.set(key, [...(groups.get(key) || []), skill])
  }
  return { total: rows.length, groups: [...groups].map(([name, skills]) => ({ name, skills })) }
}

export function isLibraryRoot(skill: RegistrySkill) {
  return skill.artifact_type === 'library' || skill.artifact_type === 'library-root'
}
