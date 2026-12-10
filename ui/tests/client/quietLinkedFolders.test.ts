import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, shallowRef, toRef, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { auditTargetIds, independentInstallTargets } from '../../app/utils/harnessStorage'
import { installChips, INSTALL_CHIP_LEGEND } from '../../app/utils/view/installChips'
import { useSkillCatalog } from '../../app/composables/useSkillCatalog'
import { HELP_TABS } from '../../app/utils/helpTopics'
import AuditMatrix from '../../app/components/installations/AuditMatrix.vue'
import type { AuditSkill } from '../../shared/types/pitbox'

afterEach(() => vi.unstubAllGlobals())
const targets = ['agents', 'pi', 'opencode', 'cursor'].map(id => ({
  id, label: id, destination: '/fixture/' + id, available: true, visible_to: [id],
  ...(id === 'pi' ? { linked_to: 'agents' } : {})
}))
const row: AuditSkill = {
  name: 'demo', status: 'consistent', kind: {}, registry: { lifecycle: 'active' },
  targets: { agents: { kind: 'copy', state: 'in_sync' }, pi: { kind: 'linked', state: 'linked', linked_to: 'agents' }, opencode: { kind: 'copy', state: 'linked' }, cursor: { kind: 'missing' } }
}

it('omits linked target metadata even before per-Skill audit rows arrive', () => {
  expect(auditTargetIds({ install_targets: targets })).toEqual(['agents', 'opencode', 'cursor'])
  expect(independentInstallTargets(targets).map(target => target.id)).toEqual(['agents', 'opencode', 'cursor'])
})
it('omits linked audit entries from columns, management targets and logos', () => {
  expect(auditTargetIds({ install_targets: targets, skills: [row] })).toEqual(['agents', 'cursor'])
  expect(independentInstallTargets(targets, [row]).map(target => target.id)).toEqual(['agents', 'cursor'])
  expect(installChips(row, targets.map(target => target.id)).map(chip => [chip.harness, chip.state])).toEqual([['agents', 'in_sync'], ['cursor', 'not_installed']])
  expect(installChips({ ...row, targets: undefined, kind: { pi: 'linked' } }, ['agents', 'pi']).map(chip => chip.harness)).toEqual(['agents'])
})
it('keeps genuine missing targets and unchecked logos', () => {
  expect(installChips(undefined, ['pi'])).toMatchObject([{ harness: 'pi', state: 'unknown' }])
  expect(independentInstallTargets([...targets, { ...targets[0]!, id: 'unavailable', available: false }], [row]).map(target => target.id)).toEqual(['agents', 'cursor'])
})
it('renders no linked matrix columns even with an unfiltered target list', async () => {
  vi.stubGlobal('useLazyFetch', () => ({ data: ref(null) })); vi.stubGlobal('computed', computed); vi.stubGlobal('ref', ref)
  const app = createSSRApp(AuditMatrix, { rows: [row], harnesses: ['agents', 'pi', 'opencode', 'cursor'] })
  for (const name of ['NuxtLink', 'UButton', 'UBadge', 'UIcon', 'UTooltip']) app.component(name, { props: ['label', 'color'], setup: (p: any, { slots }: any) => () => h('span', [p.label, slots.default?.()]) })
  const html = await renderToString(app)
  expect(html).toContain('General agents')
  expect(html).toContain('Grok Build')
  expect(html).not.toContain('aria-label="Pi"')
  expect(html).not.toContain('aria-label="OpenCode"')
  expect(html).not.toContain('Same folder')
})
it('explains linked folders once in Agents and folders, outside the state legend', () => {
  const guide = HELP_TABS.find(tab => tab.value === 'agents')!
  expect(guide.sections.flatMap(section => section.body || []).join(' ')).toContain('An agent folder that links to another target is shown under that target.')
  expect(INSTALL_CHIP_LEGEND.some(item => item.state === 'linked')).toBe(false)
})

it('uses the same independent targets in catalog logos and Installed in filters', () => {
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, toRef, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  const audit = ref({ install_targets: targets, skills: [row] })
  vi.stubGlobal('useLazyFetch', (url: string) => ({
    data: url === '/api/harness-audit' ? audit : ref(url === '/api/registry' ? { skills: [{ name: 'demo', installed_in: ['agents', 'pi', 'opencode'] }] } : { packs: [] }),
    pending: ref(false), error: ref(null), refresh: async () => {}
  }))
  const catalog = useSkillCatalog()
  expect(catalog.harnesses.value).toEqual(['agents', 'cursor'])
  expect(catalog.rows.value[0]!.installed_in).toEqual(['agents'])
  audit.value = { install_targets: targets, skills: [] }
  expect(catalog.rows.value[0]!.installed_in).toEqual(['agents', 'opencode'])
})
