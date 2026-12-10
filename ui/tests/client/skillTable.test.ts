import { describe, expect, it, vi, beforeAll, afterAll } from 'vitest'
import { computed, createSSRApp, h, ref, watch, onMounted } from 'vue'
import { renderToString } from '@vue/server-renderer'
import SkillTable from '../../app/components/skills/SkillTable.vue'
import type { RegistrySkill } from '../../shared/types/pitbox'

beforeAll(() => {
  const useState = <T>(_key: string, init: () => T) => ref(init())
  for (const [name, value] of Object.entries({ computed, watch, onMounted, useState })) vi.stubGlobal(name, value)
  vi.stubGlobal('import.meta.client', false)
})
afterAll(() => vi.unstubAllGlobals())

// Nuxt UI components are not resolvable in plain vitest; render text, labels and default slots only.
const stub = (props: string[] = []) => ({
  props: [...props, 'ariaLabel'],
  setup: (p: Record<string, unknown>, { slots }: { slots: Record<string, () => unknown> }) => () => h('span', { 'data-label': p.label as string, 'aria-label': p.ariaLabel as string, modelvalue: p.modelValue as string }, [p.label as string, slots.default?.()])
})
const stubs = { NuxtLink: stub(['to']), UBadge: stub(), UCheckbox: stub(['modelValue']), UTooltip: stub(['text']), UDropdownMenu: stub(), UButton: stub(['label']), UIcon: stub(), ActionMenu: stub() }

const skill = (name: string, extra: Partial<RegistrySkill> = {}) => ({ name, lifecycle: 'active', description: 'Review pull requests carefully', ...extra }) as RegistrySkill
const audit = [{ name: 'alpha', status: 'ok', registry: { lifecycle: 'active' }, kind: { codex: 'junction', 'claude-code': 'copy' } }]

async function render(props: Record<string, unknown>) {
  const app = createSSRApp(SkillTable, { selected: [], auditRows: audit, harnesses: ['codex', 'claude-code'], phrase: '', descriptionOnly: false, ctx: {}, ...props })
  for (const [name, component] of Object.entries(stubs)) app.component(name, component)
  return renderToString(app)
}

describe('SkillTable', () => {
  it('shows a neutral checking state in the Findings cell until the Inbox count arrives', async () => {
    const rows = [skill('alpha', { lifecycle: 'inbox' }), skill('beta', { lifecycle: 'inbox', high_findings: 0 })]
    const findings = (html: string) => [...html.matchAll(/class="cell-findings"[^>]*>(.*?)<\/td>/gs)].map(match => match[1].replace(/<[^>]+>/g, '').trim())
    expect(findings(await render({ rows, review: true, findingsPending: true }))).toEqual(['Checking…', '-'])
    expect(findings(await render({ rows, review: true }))).toEqual(['-', '-'])
  })
  it.each([undefined, 'loading', 'refreshing', 'busy', 'error', 'stale', 'unknown', 'ready'])('keeps installation cells free of snapshot badges in %s state without targets', async (auditState) => {
    const html = await render({ rows: [skill('alpha')], auditRows: null, harnesses: [], auditState })
    const cell = html.match(/aria-label="Installations of alpha"[^>]*>(.*?)<\/div>/s)
    expect(cell?.[1].replace(/<!--.*?-->/g, '').trim()).toBe('')
  })
  it('keeps previous install chips without a snapshot badge and distinguishes verified absence', async () => {
    for (const auditState of ['refreshing', 'error', 'stale']) {
      const html = await render({ rows: [skill('alpha')], auditState })
      expect(html).toContain('data-state="in_sync"')
      expect(html).not.toContain('Previous result')
    }
    const html = await render({ rows: [skill('alpha')], auditRows: [{ ...audit[0], kind: {}, targets: { codex: { kind: 'missing', state: 'not_installed' } } }], auditState: 'ready' })
    expect(html).toContain('Codex: Not installed')
    expect(html).not.toContain('Previous result')
  })
  it('renders one row per skill with install chips and a review badge for candidates', async () => {
    const html = await render({ rows: [skill('alpha'), skill('beta', { lifecycle: 'inbox' })] })
    expect(html).toContain('alpha')
    expect(html).toContain('beta')
    expect(html).toContain('>Inbox<')
    expect(html).toContain('Activate it before installing it anywhere new')
    expect(html).not.toContain('>inbox<')
    expect(html).toContain('aria-label="Codex: In sync" data-state="in_sync"')
    expect(html).toContain('aria-label="Claude Code: Unknown / unchecked" data-state="unknown"')
  })
  it('highlights the matched phrase in description rows only when one matches', async () => {
    const hit = await render({ rows: [skill('alpha')], descriptionOnly: true, phrase: 'pull' })
    expect(hit).toMatch(/<mark[^>]*>pull<\/mark>/)
    const miss = await render({ rows: [skill('alpha')], descriptionOnly: true, phrase: 'zzz' })
    expect(miss).not.toContain('<mark')
    expect(miss).toContain('Review pull requests carefully')
  })
})

it('labels select-all with its filtered scope and exposes mixed and checked states', async () => {
  const rows = [skill('alpha'), skill('beta')]
  const mixed = await render({ rows, selected: ['alpha'] })
  expect(mixed).toContain('Select all 2 filtered Skills')
  expect(mixed).toContain('modelvalue="indeterminate"')
  const all = await render({ rows, selected: ['alpha', 'beta'] })
  expect(all).toContain('modelvalue="true"')
})

it('shows Update available only beside Skills affected by the last source check', async () => {
  const html = await render({ rows: [skill('alpha'), skill('beta')], updateNames: ['alpha'] })
  const rows = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g) || []
  expect(rows.find(row => row.includes('>alpha<'))).toContain('Update available')
  expect(rows.find(row => row.includes('>beta<'))).toContain('>beta<')
  expect(rows.find(row => row.includes('>beta<'))).not.toContain('Update available')
})
