/** Limits and patterns shared by the server, composables and utils. */
export { isSkillName, SKILL_NAME_PATTERN, SKILL_NAME_RE } from '../../scripts/lib/skill-name.mjs'

export const PLAN_REF_RE = /^[0-9a-f]{64}$/
export const MAX_UPLOAD = 10 * 1024 * 1024
// Zip or .skill archives staged in ingest/raw; the lookahead keeps ".." out of the name.
export const STAGED_NAME_RE = /^(?!.*\.\.)[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\.(zip|skill)$/i
export const PAGE_SIZE = 50
