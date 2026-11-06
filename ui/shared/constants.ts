/** Limits and patterns shared by the server, composables and utils. */
export const PLAN_REF_RE = /^[0-9a-f]{64}$/
export const MAX_UPLOAD = 10 * 1024 * 1024
// Zip or .skill archives staged in ingest/raw; the lookahead keeps ".." out of the name.
export const STAGED_NAME_RE = /^(?!.*\.\.)[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\.(zip|skill)$/i
export const PAGE_SIZE = 50
// String form for the HTML pattern attribute; the regex below is the same rule anchored.
export const SKILL_NAME_PATTERN = '[a-z0-9]+(-[a-z0-9]+)*'
export const SKILL_NAME_RE = new RegExp(`^${SKILL_NAME_PATTERN}$`)

export function isSkillName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && SKILL_NAME_RE.test(value)
}
