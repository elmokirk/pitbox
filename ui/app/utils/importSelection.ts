import { isSkillName } from '#shared/constants'

export function importSelection(source: string, skill: string, rename: string) {
  if (skill && !isSkillName(skill) || rename && !isSkillName(rename)) throw new Error('Use lowercase letters and digits separated by single hyphens, up to 128 characters.')
  return { source, ...(skill ? { skill } : {}), ...(rename ? { rename } : {}) }
}
