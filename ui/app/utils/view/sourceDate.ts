import type { RegistrySkill } from '#shared/types/pitbox'

/** The upstream change date, else the import date flagged as such; the UI shows the date first in both cases. */
export function sourceDate(skill: Pick<RegistrySkill, 'changed_at' | 'ingested_at'>) {
  if (skill.changed_at) return { date: skill.changed_at.slice(0, 10), imported: false }
  return { date: skill.ingested_at?.slice(0, 10) || '', imported: !!skill.ingested_at }
}
