import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, defineComponent, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import PacksWorkspace from '../../app/components/packs/PacksWorkspace.vue'
import PackNextSteps from '../../app/components/packs/PackNextSteps.vue'
import { useActionPlan } from '../../app/composables/useActionPlan'

const buttons: Record<string, any> = {}
let menu: any[] = []
const refs: ReturnType<typeof ref>[] = []
async function render(component: any, props: any = {}) {
  const app = createSSRApp(component, props)
  for (const name of ['UButton', 'UIcon', 'UAlert', 'UBadge', 'UInput', 'UCheckbox', 'UFormField', 'UTooltip']) app.component(name, defineComponent({
    setup: (_, { attrs, slots }) => { if (attrs.label) buttons[String(attrs.label)] = attrs; return () => h('div', [String(attrs.label || ''), slots.default?.()]) }
  }))
  app.component('UModal', defineComponent({ props: ['title', 'description'], setup: (p, { slots }) => () => h('div', [p.title, p.description, slots.body?.(), slots.footer?.()]) }))
  app.component('UDropdownMenu', defineComponent({ props: ['items'], setup: (p, { slots }) => { menu = p.items; return () => h('div', slots.default?.()) } }))
  return renderToString(app)
}
beforeEach(() => {
  vi.stubGlobal('useActionPlan', useActionPlan)
  refs.length = 0
  for (const key of Object.keys(buttons)) delete buttons[key]
  for (const [key, value] of Object.entries({ computed, ref: (value: any) => { const item = ref(value); refs.push(item); return item }, shallowRef, watch })) vi.stubGlobal(key, value)
  vi.stubGlobal('useRoute', () => ({ query: {} }))
  vi.stubGlobal('useState', (_: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useLazyFetch', (url: string) => ({ data: ref(url === '/api/packs' ? { packs: [{ name: 'team-review', members: ['alpha', 'beta'] }] } : { skills: [] }), pending: ref(false), error: ref(null), refresh: vi.fn() }))
})
afterEach(() => vi.unstubAllGlobals())

it('requires a red Pack-only confirmation before preparing the reviewed deletion', async () => {
  const fetch = vi.fn().mockResolvedValue({ plan: [], warnings: [], plan_ref: 'a'.repeat(64), intent: { kind: 'packDelete', name: 'team-review' } })
  vi.stubGlobal('$fetch', fetch)
  const html = await render(PacksWorkspace)
  expect(menu.some(item => item.label === 'Manage in agents')).toBe(true)
  expect(html).toContain('Only the Pack is deleted. Its Skills and their installations stay untouched.')
  menu.find(item => item.label === 'Delete Pack\u2026').onSelect()
  expect(refs.some(item => item.value?.name === 'team-review' && item.value.members.length === 2)).toBe(true)
  expect(fetch).not.toHaveBeenCalled()
  expect(buttons['Confirm deletion'].color).toBe('error')
  buttons['Confirm deletion'].onClick()
  await Promise.resolve()
  expect(fetch).toHaveBeenCalledWith('/api/actions/preview', expect.objectContaining({ body: { intent: { kind: 'packDelete', name: 'team-review' } } }))
})

it('offers install targets and repository export for the saved Pack', async () => {
  const fetch = vi.fn().mockResolvedValue({ harnesses: { per_skill_counts: { codex: 0 } } })
  vi.stubGlobal('$fetch', fetch)
  const html = await render(PackNextSteps, { name: 'team-review', members: ['alpha', 'beta'] })
  expect(html).toContain('saves 2 Skills as a reusable selection')
  expect(html).toContain('Install this Pack in agents')
  expect(html).toContain('Share as repository')
  await buttons['Install this Pack in agents'].onClick()
  expect(readFileSync(new URL('../../app/components/packs/PackNextSteps.vue', import.meta.url), 'utf8')).toContain("emit('install')")
  expect(fetch).not.toHaveBeenCalled() // the shared matrix loads physical targets when mounted
})

it('drops Pack editing instructions when the editor shows results', async () => {
  expect(await render(PacksWorkspace)).toContain('Choose Skills from your collection')
  vi.stubGlobal('useActionPlan', () => ({ phase: ref('finished'), receipt: ref(null), error: ref(''), plan: ref(null) }))
  expect(await render(PacksWorkspace)).not.toContain('Choose Skills from your collection')
})
