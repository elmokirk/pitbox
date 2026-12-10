import { SKILL_NAME_PATTERN, SKILL_NAME_RE } from '#shared/constants'

export const PACK_NAME_GUIDANCE = 'Use lowercase letters, numbers and hyphens, for example "team-review"'

export const PACK_NAME_PATTERN = SKILL_NAME_PATTERN

export function isValidPackName(value: string) {
  return value.length <= 128 && SKILL_NAME_RE.test(value)
}

export function initialWizardMembers(selected: string[]) {
  return [...selected]
}

export function composePackDescription(description: string, notes: string) {
  const text = description.trim()
  const note = notes.trim()
  if (!note) return text || undefined
  return text ? `${text} (${note})` : note
}