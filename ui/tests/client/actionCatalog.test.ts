import { describe, expect, it } from 'vitest'
import { actionCatalog, missingFromRegistry, type SkillAction, type SkillActionSkill } from '../../app/utils/actionCatalog'

const skills: SkillActionSkill[] = [
  { name: 'alpha-skill', lifecycle: 'active' },
  { name: 'beta-skill', lifecycle: 'active' },
  { name: 'candidate-skill', lifecycle: 'inbox' },
]
const activeNames = ['alpha-skill', 'beta-skill']

describe('actionCatalog', () => {
  it('every catalog entry has non-empty id, icon, title, description and an availability/trigger pair', () => {
    for (const action of actionCatalog) {
      expect(action.id.trim()).toBeTruthy()
      expect(action.icon.trim()).toBeTruthy()
      expect(action.title.trim()).toBeTruthy()
      expect(action.description.trim()).toBeTruthy()
      expect(typeof action.availability).toBe('function')
      expect(typeof action.trigger).toBe('function')
    }
  })

  it('exposes the Pack, manage, staged activation, tag and remove actions', () => {
    expect(actionCatalog.map(action => action.id)).toEqual(['packWizard', 'install', 'activateSelected', 'editTags', 'remove'])
  })

  it('packWizard is disabled at 0 selected with a reason and enabled at 2', () => {
    const zero = actionCatalog.find(action => action.id === 'packWizard')!
    expect(zero.availability([], skills)).toEqual({ enabled: false, reason: 'Select at least one Skill' })
    expect(zero.availability(activeNames, skills).enabled).toBe(true)
  })

  it('opens Manage in agents for staged Skills so the matrix can explain activation', () => {
    const install = actionCatalog.find(action => action.id === 'install')!
    expect(install.title).toBe('Manage in agents')
    expect(install.availability(['alpha-skill', 'candidate-skill'], skills)).toEqual({ enabled: true })
  })

  it('every action is disabled when the selection contains names missing from the registry', () => {
    for (const action of actionCatalog) {
      const state = action.availability(['alpha-skill', 'ghost-skill'], skills)
      expect(state.enabled).toBe(false)
      expect(state.reason).toBeTruthy()
    }
    expect(missingFromRegistry(['ghost-skill'], skills)).toEqual(['ghost-skill'])
  })

  it('is extensible: a pushed test action with the same shape renders through the same availability path', () => {
    const extended = [...actionCatalog]
    const testAction: SkillAction = {
      id: 'testAction',
      icon: 'i-lucide-flask-conical',
      title: 'Test Action',
      description: 'Proves new entries work without further wiring.',
      capabilities: ['One bullet'],
      availability: (selected, rows) => (selected.length >= 2 && !missingFromRegistry(selected, rows).length ? { enabled: true } : { enabled: false, reason: 'Needs two known Skills' }),
      trigger: () => undefined,
    }
    extended.push(testAction)
    expect(extended).toHaveLength(actionCatalog.length + 1)
    expect(testAction.availability(activeNames, skills).enabled).toBe(true)
    expect(testAction.availability(['alpha-skill'], skills).reason).toBe('Needs two known Skills')
  })

  it('trigger routes through the context host provides (no direct mutations)', () => {
    const calls: string[] = []
    const ctx = {
      selected: activeNames,
      openPackWizard: () => calls.push('wizard'),
      preview: (intent: { kind: string; names?: string[] }) => calls.push(`preview:${intent.kind}:${intent.names?.join(',')}`),
      installOpen: () => calls.push('install'),
    }
    for (const id of ['packWizard', 'install'] as const) {
      actionCatalog.find(action => action.id === id)!.trigger(ctx)
    }
    expect(calls).toEqual(['wizard', 'install'])
  })
})
it('Activate selected availability and ignored-note selection', () => {
  const action = actionCatalog.find(action => action.id === 'activateSelected')!
  expect(action.availability(activeNames, skills).enabled).toBe(false)
  expect(action.availability(['alpha-skill', 'candidate-skill'], skills).enabled).toBe(true)
  let selected: string[] = []
  action.trigger({ selected: ['alpha-skill', 'candidate-skill'], activateSelected: names => { selected = names }, openPackWizard: () => {}, preview: () => {}, installOpen: () => {} })
  expect(selected).toEqual(['alpha-skill', 'candidate-skill'])
})
