import { afterEach, expect, it, vi } from 'vitest'
import { computed, ref, shallowRef, watch } from 'vue'
import { readFileSync } from 'node:fs'
import { useActionPlan } from '../../app/composables/useActionPlan'
import { confirmDiscard, installedEditTargets } from '../../app/utils/skillEdit'

afterEach(() => vi.unstubAllGlobals())
it('save sends the reviewed edit content and plan reference unchanged', async () => {
  for (const [key, value] of Object.entries({ computed, ref, shallowRef, watch })) vi.stubGlobal(key, value)
  const intent = { kind: 'edit', name: 'demo', file: 'SKILL.md', content: '# Changed' } as const
  const fetch = vi.fn().mockResolvedValueOnce({ intent, plan: [{ type: 'edit' }], warnings: [], plan_ref: 'a'.repeat(64) }).mockResolvedValueOnce({ actions: [], warnings: [], errors: [] })
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan()
  await action.preview(intent)
  await action.execute()
  expect(fetch.mock.calls[1]).toEqual(['/api/actions/execute', { method: 'POST', body: { intent, plan_ref: 'a'.repeat(64) } }])
})
it('blocked security reviews cannot execute a save', async () => {
  vi.stubGlobal('shallowRef', shallowRef)
  const fetch = vi.fn().mockResolvedValue({ intent: { kind: 'editDescription', name: 'demo', description: 'Trigger' }, plan: [], warnings: [], plan_ref: 'a'.repeat(64), blocked: true })
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan()
  await action.preview({ kind: 'editDescription', name: 'demo', description: 'Trigger' })
  await action.execute()
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('rollout offers exactly the installed physical targets, excluding missing and legacy copies', () => {
  expect(installedEditTargets(['pi', 'agents', 'pi', 'legacy-claude-code', 'absent'])).toEqual(['pi', 'agents'])
})
it('dirty route leave and dialog close use the same discard decision', () => {
  const ask = vi.fn().mockReturnValue(false)
  expect(confirmDiscard(false, ask)).toBe(true);expect(ask).not.toHaveBeenCalled()
  expect(confirmDiscard(true, ask)).toBe(false)
  expect(ask).toHaveBeenCalledWith('Discard your unsaved changes?')
  const reader = readFileSync(new URL('../../app/components/skills/SkillReaderContent.vue', import.meta.url), 'utf8')
  const dialog = readFileSync(new URL('../../app/components/skills/SkillReaderDialog.vue', import.meta.url), 'utf8')
  expect(reader).toContain('onBeforeRouteLeave');expect(reader).toContain('beforeunload')
  expect(dialog).toContain('confirmClose')
})
it('detail sections follow the requested order with Files and Security scan collapsed', () => {
  const source = readFileSync(new URL('../../app/components/skills/SkillReaderContent.vue', import.meta.url), 'utf8').split('<template>')[1]!
  const labels = ['What it does', 'Available in', 'In Packs', '>Files<', 'Security scan', 'Source and provenance']
  for (let i = 1; i < labels.length; i++) expect(source.indexOf(labels[i]!)).toBeGreaterThan(source.indexOf(labels[i - 1]!))
  expect(source).toContain('<UCollapsible');expect(source).not.toMatch(/default-open|:open="true"/)
})

it('edit review and installed-target rollout stay embedded with Back and busy guards', () => {
  const editor = readFileSync(new URL('../../app/components/skills/SkillTextEditor.vue', import.meta.url), 'utf8')
  const reader = readFileSync(new URL('../../app/components/skills/SkillReaderContent.vue', import.meta.url), 'utf8')
  const viewer = readFileSync(new URL('../../app/components/skills/SkillBundleViewer.vue', import.meta.url), 'utf8')
  const dialog = readFileSync(new URL('../../app/components/skills/SkillReaderDialog.vue', import.meta.url), 'utf8')
  expect(editor).toContain('<ActionPlanDialog :action="action" embedded')
  expect(editor).toContain('@back="action.cancel()"')
  expect(editor).toContain('<template v-if=')
  for (const source of [editor, reader, viewer]) expect(source).toContain("emit('busy',")
  expect(dialog).toContain('!busy.value && confirmClose()')
})
