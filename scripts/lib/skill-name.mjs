export const MAX_SKILL_NAME_LENGTH = 128;
export const SKILL_NAME_PATTERN = '[a-z0-9]+(-[a-z0-9]+)*';
export const SKILL_NAME_RE = new RegExp(`^${SKILL_NAME_PATTERN}$`);

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isSkillName(value) {
  return typeof value === 'string' && value.length <= MAX_SKILL_NAME_LENGTH && SKILL_NAME_RE.test(value);
}

/** One spelling for counts in user-visible text: "1 Skill", "2 Skills", "1 High finding". */
export const countOf = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
