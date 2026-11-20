import { describe, expect, it } from 'vitest'
import { filterFindings, hiddenFindingCounts, readSeverityFilter } from '../../app/utils/scanFindings'
import { severityColor } from '../../app/utils/severity'
import { snapshotMessage } from '../../app/utils/snapshotSummary'
const findings = ['low', 'high', 'medium'].map(severity => ({ severity, file: 'SKILL.md' }))
describe('scan severity selection', () => {
  it('defaults to high and validates remembered session choice', () => {
    expect(readSeverityFilter(null)).toBe('high')
    expect(readSeverityFilter('invalid')).toBe('high')
    expect(readSeverityFilter('all')).toBe('all')
    expect(readSeverityFilter('medium')).toBe('medium')
  })
  it('filters and orders findings with counts for the collapsed remainder', () => {
    expect(filterFindings(findings, 'high').map(f => f.severity)).toEqual(['high'])
    expect(filterFindings(findings, 'medium').map(f => f.severity)).toEqual(['high', 'medium'])
    expect(filterFindings(findings, 'all').map(f => f.severity)).toEqual(['high', 'medium', 'low'])
    expect(hiddenFindingCounts({ high: 1, medium: 31, low: 12 }, 'high')).toBe('31 medium, 12 low')
    expect(hiddenFindingCounts({ high: 1, medium: 31, low: 12 }, 'medium')).toBe('12 low')
    expect(hiddenFindingCounts({ high: 1, medium: 31, low: 12 }, 'all')).toBe('')
  })
  it('uses shared semantic badge colours', () => {
    expect(['high','medium','low'].map(severityColor)).toEqual(['error','warning','info'])
  })
  it('separates known differences, damage and failed checks', () => {
    const rows = [{ targets: { codex: { state: 'changed' }, pi: { state: 'differs' } } }]
    expect(snapshotMessage('ready', rows)).toBe('1 Skills have installed copies that differ from your workspace, for example copies you chose not to add. Review them on Installations.')
    expect(snapshotMessage('error', rows)).toBe('Installation check failed. Refresh to retry.')
    expect(snapshotMessage('ready', [{ targets: { pi: { state: 'broken' } } }])).toContain('need attention')
    expect(snapshotMessage('ready', [])).toBe('')
  })
})

import { createRenderer, h, nextTick, ssrContextKey } from 'vue'
import { vi } from 'vitest'
import { useScanSeverity } from '../../app/composables/useScanSeverity'
it('persists the filter for a later component in the session', async () => {
  const saved = new Map<string, string>()
  vi.stubGlobal('window', { sessionStorage: { getItem: (key: string) => saved.get(key) || null, setItem: (key: string, value: string) => saved.set(key, value) } })
  const host = createRenderer<any, any>({ createElement: () => ({}), createText: () => ({}), createComment: () => ({}), setText() {}, setElementText() {}, patchProp() {}, insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null })
  let choice: ReturnType<typeof useScanSeverity>
  const mount = () => { const app = host.createApp({ setup() { choice = useScanSeverity(); return () => h('span') } }); app.provide(ssrContextKey, {}); app.mount({}); return app }
  const first = mount()
  expect(choice!.value).toBe('high')
  choice!.value = 'all'; await nextTick(); first.unmount()
  const second = mount()
  expect(choice!.value).toBe('all'); second.unmount(); vi.unstubAllGlobals()
})

import ScanBlock from '../../app/components/skills/SkillScanBlock.vue'
import { clientComponent } from '../setup/clientComponent'
it('keeps lower findings collapsed until Show and collapses them again with Hide', async () => {
  vi.stubGlobal('window', { sessionStorage: { getItem: () => null, setItem() {} } })
  const host = createRenderer<any, any>({ createElement: () => ({}), createText: () => ({}), createComment: () => ({}), setText() {}, setElementText() {}, patchProp() {}, insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null })
  let toggle: () => void = () => {}, expanded = false
  const levels: string[] = []
  const app = host.createApp(clientComponent(ScanBlock, new URL('../../app/components/skills/SkillScanBlock.vue', import.meta.url)), { name: 'demo', scan: { summary: { high: 1, medium: 1, low: 1 }, findings: ['high', 'medium', 'low'].map(severity => ({ severity, file: 'SKILL.md', line: 1, rule: severity, message: severity })) } })
  app.provide(ssrContextKey, {})
  app.component('UBadge', { props: ['color'], setup: (p: any, { slots }: any) => { levels.push(p.color); return () => h('span', slots.default?.()) } })
  app.component('USelect', { render: () => null })
  app.component('UButton', { props: ['label'], setup: (p: any, { attrs }: any) => () => { toggle = attrs.onClick; expanded = attrs['aria-expanded']; return h('button', p.label) } })
  app.mount({})
  expect(levels).toEqual(['error', 'warning', 'info', 'error'])
  expect(expanded).toBe(false)
  toggle(); await nextTick()
  expect(expanded).toBe(true)
  expect(levels.slice(-2)).toEqual(['warning', 'info'])
  toggle(); await nextTick(); expect(expanded).toBe(false)
  app.unmount(); vi.unstubAllGlobals()
})
