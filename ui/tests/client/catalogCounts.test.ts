import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import Catalog from '../../app/pages/index.vue'
import { useSkillCatalog } from '../../app/composables/useSkillCatalog'

vi.mock('../../app/composables/useSkillCatalog', () => ({ useSkillCatalog: vi.fn() }))
vi.mock('../../app/composables/useSkillSelection', () => ({ useSkillSelection: () => ({ names: ref([]) }) }))
afterEach(() => vi.unstubAllGlobals())

it.each([1, 2])('renders the catalog count for %i agents', async count => {
  for (const [name, value] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useLazyFetch', () => ({ data: ref(null) }))
  vi.stubGlobal('useActionPlan', () => ({ phase: ref('idle'), plan: ref(null), receipt: ref(null), error: ref('') }))
  vi.mocked(useSkillCatalog).mockReturnValue({
    rows: ref([{ name: 'sample', installed_in: ['codex', 'cursor'].slice(0, count) }]), result: ref({ total: count, groups: [] }), harnesses: ref(Array(count).fill('codex')),
    auditState: ref('stale'), sourceQuery: ref(''), query: ref(''), facets: { areas: [], tags: [], lifecycle: '', installed: '' }, areas: ref([]), tags: ref([]),
    auditRows: ref(null), data: ref({ stale: true, generated: new Date().toISOString() }), refreshing: ref(false), pending: ref(true), error: ref(null), refreshError: ref(''),
    searchError: ref(''), searching: ref(true), changeFilter() {}
  } as unknown as ReturnType<typeof useSkillCatalog>)
  const app = createSSRApp(Catalog)
  const stub = { setup: (_: unknown, { slots }: any) => () => h('div', slots.default?.()) }
  for (const name of ['UButton', 'UTooltip', 'UInput', 'UPopover', 'UBadge', 'UCheckbox', 'USelect', 'UIcon', 'UAlert', 'UDropdownMenu', 'UModal']) app.component(name, stub)
  const html = await renderToString(app)
  expect(html).toContain(`installed in ${count} ${count === 1 ? 'agent' : 'agents'}`)
  expect(html).toContain('Updated just now')
  expect(html).not.toContain('Installed copies changed')
  expect(html).not.toContain('Installation check failed')
  expect(html).toContain(`${count} ${count === 1 ? 'skill' : 'skills'}`)
  expect(html).not.toContain('1 tools')
})
