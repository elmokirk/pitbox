import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import Audit from '../../app/pages/audit/index.vue'

afterEach(() => vi.unstubAllGlobals())
async function render(status = 'registry-only', present: string[] = [], pending = false, initial = false, targets = {}) {
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, watch, useRoute: () => ({ query: {} }) })) vi.stubGlobal(name, value)
  const targetIds = [...new Set(['pi', ...present, ...Object.keys(targets)])]
  vi.stubGlobal('useLazyFetch', (url: string) => url === '/api/doctor' ? { data: ref(null), pending: ref(false), error: ref(null), refresh() {} } : ({ data: ref(initial ? null : { skills: [{ name: 'example', status, present, kind: {}, ...(Object.keys(targets).length ? { targets } : {}), registry: { lifecycle: 'active' } }], install_targets: targetIds.map(id => ({ id, label: id, available: true, destination: '', visible_to: [id] })), harnesses: {} }), pending: ref(pending), error: ref(null), refresh() {} }))
  vi.stubGlobal('useActionPlan', () => ({ phase: ref('idle'), plan: ref(null), receipt: ref(null), error: ref('') }))
  const app = createSSRApp(Audit)
  const stub = { props: ['label'], setup: (props: { label?: string }, { slots }: any) => () => h('div', [props.label, slots.default?.()]) }
  for (const name of ['UButton', 'UTooltip', 'UInput', 'USelect', 'UModal', 'UIcon', 'UAlert', 'UBadge', 'NuxtLink']) app.component(name, stub)
  return renderToString(app)
}

it('explains a fresh Needs attention view and points to Install', async () => {
  const html = await render()
  expect(html).toContain('Nothing is installed in your agents yet')
  expect(html).toContain('Manage in agents')
  expect(html).toContain('row menu')
  expect(html).toContain('to="/"')
})

it('uses the singular result count for one audit finding', async () => {
  const html = await render('invalid-install', [], false, false, { pi: { kind: 'invalid', state: 'invalid' } })
  expect(html).toContain('1 result<')
  expect(html).not.toContain('1 results')
})

it('offers a filter reset when installed copies do not match', async () => {
  const html = await render('consistent', ['codex'])
  expect(html).toContain('Clear filters')
  expect(html).toContain('choose All states')
})

it('reserves a full-width mobile search row before installation filters', async () => {
  expect(await render()).toContain('installation-search w-full sm:flex-1')
})


it('explains initial audit progress alongside the table skeleton', async () => {
  const html = await render('registry-only', [], true, true)
  expect(html).toContain('Auditing installed Skills in all agent folders...')
  expect(html).toContain('data-shape="table"')
})

it('keeps the previous audit visible and dimmed during a refresh', async () => {
  const html = await render('invalid-install', [], true, false, { pi: { kind: 'invalid', state: 'invalid' } })
  expect(html).toMatch(/role="status"[^>]*>[\s\S]*?Refreshing<span> · Previous result<\/span>/)
  expect(html).toContain('Previous result — verification pending. Refresh to verify current installations.')
  expect(html).toContain('aria-busy="true"')
  expect(html).toContain('opacity-50')
  expect(html).toContain('1 result')
  expect(html).toContain('Invalid Skill folder')
  expect(html).toContain('to="/skills/example"')
  expect(html).not.toContain('data-shape="table"')
})
