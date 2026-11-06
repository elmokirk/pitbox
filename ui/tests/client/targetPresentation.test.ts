import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { computed, createSSRApp, h, ref, shallowRef } from 'vue'
import { renderToString } from '@vue/server-renderer'
import AgentTargetLabel from '../../app/components/brand/AgentTargetLabel.vue'
import AgentTargetText from '../../app/components/brand/AgentTargetText.vue'
import AgentTargetSelect from '../../app/components/brand/AgentTargetSelect.vue'
import TargetChangeSummary from '../../app/components/brand/TargetChangeSummary.vue'
import AuditMatrix from '../../app/components/installations/AuditMatrix.vue'
import ActionPlanDialog from '../../app/components/actions/ActionPlanDialog.vue'
import InlineDialog from '../../app/components/actions/InlineDialog'
import { targetId, changeCount } from '../../app/utils/agentBrands'

afterEach(() => vi.unstubAllGlobals())
async function render(component: any, props: any) {
  vi.stubGlobal('computed', computed); vi.stubGlobal('ref', ref); vi.stubGlobal('useLazyFetch', () => ({ data: ref({ skills: [{ name: 'alpha', version: '0.1.1', lifecycle: 'active', description: 'Alpha skill' }] }) }))
  const app = createSSRApp(component, props)
  for (const name of ['UModal', 'UButton', 'UBadge', 'UAlert', 'NuxtLink']) app.component(name, {
    props: ['label', 'title', 'description'], setup: (p: any, { slots }: any) => () => h('div', [p.label, p.title, p.description, slots.default?.(), slots.body?.(), slots.footer?.()])
  })
  app.component('UIcon', { props: ['name'], setup: (p: any) => () => h('i', { 'data-icon': p.name }) })
  app.component('UTooltip', { props: ['text'], setup: (p: any, { slots }: any) => () => h('span', [slots.default?.(), h('aside', { 'data-tooltip': true }, p.text)]) })
  app.component('USelect', { props: ['items', 'modelValue'], setup: (p: any, { slots }: any) => () => h('div', [h('div', { 'data-trigger': true }, slots.default?.()), p.items.map((item: any) => h('div', { 'data-option': true }, slots['item-label']?.({ item })))]) })
  return renderToString(app)
}
function defaultView(html: string) {
  return html.replace(/<aside[^>]*data-tooltip[^>]*>[\s\S]*?<\/aside>/g, '').replace(/<details[\s\S]*?<\/details>/g, '').replace(/<p[^>]*class="[^"]*destination-line[^"]*"[^>]*>[\s\S]*?<\/p>/g, '')
}
it('maps raw CLI target labels to one short branded label with no default path', async () => {
  for (const [value, id, label] of [
    ['~/.agents/skills (General agents)', 'agents', 'General agents'],
    ['Pi (~/.pi/agent/skills)', 'pi', 'Pi'],
    ['~/.claude/skills (Claude Code)', 'claude-code', 'Claude Code'],
    ['opencode', 'opencode', 'OpenCode'], ['cursor', 'cursor', 'Cursor'], ['github-copilot', 'github-copilot', 'GitHub Copilot']
  ]) {
    expect(targetId(value!)).toBe(id)
    const html = await render(AgentTargetLabel, { target: value })
    expect(html).toContain('data-icon=')
    expect(html).toContain(label)
    expect(defaultView(html)).not.toContain('~/.')
    expect(html).toContain('aria-label="' + label + '"')
  }
})
it('gives compact logo-only labels an accessible name', async () => {
  const html = await render(AgentTargetLabel, { target: 'pi', compact: true })
  expect(html).toContain('aria-label="Pi"')
  expect(html).not.toContain('brand-label')
})
it('brands selector triggers and options including copy paths and multiple selections', async () => {
  const items = [{ value: '~/.pi/agent/skills/demo', label: 'Pi' }, { value: 'agents', label: '~/.agents/skills (General agents)' }]
  for (const modelValue of ['~/.pi/agent/skills/demo', ['agents', '~/.pi/agent/skills/demo']]) {
    const html = await render(AgentTargetSelect, { items, modelValue })
    expect(html).toContain('data-trigger')
    expect(html).toContain('data-option')
    expect(html).toContain('i-simple-icons-pi')
    expect(html).toContain('General agents')
    expect(defaultView(html)).not.toContain('~/.')
  }
})
it('uses singular and plural change counts in a branded summary', async () => {
  expect(changeCount(1, 'removal')).toBe('-1 removal')
  expect(changeCount(2, 'removal')).toBe('-2 removals')
  expect(changeCount(1, 'install')).toBe('+1 install')
  const html = await render(TargetChangeSummary, { target: '~/.agents/skills (General agents)', installs: 2, removals: 1 })
  expect(html).toContain('+2 installs'); expect(html).toContain('-1 removal')
  expect(html).not.toContain('1 removals')
  expect(defaultView(html)).not.toContain('~/.')
})
it('maps CLI-facing receipts without rewriting their source or escaping HTML into markup', async () => {
  const text = 'demo -> Pi (~/.pi/agent/skills): removed; ~/.agents/skills (General agents): installed <script>bad()</script>'
  const html = await render(AgentTargetText, { text })
  expect(defaultView(html)).not.toContain('~/.')
  expect(html).toContain('i-simple-icons-pi')
  expect(html).toContain('General agents')
  expect(html).toContain('&lt;script&gt;')
  expect(text).toContain('~/.pi/')
})
it('keeps generic agents wording and brands names followed by punctuation', async () => {
  const generic = await render(AgentTargetText, { text: 'Manage in agents' })
  expect(generic).toContain('Manage in agents')
  expect(generic).not.toContain('General agents')
  const html = await render(AgentTargetText, { text: 'Installed in Pi.' })
  expect(html).toContain('i-simple-icons-pi')
  expect(html).toContain('aria-label="Pi"')
})
it('scans rendered matrix, summary and review for paths outside tooltips and destination lines', async () => {
  const matrix = await render(AuditMatrix, { rows: [], harnesses: ['agents', 'pi'] })
  const summary = await render(TargetChangeSummary, { target: 'agents', installs: 0, removals: 1 })
  const review = await render(ActionPlanDialog, { action: {
    phase: shallowRef('ready'), error: shallowRef(''), receipt: shallowRef(null),
    plan: shallowRef({ intent: { kind: 'sync', names: ['demo'], targets: ['agents'] }, warnings: [], plan_ref: 'a'.repeat(64), plan: [{ type: 'sync-batch', target: '~/.agents/skills (General agents)', skills: ['demo'], destination: '~/.agents/skills/demo' }] }),
    cancel() {}, execute() {}
  } })
  for (const html of [matrix, summary, review]) {
    expect(defaultView(html)).not.toContain('~/.')
    expect(html).toContain('General agents')
    expect(html).toContain('data-icon=')
  }
  expect(review).toContain('destination-line')
  expect(review).toContain('~/.agents/skills/demo')
})
it('renders receipt targets with logos and no default CLI folder label', async () => {
  const html = await render(ActionPlanDialog, { action: {
    phase: shallowRef('finished'), error: shallowRef(''), plan: shallowRef(null),
    receipt: shallowRef({ actions: [{ target: '~/.agents/skills (General agents)', result: 'installed' }, { target: 'demo -> Pi (~/.pi/agent/skills)', result: 'removed' }], errors: [], warnings: [] }),
    cancel() {}, execute() {}
  } })
  expect(defaultView(html)).not.toContain('~/.')
  expect(html).toContain('i-simple-icons-pi')
  expect(html).toContain('General agents')
})
it('centrally spaces modal and embedded dialog footers', async () => {
  vi.stubGlobal('defineAppConfig', (value: any) => value)
  const { default: config } = await import('../../app/app.config')
  expect(config.ui.modal.slots.footer).toContain('sb-action-row')
  const html = await render(InlineDialog, { title: 'Review' })
  expect(html).toContain('sb-action-row')
  const css = readFileSync(new URL('../../app/assets/css/main.css', import.meta.url), 'utf8')
  expect(css).toMatch(/\.sb-action-row\s*\{[^}]*gap: 8px/)
  expect(css).toMatch(/\.sb-action-row\s*\{[^}]*margin-top: 12px/)
})
