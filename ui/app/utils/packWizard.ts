import { SKILL_NAME_PATTERN, SKILL_NAME_RE } from '#shared/constants'

// Packs follow the Skill naming rule.
export const PACK_NAME_GUIDANCE = 'Use lowercase letters, numbers and hyphens, for example "team-review"'

export const PACK_NAME_PATTERN = SKILL_NAME_PATTERN

export function isValidPackName(value: string) {
  return value.length <= 128 && SKILL_NAME_RE.test(value)
}

/** Copy of the selection so the wizard can edit without touching the live selection state. */
export function initialWizardMembers(selected: string[]) {
  return [...selected]
}

/**
 * The Notes field is purely informational; when the owner types something it is
 * stored in the pack description (the only free-text field packs persist).
 */
export function composePackDescription(description: string, notes: string) {
  const text = description.trim()
  const note = notes.trim()
  if (!note) return text || undefined
  return text ? `${text} (${note})` : note
}