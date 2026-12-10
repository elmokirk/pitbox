import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import Catalog from '../../app/pages/index.vue'
import { useSkillCatalog } from '../../app/composables/useSkillCatalog'

vi.mock('../../app/composables/useSkillCatalog', () => ({ useSkillCatalog: vi.fn() }))
let selectedInboxNames: string[] = []
vi.mock('../../app/composables/useSkillSelection', () => ({ useSkillSelection: () => ({ names: ref([]) }) }))
vi.mock('../../app/composables/useInboxSelection', () => ({ useInboxSelection: () => ({ names: ref(selectedInboxNames) }) }))
afterEach(() => vi.unstubAllGlobals())

type InboxButton = { disabled: boolean, activate: () => void }

async function renderCatalog(count: number, error: unknown = null, phase = 'idle', inbox?: { preview: () => void, button: (button: InboxButton) => void }) {
  for (const [name, value] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  vi.stubGlobal('useLazyFetch', () => ({ data: ref(null) }))
  vi.stubGlobal('useActionPlan', () => ({ phase: ref(phase), progress: ref('done'), plan: ref(null), receipt: ref(null), error: ref(''), preview: inbox?.preview, blockIfWorkspaceUnavailable: () => !!error }))
  const inboxRows = inbox ? Array.from({ length: 320 }, (_, index) => ({ name: `sample-${index}`, lifecycle: 'inbox' })) : []
  selectedInboxNames = inboxRows.map(row => row.name)
  vi.mocked(useSkillCatalog).mockReturnValue({
    group: ref('none'), review: ref(!!inbox), inboxRows: ref(inboxRows), selectionRows: ref(inboxRows),
    filterRows: ref([{ name: 'sample' }]), rows: ref(inbox ? inboxRows : [{ name: 'sample', installed_in: ['codex', 'cursor'].slice(0, count) }]), result: ref({ total: count, groups: [] }), harnesses: ref(Array(count).fill('codex')),
    auditState: ref('stale'), sourceQuery: ref(''), query: ref(''), facets: ref({ areas: [], tags: [], lifecycle: '', installed: '' }), areas: ref([]), tags: ref([]),
    auditRows: ref(null), data: ref(error ? null : { stale: true, generated: new Date().toISOString() }), refreshing: ref(false), loading: ref(false), refreshed: ref(false), error: ref(error), packsError: ref(null), refreshError: ref(''),
    searchError: ref(''), searching: ref(!error), changeFilter() {}
  } as unknown as ReturnType<typeof useSkillCatalog>)
  const app = createSSRApp(Catalog)
  const stub = { setup: (_: unknown, { slots }: any) => () => h('div', slots.default?.()) }
  for (const name of ['UButton', 'UTooltip', 'UInput', 'UPopover', 'UBadge', 'UCheckbox', 'USelect', 'UIcon', 'UDropdownMenu', 'UModal', 'USkeleton']) app.component(name, stub)
  if (inbox) app.component('UButton', {
    props: { label: String, disabled: Boolean },
    setup: (props, { attrs }) => () => {
      if (props.label === 'Activate 320 Skills') {
        inbox.button({ disabled: props.disabled, activate: attrs.onClick as () => void })
      }
      return h('button', { disabled: props.disabled }, props.label)
    }
  })
  app.component('UModal', { props: ['description'], setup: props => () => h('div', props.description) })
  app.component('UAlert', { props: ['description'], render() { return h('div', String(this.description ?? '')) } })
  return renderToString(app)
}

it.each([1, 2])('renders the catalog count for %i agents', async count => {
  const html = await renderCatalog(count)
  expect(html).toContain(`installed in ${count} ${count === 1 ? 'agent' : 'agents'}`)
  expect(html).toContain('Updated just now')
  expect(html).not.toContain('Installed copies changed')
  expect(html).not.toContain('Installation check failed')
  expect(html).toContain(`${count} ${count === 1 ? 'Skill' : 'Skills'}`)
  expect(html).not.toContain('1 tools')
})

it('shows the reason, repair hint and code when a legacy layout blocks loading Skills', async () => {
  const message = 'Legacy workspace layout found.'
  const hint = 'Move governed Skills to skills/inbox, then run pitbox validate.'
  const html = await renderCatalog(0, {
    message: 'CLI rejected the operation; refresh and preview again',
    data: { statusCode: 422, data: { errors: [{ code: 'legacy-layout', message, hint }] } }
  })
  expect(html).toContain(message)
  expect(html).toContain(hint)
  expect(html).toContain('legacy-layout')
  expect(html).not.toContain('refresh and preview again')
})

it('drops the Pack wizard instructions when results are ready', async () => {
  expect(await renderCatalog(1)).toContain('Choose Skills from your collection')
  expect(await renderCatalog(1, null, 'finished')).not.toContain('Choose Skills from your collection')
})

it.each([false, true])('reviews all 320 selected Inbox Skills by name (workspace blocked: %s)', async blocked => {
  const preview = vi.fn()
  const button = vi.fn<(button: InboxButton) => void>()
  const html = await renderCatalog(1, blocked ? new Error('Workspace unavailable') : null, 'idle', { preview, button })
  if (blocked) {
    expect(html).not.toContain('Activate 320 Skills')
    return expect(preview).not.toHaveBeenCalled()
  }
  expect(html).toContain('Activate 320 Skills')
  const control = button.mock.calls[0]![0]
  expect(control.disabled).toBe(false)
  control.activate()
  expect(preview).toHaveBeenCalledExactlyOnceWith({ kind: 'activateBatch', names: selectedInboxNames })
})
