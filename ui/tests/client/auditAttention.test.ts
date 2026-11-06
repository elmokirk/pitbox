import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import Audit from '../../app/pages/audit/index.vue'

afterEach(() => vi.unstubAllGlobals())
it('counts foreign Skills separately while keeping invalid foreign folders and differences in Needs attention', async () => {
  const skill = (name: string, state: string) => ({ name, status: state === 'foreign' || state === 'invalid' ? 'ungoverned' : 'drifted', kind: {}, targets: { pi: { kind: 'copy', state } } })
  const skills = [skill('foreign-one', 'foreign'), skill('foreign-two', 'foreign'), skill('invalid-foreign', 'invalid'), skill('different', 'differs'), skill('clean', 'in_sync')]
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, watch, useRoute: () => ({ query: {} }) })) vi.stubGlobal(name, value)
  vi.stubGlobal('useLazyFetch', (url: string) => ({ data: ref(url === '/api/doctor' ? null : { skills, install_targets: [{ id: 'pi', label: 'Pi', available: true, destination: '', visible_to: ['pi'] }] }), pending: ref(false), error: ref(null), refresh() {} }))
  vi.stubGlobal('useActionPlan', () => ({ phase: ref('idle'), plan: ref(null), receipt: ref(null), error: ref('') }))
  let filters: any[] = []
  const app = createSSRApp(Audit)
  const stub = { props: ['label'], setup: (props: any, { slots }: any) => () => h('div', [props.label, slots.default?.()]) }
  for (const name of ['UButton', 'UTooltip', 'UInput', 'UModal', 'UIcon', 'UAlert', 'UBadge', 'NuxtLink']) app.component(name, stub)
  app.component('USelect', { props: ['items'], setup: (props: any, { attrs, slots }: any) => {
    if (attrs['aria-label'] === 'Filter findings') filters = props.items
    return () => h('div', slots.default?.())
  } })
  const html = await renderToString(app)
  expect(filters.find(filter => filter.value === 'attention')).toMatchObject({ count: 2 })
  expect(filters.find(filter => filter.value === 'foreign')).toMatchObject({ label: 'Not in workspace', count: 2, color: 'info' })
  expect(filters.find(filter => filter.value === 'all')).toMatchObject({ count: 5 })
  expect(html).toContain('Not in workspace (2)')
  expect(html).toContain('2 results')
  expect(html).toContain('invalid-foreign')
  expect(html).toContain('different')
  expect(html).not.toContain('foreign-one')
  expect(html).not.toContain('foreign-two')
})
