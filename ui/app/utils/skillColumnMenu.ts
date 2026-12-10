import type { RegistrySkill } from '#shared/types/pitbox'
import { lifecycleLabel } from './view/lifecycle'
import { bundleName, sourceTitle } from './sourceKey'
export const FILTER_COLUMNS = ['lifecycle', 'author', 'library', 'version', 'installations', 'packs', 'added', 'updated', 'updated_by'] as const
export type FilterColumn = typeof FILTER_COLUMNS[number]
export type ColumnFilters = Partial<Record<FilterColumn, string[]>>
export type SkillSort = { column: FilterColumn; direction: 'asc' | 'desc' }
export function skillColumnValues(skill: RegistrySkill, column: FilterColumn): string[] {
  if (column === 'installations') return skill.installed_in?.length ? skill.installed_in : ['None']
  if (column === 'packs') return skill.packs?.length ? skill.packs : ['None']
  if (column === 'added' || column === 'updated') return [skill[column]?.slice(0, 10) || '-']
  if (column === 'author') return [skill.declared_author || '-']
  if (column === 'library') return [bundleName(skill) || 'No Bundle']
  return [String(skill[column] || '-')]
}
export function columnValues(rows: RegistrySkill[], column: FilterColumn) {
  return [...new Set(rows.flatMap(row => skillColumnValues(row, column)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}
export function sortSkills(rows: RegistrySkill[], sort: SkillSort | null) {
  if (!sort) return rows
  return [...rows].sort((a, b) => {
    const compare = skillColumnValues(a, sort.column).join(', ').localeCompare(skillColumnValues(b, sort.column).join(', '), undefined, { numeric: true })
    return (sort.direction === 'asc' ? compare : -compare) || a.name.localeCompare(b.name)
  })
}
export function skillSections(rows: RegistrySkill[], group: '' | 'source' | 'library' | 'lifecycle') {
  if (!group) return [{ name: '', skills: rows }]
  if (group === 'source') {
    const titles = [...new Set(rows.map(sourceTitle))].sort((a, b) => a.localeCompare(b))
    return titles.map(name => ({ name, skills: rows.filter(row => sourceTitle(row) === name) }))
  }
  const keys = group === 'lifecycle' ? ['active', 'inbox', 'deprecated'] : columnValues(rows, 'library')
  return keys.map(key => ({ name: group === 'lifecycle' ? lifecycleLabel(key) : key, skills: rows.filter(row => skillColumnValues(row, group).includes(key)) })).filter(section => section.skills.length)
}
