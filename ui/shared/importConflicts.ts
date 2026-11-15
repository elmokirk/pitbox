import { isSkillName } from './constants'

export interface ImportConflicts {
  unit_count: number
  name_count: number
  items: Array<{ unit_name: string | null; name: string; role: 'root' | 'member'; existing_name: string }>
  omitted: number
}

/** Reconstruct the small public conflict contract; never forward a CLI data object. */
export function importConflicts(value: unknown): ImportConflicts | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const v = value as Record<string, unknown>
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000
  if (!count(v.unit_count) || !count(v.name_count) || !count(v.omitted) || v.unit_count > v.name_count || !Array.isArray(v.items) || v.items.length > 20 || v.items.length + v.omitted !== v.name_count) return
  const items: ImportConflicts['items'] = []
  for (const item of v.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || (item.unit_name !== null && !isSkillName(item.unit_name)) || !isSkillName(item.name) || item.name !== item.existing_name || !['root', 'member'].includes(item.role)) return
    items.push({ unit_name: item.unit_name, name: item.name, role: item.role, existing_name: item.existing_name })
  }
  return { unit_count: v.unit_count, name_count: v.name_count, items, omitted: v.omitted }
}
