import type { RegistrySkill } from '#shared/types/pitbox'

export function sourceDate(skill: Pick<RegistrySkill, 'changed_at' | 'ingested_at'>) {
  if (skill.changed_at) return skill.changed_at.slice(0, 10)
  return skill.ingested_at ? `imported ${skill.ingested_at.slice(0, 10)}` : ''
}
