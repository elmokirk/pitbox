import { afterEach, expect, it, vi } from 'vitest'
import { computed, createRenderer, createSSRApp, effectScope, h, nextTick, reactive, ref, shallowRef, ssrContextKey, toRef, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { skillSource, filterBySource } from '../../app/utils/skillSource'
import SourceFilter from '../../app/components/skills/SourceFilter.vue'
import { useSkillCatalog } from '../../app/composables/useSkillCatalog'
import { clientComponent } from '../setup/clientComponent'
import SkillTable from '../../app/components/skills/SkillTable.vue'
import SkillReader from '../../app/components/skills/SkillReaderContent.vue'

const sourceUrl = new URL('https://github.com/example/source.git')
sourceUrl.username = 'user'
sourceUrl.password = 'password'
sourceUrl.searchParams.set('token', 'secret')
sourceUrl.hash = 'private'

const rows = [
  { name: 'renamed-tool', origin: 'github', origin_url: sourceUrl.href },
  { name: 'zip-tool', origin: 'zip', origin_url: 'C:/private/archive.zip' },
  { name: 'local-tool', origin: 'harness-adoption' },
  { name: 'unknown-tool', origin: null },
  { name: 'similar-name', origin: 'github', origin_url: 'https://github.com/elsewhere/source' }
]
afterEach(() => vi.unstubAllGlobals())
it('uses recorded repository identity, strips URL credentials and tokens, and labels ZIP/local/unknown truthfully', () => {
  const url = new URL(rows[0].origin_url!)
  expect([url.username, url.password, url.search, url.hash]).toEqual(['user', 'password', '?token=secret', '#private'])
  expect(skillSource(rows[0])).toEqual({ label: 'Repository · github.com/example/source', repository: 'github.com/example/source', href: 'https://github.com/example/source' })
  expect(skillSource(rows[1])).toEqual({ label: 'ZIP archive' })
  expect(skillSource(rows[2])).toEqual({ label: 'Local copy · repository unknown' })
  expect(skillSource(rows[3])).toEqual({ label: 'Source not recorded' })
  expect(filterBySource(rows, 'EXAMPLE/source').map(row => row.name)).toEqual(['renamed-tool'])
  expect(filterBySource(rows, 'secret')).toEqual([])
  expect(filterBySource(rows, '')).toEqual(rows)
  expect(skillSource({ name: 'bad', origin_url: 'javascript:alert(1)' }).href).toBeUndefined()
})
it('renders an explicit source filter and its clear action', async () => {
  const app = createSSRApp(SourceFilter, { modelValue: 'example/source' })
  app.component('UFormField', { props: ['label', 'description'], setup: (p: any, { slots }: any) => () => h('label', [p.label, p.description, slots.default?.()]) })
  app.component('USelect', { setup: () => () => h('select') })
  app.component('UButton', { props: ['label'], setup: (p: any) => () => h('button', p.label) })
  const html = await renderToString(app)
  expect(html).toContain('aria-label="Source"');expect(html).toContain('Clear source filter')
})
it('renders safe recorded origins in the existing table and reader, including a repository-filter link', async () => {
  for (const [key, value] of Object.entries({ computed, ref, shallowRef, watch })) vi.stubGlobal(key, value)
  vi.stubGlobal('useState', () => ref(['name', 'source']))
  vi.stubGlobal('useLazyFetch', (url: string) => ({ data: ref(url === '/api/skill-detail' ? { ...rows[0], source_url: rows[0].origin_url, skill_md: '# Synthetic' } : null), pending: ref(false), error: ref(null) }))
  const apps = [
    createSSRApp(SkillTable, { rows: rows.slice(0, 4), selected: [], auditRows: null, harnesses: [], phrase: '', descriptionOnly: false, ctx: {} }),
    createSSRApp(SkillReader, { name: rows[0].name, standalone: true })
  ]
  for (const app of apps) {
    app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots }: any) => () => h('a', { 'data-to': JSON.stringify(p.to) }, slots.default?.()) })
    for (const name of ['UButton', 'UBadge', 'UCheckbox', 'UIcon', 'UTooltip', 'UDropdownMenu', 'UCollapsible']) app.component(name, { setup: (_: unknown, { slots }: any) => () => h('span', slots.default?.()) })
  }
  const table = await renderToString(apps[0]), reader = await renderToString(apps[1])
  for (const html of [table, reader]) {
    expect(html).toContain('href="https://github.com/example/source"')
    expect(html).toContain('Repository · github.com/example/source')
    expect(html).not.toMatch(/password|token=|secret|#private|C:\/private/)
  }
  expect(table).toContain('ZIP archive');expect(table).toContain('Local copy · repository unknown')
  expect(reader).toContain('Find Skills from this Source')
  expect(reader).toContain('&quot;source&quot;:&quot;github.com/example/source&quot;')
})
it('filters the loaded catalog and clears without a CLI search or ranking change', async () => {
  for (const [key, value] of Object.entries({ computed, ref, shallowRef, toRef, watch, reactive })) vi.stubGlobal(key, value)
  const route = reactive({ query: { source: '' } })
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useState', (_: string, init: () => unknown) => ref(init()))
  const fetch = vi.fn();vi.stubGlobal('$fetch', fetch)
  vi.stubGlobal('useLazyFetch', (url: string) => ({ data: ref(url === '/api/registry' ? { skills: rows } : null), pending: ref(false), error: ref(null), refresh: vi.fn() }))
  const scope = effectScope(), catalog = scope.run(() => useSkillCatalog())!
  catalog.page.value = 4;catalog.sourceQuery.value = 'example/source';await nextTick()
  expect(catalog.page.value).toBe(1)
  expect(catalog.result.value.skills.map(row => row.name)).toEqual(['renamed-tool'])
  // Drive the actual filter's Clear button against the real catalog state.
  const renderer = createRenderer<any, any>({
    createElement: () => ({ children: [] }), createText: () => ({}), createComment: () => ({}), setText() {}, setElementText() {}, patchProp() {},
    insert(node, parent) { node.parent = parent;parent.children.push(node) }, remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) }, parentNode: node => node.parent, nextSibling: () => null
  })
  const component = clientComponent(SourceFilter, new URL('../../app/components/skills/SourceFilter.vue', import.meta.url))
  const app = renderer.createApp({ setup: () => () => h(component, { modelValue: catalog.sourceQuery.value, 'onUpdate:modelValue': (value: string) => { catalog.sourceQuery.value = value } }) })
  app.provide(ssrContextKey, {})
  let clear!: () => void
  app.component('UFormField', { setup: (_: unknown, { slots }: any) => () => h('div', slots.default?.()) })
  app.component('USelect', { setup: () => () => h('select') })
  app.component('UButton', { setup: (_: unknown, { attrs }: any) => { clear = attrs.onClick;return () => h('button') } })
  app.mount({ children: [] });clear();await nextTick()
  expect(catalog.result.value.total).toBe(rows.length);expect(fetch).not.toHaveBeenCalled()
  app.unmount()
  route.query.source = 'elsewhere/source';await nextTick()
  expect(catalog.result.value.skills.map(row => row.name)).toEqual(['similar-name'])
  scope.stop()
})
