import type { RegistrySkill } from '#shared/types/pitbox'
import { skillSource } from './skillSource'
import { canActivate } from './view/skillPath'

export const UNRECORDED_SOURCE = 'Source not recorded'
type SourceFields = Pick<RegistrySkill, 'name' | 'path' | 'origin' | 'origin_url' | 'source_id' | 'source_label'>
/** Root folder name of a Skill or Bundle member; never the path itself. */
export const rootName = (row: Pick<RegistrySkill, 'name' | 'path'>) => row.path?.split('/')[3] || row.name
/** Bundle of a Skill: the recorded Library, else the root folder a nested Skill lives in. */
export const bundleName = (row: Pick<RegistrySkill, 'name' | 'path' | 'library'>) => row.library || ((row.path?.split('/').length ?? 0) > 4 ? rootName(row) : undefined)

/** Stable Source key. Uses the recorded source_id, else derives one; Skills without a Source get one key per root, never a shared one. */
export function sourceKey(row: SourceFields): { id: string; label: string } {
  if (row.source_id) return { id: row.source_id, label: row.source_label || row.source_id }
  const { repository } = skillSource(row)
  if (repository?.startsWith('github.com/')) return { id: `github:${repository.slice(11).toLowerCase()}`, label: repository.slice(11) }
  if (repository) return { id: `url:${repository}`, label: repository }
  return { id: `legacy:${rootName(row)}`, label: UNRECORDED_SOURCE }
}
/** Display title: Skills without a recorded Source name their root so groups stay distinct. */
export function sourceTitle(row: SourceFields) {
  const { id, label } = sourceKey(row)
  return id.startsWith('legacy:') ? `${label} · ${rootName(row)}` : label
}

export interface SourceGroup { id: string; title: string; rows: RegistrySkill[]; bundles: Map<string, string[]>; total: number; active: number }
/** Groups the reviewable Inbox roots by Source. `all` supplies sibling counts and Bundle members. */
export function sourceGroups(all: RegistrySkill[], eligible: RegistrySkill[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>()
  const group = (row: RegistrySkill) => {
    const id = sourceKey(row).id
    if (!groups.has(id)) groups.set(id, { id, title: sourceTitle(row), rows: [], bundles: new Map(), total: 0, active: 0 })
    return groups.get(id)!
  }
  const reviewable = new Set(eligible.map(row => row.name))
  const roots = new Map(all.filter(canActivate).map(row => [row.path, row]))
  for (const row of all) {
    if (!canActivate(row)) {
      const root = roots.get(row.path?.split('/').slice(0, 4).join('/'))
      if (root && reviewable.has(root.name)) { const bundles = group(root).bundles; bundles.set(root.name, [...(bundles.get(root.name) || []), row.name]) }
      continue
    }
    const target = group(row)
    target.total++
    if (row.lifecycle === 'active') target.active++
    if (reviewable.has(row.name)) target.rows.push(row)
  }
  return [...groups.values()].filter(item => item.rows.length).sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
}
