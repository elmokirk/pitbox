import type { ActionIntent } from '#shared/types/pitbox'

export type SkillActionSkill = { name: string; lifecycle?: string | null }

export type SkillActionAvailability = { enabled: boolean; reason?: string }

export type SkillActionContext = {
  selected: string[]
  openPackWizard: (names: string[]) => void
  preview: (intent: ActionIntent) => void
  activateSelected?: (names: string[]) => void
  installOpen: (names: string[]) => void
  editTags?: (names: string[]) => void
}

export type SkillActionId = 'packWizard' | 'install' | 'activateSelected' | 'editTags' | 'remove'

export type SkillAction = {
  id: SkillActionId
  icon: string
  color?: 'error'
  title: string
  description: string
  capabilities?: string[]
  availability: (selected: string[], skills: SkillActionSkill[]) => SkillActionAvailability
  trigger: (ctx: SkillActionContext) => void
}

export function missingFromRegistry(selected: string[], skills: SkillActionSkill[]) {
  const known = new Set(skills.map(skill => skill.name))
  return selected.filter(name => !known.has(name))
}

function availabilityForSelection(minimum: number, selected: string[], skills: SkillActionSkill[]): SkillActionAvailability {
  if (selected.length < minimum) return { enabled: false, reason: minimum > 1 ? `Select at least ${minimum} Skills` : 'Select at least one Skill' }
  const missing = missingFromRegistry(selected, skills)
  if (missing.length) return { enabled: false, reason: 'Selection contains Skills missing from the workspace' }
  return { enabled: true }
}

const packWizard: SkillAction = {
  id: 'packWizard',
  icon: 'i-lucide-layers',
  title: 'Save as Pack',
  description: 'Create a curated pack from the selected Skills. Membership only; packs never install, activate or delete.',
  capabilities: ['Membership without installation', 'Overlap check included', 'Name/description editable before review'],
  availability: (selected, skills) => availabilityForSelection(1, selected, skills),
  trigger: ctx => ctx.openPackWizard([...ctx.selected]),
}

const install: SkillAction = {
  id: 'install',
  icon: 'i-lucide-download',
  title: 'Manage in agents',
  description: 'Choose where the selected Skills are installed or removed. Review all changes before confirming.',
  capabilities: ['Review destination paths and observed install modes', 'Every step goes through the plan preview'],
  availability: (selected, skills) => availabilityForSelection(1, selected, skills),
  trigger: ctx => ctx.installOpen([...ctx.selected]),
}

const activateSelected: SkillAction = {
  id: 'activateSelected', icon: 'i-lucide-play', title: 'Activate selected',
  description: 'Review and activate Skills in Inbox. Already active Skills are ignored.',
  availability: (selected, skills) => {
    const base = availabilityForSelection(1, selected, skills)
    return !base.enabled ? base : selected.some(name => skills.some(skill => skill.name === name && skill.lifecycle === 'inbox')) ? { enabled: true } : { enabled: false, reason: 'Select at least one Skill in Inbox' }
  },
  trigger: ctx => ctx.activateSelected?.([...ctx.selected]),
}
const editTags: SkillAction = {
  id: 'editTags', icon: 'i-lucide-tags', title: 'Edit tags',
  description: 'Set your own tags per Skill in one table, or add a tag to all selected. Reviewed before saving.',
  availability: (selected, skills) => availabilityForSelection(1, selected, skills),
  trigger: ctx => ctx.editTags?.([...ctx.selected]),
}
const remove: SkillAction = {
  id: 'remove', icon: 'i-lucide-trash-2', color: 'error', title: 'Remove from workspace',
  description: 'Uninstall managed copies, delete the Skills and drop them from Packs. You review the full list first.',
  availability: (selected, skills) => availabilityForSelection(1, selected, skills),
  trigger: ctx => ctx.preview({ kind: 'remove', names: [...ctx.selected] }),
}
export const actionCatalog: SkillAction[] = [packWizard, install, activateSelected, editTags, remove]
