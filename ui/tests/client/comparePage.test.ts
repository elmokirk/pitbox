import { afterEach, expect, it, vi } from 'vitest'
import { computed, ref, watch, createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import ComparePage from '../../app/pages/audit/[name].vue'
vi.mock('../../app/components/actions/ActionPlanDialog.vue', () => ({ default: { render: () => null } }))
afterEach(() => vi.unstubAllGlobals())
it('opens on a supported copy, labels legacy Codex honestly and names the Skill in the heading and title', async () => {
  const head = vi.fn()
  let selected = ''
  const legacy = '/fixture/.codex/skills/demo', supported = '/fixture/.agents/skills/demo'
  for (const [key, value] of Object.entries({ ref, computed, watch, useRoute: () => ({ params: { name: 'demo' }, query: {} }), useHead: head, useActionPlan: () => ({}), useLazyFetch: (url: string, options: any) => {
    if (url === '/api/diff') selected = options.query.value.path
    return { data: ref(url === '/api/diff' ? null : { install_targets: [{ id: 'agents', destination: '/fixture/.agents/skills' }], skills: [{ name: 'demo', kind: {}, targets: { agents: { kind: 'copy', state: 'in_sync' } }, registry: { lifecycle: 'active' }, copies: [{ path: legacy, tool: 'codex, claude-code, opencode, pi, github-copilot, cursor' }, { path: supported, tool: 'agents' }] }] }), pending: ref(false), error: ref(null), refresh: vi.fn() }
  } })) vi.stubGlobal(key, value)
  const app = createSSRApp({ async setup() { return () => h(ComparePage) } })
  app.component('USelect', { props: ['items'], setup: (p: any) => () => h('div', p.items.map((item: any) => item.label).join('|')) })
  app.component('UFormField', { setup: (_: unknown, { slots }: any) => () => h('div', slots.default?.()) })
  for (const name of ['UBadge', 'UButton', 'NuxtLink']) app.component(name, { setup: (_: unknown, { slots }: any) => () => h('div', slots.default?.()) })
  const html = await renderToString(app)
  expect(selected).toBe(supported)
  expect(html).toContain('Codex (legacy folder)')
  expect(html).not.toContain('codex, claude-code')
  expect(html).toMatch(/<h1[^>]*>demo<\/h1>/)
  expect(head).toHaveBeenCalledWith({ title: 'demo · Pitbox' })
})

it('shows the Compare shell and loading state immediately while the selected Skill audit is pending', async () => {
  const fetch = vi.fn(() => ({ data: ref(null), pending: ref(true), error: ref(null), refresh: vi.fn() }))
  for (const [key, value] of Object.entries({ ref, computed, watch, useRoute: () => ({ params: { name: 'demo' }, query: {} }), useHead: () => {}, useActionPlan: () => ({}), useLazyFetch: fetch, useFetch: fetch })) vi.stubGlobal(key, value)
  const app = createSSRApp(ComparePage)
  for (const name of ['UBadge', 'UFormField', 'UButton', 'USkeleton']) app.component(name, { render: () => null })
  app.component('NuxtLink', { setup: (_: unknown, { slots }: any) => () => h('a', slots.default?.()) })
  const html = await renderToString(app)
  expect(html).toMatch(/<h1[^>]*>demo<\/h1>/)
  expect(html).toContain('Checking installed copies')
  expect(html).not.toContain('Skill is not in the current audit')
  expect(fetch).toHaveBeenCalledWith('/api/harness-audit', expect.objectContaining({ query: { name: 'demo' } }))
})

it('shows an invalid workspace repair state and no foreign adoption or empty comparison', async () => {
  const message = 'Invalid workspace Skill "demo": invalid skill.yaml. Repair the selected Skill metadata, then run pitbox validate and retry Compare.'
  for (const [key, value] of Object.entries({ ref, computed, watch, useRoute: () => ({ params: { name: 'demo' }, query: {} }), useHead: () => {}, useActionPlan: () => ({}), useLazyFetch: (url: string) => ({ data: ref(null), pending: ref(false), error: ref(url === '/api/harness-audit' ? { data: { data: { errors: [{ message }] } } } : null), refresh: vi.fn() }) })) vi.stubGlobal(key, value)
  const app = createSSRApp(ComparePage)
  for (const name of ['UBadge', 'NuxtLink']) app.component(name, { setup: (_: unknown, { slots }: any) => () => h('div', slots.default?.()) })
  const html = await renderToString(app)
  expect(html).toContain('Invalid workspace Skill')
  expect(html).toContain('Repair the selected Skill metadata')
  expect(html).toContain('pitbox validate')
  expect(html).not.toContain('Bring this copy into the workspace')
  expect(html).not.toContain('No workspace copy')
})
