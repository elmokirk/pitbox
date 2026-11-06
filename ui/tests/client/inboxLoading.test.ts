import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, defineComponent, h, ref } from 'vue'
import { renderToString } from '@vue/server-renderer'
import Ingest from '../../app/pages/ingest.vue'

vi.mock('../../app/components/inbox/SourceIntake.vue', () => ({ default: { render: () => h('div', 'Source content') } }))
vi.mock('../../app/components/inbox/RequestQueue.vue', () => ({ default: { render: () => h('div', 'Request content') } }))
vi.mock('../../app/components/skills/ManageAgentsDialog.vue', () => ({ default: { render: () => null } }))
vi.mock('../../app/components/actions/ActionPlanDialog.vue', () => ({ default: { render: () => null } }))
afterEach(() => vi.unstubAllGlobals())

async function render(pending: string[]) {
  for (const [name, value] of Object.entries({ ref, computed })) vi.stubGlobal(name, value)
  vi.stubGlobal('useActionPlan', () => ({ phase: ref('idle') }))
  vi.stubGlobal('useLazyFetch', (url: string) => ({
    data: ref(url === '/api/ingest' ? { raw: [] } : url === '/api/requests' ? { pending: [], decided: [] } : { skills: [] }),
    pending: ref(pending.includes(url)), error: ref(null), refresh: vi.fn()
  }))
  const app = createSSRApp(Ingest)
  app.component('NuxtLink', { render: () => h('a') })
  app.component('UButton', { render: () => h('button', 'Refresh inbox') })
  app.component('USkeleton', { render: () => h('span', { class: 'placeholder' }) })
  app.component('UTabs', defineComponent({ setup: (_props, { slots }) => () => h('div', [
    h('nav', { role: 'tablist' }, 'Sources & candidates | Agent requests'),
    h('div', { role: 'tabpanel', id: 'sources' }, slots.sources?.()),
    h('div', { role: 'tabpanel', id: 'requests' }, slots.requests?.())
  ]) }))
  return renderToString(app)
}

it.each([
  { pending: ['/api/ingest'], panel: 'sources', other: 'Request content' },
  { pending: ['/api/registry'], panel: 'sources', other: 'Request content' },
  { pending: ['/api/requests'], panel: 'requests', other: 'Source content' }
])('renders a list placeholder only inside the loading $panel panel', async ({ pending, panel, other }) => {
  const html = await render(pending)
  expect(html.slice(0, html.indexOf('</nav>'))).not.toContain('loading-skeleton')
  const content = html.split('id="' + panel + '"')[1]!.split('</div></div>')[0]!
  expect(content).toContain('loading-skeleton')
  expect(content).toContain('data-shape="lines"')
  expect(html).not.toContain('data-shape="table"')
  expect(html.match(/class="loading-skeleton"/g)).toHaveLength(1)
  expect(html).toContain(other)
})

it('keeps loaded content free of placeholders', async () => {
  const html = await render([])
  expect(html).not.toContain('loading-skeleton')
  expect(html).toContain('Source content')
  expect(html).toContain('Request content')
})
