import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { installationState, statusOptions } from '../../app/utils/installationHealth'
import { changedLabels } from '../../app/utils/skillTags'
import { actionCatalog } from '../../app/utils/actionCatalog'
import { AREAS, HELP_TABS, INSTALLATION_HINTS } from '../../app/utils/helpTopics'
import { INSTALLATION_STATES } from '../../app/utils/installationHealth'
import type { AuditSkill } from '../../shared/types/pitbox'

const source = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
const visible = { agents: ['codex', 'cursor', 'github-copilot', 'opencode', 'pi'], pi: ['pi'], cursor: ['cursor'], 'claude-code': ['claude-code'] }
const row = (targets: Record<string, string>, declared: string[]): AuditSkill => ({
  name: 'demo', status: 'partial', kind: {}, registry: { lifecycle: 'active', targets: declared },
  targets: Object.fromEntries(Object.entries(targets).map(([id, kind]) => [id, { kind, visible_to: visible[id as keyof typeof visible] }]))
})

describe('Round 7', () => {
  it('flags Missing only for declared harnesses that no installed folder serves', () => {
    const viaAgents = row({ agents: 'copy', pi: 'missing', cursor: 'missing', 'claude-code': 'missing' }, ['pi', 'claude-code'])
    expect(installationState(viaAgents, 'pi').key).toBe('not_installed')
    expect(installationState(viaAgents, 'cursor').key).toBe('not_installed')
    expect(installationState(viaAgents, 'claude-code').key).toBe('missing')
    const nothing = row({ agents: 'missing', pi: 'missing', 'claude-code': 'missing' }, ['pi'])
    expect(installationState(nothing, 'pi').key).toBe('missing')
    expect(installationState(nothing, 'agents').key).toBe('missing')
    expect(installationState(nothing, 'claude-code').key).toBe('not_installed')
    const complete = row({ agents: 'copy', 'claude-code': 'copy', pi: 'missing' }, ['pi', 'claude-code'])
    expect(statusOptions([complete], '', ['agents', 'claude-code', 'pi']).find(option => option.key === 'missing')!.count).toBe(0)
  })

  it('sends only changed, trimmed tag lists for review', () => {
    expect(changedLabels({ a: ['x'], b: [] }, { a: ['x'], b: [] })).toBeNull()
    expect(changedLabels({ a: ['x'], b: [] }, { a: [' x ', 'y', 'y'], b: [] })).toEqual({ a: ['x', 'y'] })
    expect(changedLabels({ a: ['x'] }, { a: [] })).toEqual({ a: [] })
  })

  it('offers Edit tags for single and bulk selections and in the Skill page', () => {
    const editTags = actionCatalog.find(action => action.id === 'editTags')!
    expect(editTags.availability(['a', 'b'], [{ name: 'a' }, { name: 'b' }]).enabled).toBe(true)
    expect(editTags.availability([], []).enabled).toBe(false)
    expect(source('app/pages/index.vue')).toContain('<TagEditorDialog')
    expect(source('app/components/skills/SkillReaderContent.vue')).toContain('<TagEditorDialog')
    expect(source('app/components/skills/TagEditorDialog.vue')).toContain("kind: 'editLabels'")
  })

  it('opens a tabbed guide with section navigation from the sidebar, covering every Area and state', () => {
    const categories = source('../scripts/lib/workspace.mjs').match(/CATEGORIES=\[([^\]]+)\]/)![1]!.split(',').map(value => value.trim().replace(/'/g, ''))
    expect(AREAS.map(([area]) => area).sort()).toEqual([...categories].sort())
    expect(HELP_TABS.length).toBeGreaterThanOrEqual(4)
    for (const tab of HELP_TABS) expect(new Set(tab.sections.map(section => section.id)).size).toBe(tab.sections.length)
    expect(Object.keys(INSTALLATION_STATES).filter(key => key !== 'linked').every(key => INSTALLATION_HINTS[key])).toBe(true)
    const dialog = source('app/components/HelpCenterDialog.vue')
    expect(dialog).toContain('<UTabs')
    expect(dialog).toContain('class="help-nav"')
    expect(source('app/layouts/default.vue')).toContain('<HelpCenterDialog')
    expect(source('app/layouts/default.vue')).not.toContain('<UPopover')
  })
})
