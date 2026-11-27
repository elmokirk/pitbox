import { canActivate } from './view/skillPath'
import type { ActionIntent, RegistrySkill } from '#shared/types/pitbox'

export interface SkillMenuContext { selected: boolean }

export function skillMenuItems(skill: RegistrySkill, context: SkillMenuContext, on: {
  toggle: () => void
  install: () => void
  action: (intent: ActionIntent) => void
}) {
  return [
    [{ label: 'Read Skill', icon: 'i-lucide-file-text', to: `/skills/${encodeURIComponent(skill.name)}` },
      { label: context.selected ? 'Remove from selection' : 'Select Skill', icon: 'i-lucide-layers', onSelect: on.toggle }],
    [{ label: 'Manage in agents', icon: 'i-lucide-download', onSelect: on.install },
      ...(skill.lifecycle === 'inbox' && canActivate(skill) ? [{ label: 'Activate this Skill', icon: 'i-lucide-circle-play', onSelect: () => on.action({ kind: 'activate', name: skill.name }) }] : []),
      ...(skill.lifecycle === 'active' ? [{ label: 'Turn off in all agents', icon: 'i-lucide-circle-pause', color: 'error' as const, onSelect: () => on.action({ kind: 'deactivate', names: [skill.name] }) }] : [])]
  ]
}