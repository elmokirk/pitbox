/** Only a governed bundle root can be activated, including one deactivated in place. */
export function canActivate(skill: { path?: string | null }) {
  return skill.path?.split('/').length === 4
}

export function isInboxRoot(skill: { path?: string | null; lifecycle?: string | null }) {
  return skill.lifecycle === 'inbox' && !!skill.path?.startsWith('skills/inbox/') && canActivate(skill)
}
