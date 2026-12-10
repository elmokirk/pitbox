import { afterEach, expect, it, vi } from 'vitest'
import { computed, ref, createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import AuditMatrix from '../../app/components/installations/AuditMatrix.vue'
import { installationState, rowAction, statusOptions } from '../../app/utils/installationHealth'
import type { AuditSkill } from '../../shared/types/pitbox'
afterEach(() => vi.unstubAllGlobals())
const row = (extra: Partial<AuditSkill> = {}): AuditSkill => ({ name: 'demo', status: 'consistent', kind: {}, registry: { lifecycle: 'active', targets: ['pi'] }, targets: { agents: { kind: 'copy' }, pi: { kind: 'missing' } }, ...extra })
it('maps per-target health and chooses the worst row action', () => {
  const skill = row()
  expect(installationState(skill, 'agents')).toMatchObject({ key: 'in_sync', color: 'success' })
  expect(installationState(skill, 'pi')).toMatchObject({ key: 'missing', color: 'neutral' })
  expect(rowAction(skill, ['agents', 'pi'])).toBe('Manage in agents')
  const conflict = row({ targets: { agents: { kind: 'copy', drift: { kind: 'content' } }, pi: { kind: 'missing' } } })
  expect(rowAction(conflict, ['agents', 'pi'])).toBe('Compare')
  expect(rowAction(row({ status: 'ungoverned', registry: {} }), ['agents'])).toBe('Bring into workspace')
  expect(rowAction(skill, ['agents'])).toBe('')
  expect(rowAction(row({ registry: {}, targets: { agents: { kind: 'invalid', state: 'invalid' } } }), ['agents'])).toBe('')
  expect(installationState(row({ registry: { lifecycle: 'inbox' } }), 'pi').label).toBe('Not installed')
})
it('counts status filters after search and target selection', () => {
  const options = statusOptions([row(), row({ name: 'conflict', targets: { agents: { kind: 'copy', drift: { kind: 'content' } } } })], 'demo', ['agents', 'pi'])
  expect(options.find(o => o.value === 'missing')?.count).toBe(1)
  expect(options.find(o => o.value === 'differs')?.count).toBe(0)
})
it('renders a calm linked table with coloured badges and no paths or inline copy choices', async () => {
  vi.stubGlobal('useLazyFetch', () => ({ data: ref({ skills: [{ name: 'demo', enabled: false }] }) })); vi.stubGlobal('computed', computed); vi.stubGlobal('ref', ref)
  const app = createSSRApp(AuditMatrix, { rows: [row({ targets: { agents: { kind: 'copy', drift: { kind: 'content' } } }, realpaths: ['/private/copy'] })], harnesses: ['agents'] })
  for (const name of ['NuxtLink', 'UButton', 'UBadge', 'UIcon', 'UTooltip']) app.component(name, { props: ['label', 'color', 'to'], setup: (p: any, { slots }: any) => () => h('span', { 'data-color': p.color, 'data-to': p.to }, [p.label, slots.default?.()]) })
  const html = await renderToString(app)
  expect(html).toContain('/skills/demo'); expect(html).toContain('Compare'); expect(html).toMatch(/data-color="warning"[^>]+class="lifecycle"[^>]*>.*?Off/); expect(html).toContain('data-color="warning"')
  expect(html).not.toContain('/private/copy'); expect(html).not.toContain('Choose this copy')
})
