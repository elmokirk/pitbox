import { expect, it } from 'vitest'
import { importStatus, filterImportUnits } from '../../app/utils/importReview'
import type { AdoptionUnit } from '../../shared/types/adoption'
const unit = (state = 'identical') => ({ name: 'Example', state, divergent: state === 'content-differs', sources: [{ source_id: 'a', errors: [], conflicts: [], names: [] }] }) as unknown as AdoptionUnit
it('classifies content only; line endings and newest hints are ready', () => {
  expect(importStatus(unit())).toBe('Ready')
  expect(importStatus(unit('line-endings-only'))).toBe('Ready')
  expect(importStatus(unit('content-differs'))).toBe('Needs decision')
  const invalid = unit(); invalid.sources[0]!.errors = [{ code: 'invalid', message: 'Invalid' }]
  expect(importStatus(invalid)).toBe('Blocked')
})
it('searches, filters and sorts without changing catalog order', () => {
  const a = unit(), b = unit('content-differs'); b.name = 'Another'
  expect(filterImportUnits([a,b], 'an', 'All', 'name')).toEqual([b])
  expect(filterImportUnits([a,b], '', 'Ready', 'name')).toEqual([a])
  expect(filterImportUnits([a,b], '', 'All', 'name')).toEqual([b,a])
})

it('renders result badges, counts and plain deferred reasons', async () => {
  const { createSSRApp, h } = await import('vue')
  const { renderToString } = await import('@vue/server-renderer')
  const { default: Table } = await import('../../app/components/skills/AdoptionResultTable.vue')
  const app = createSSRApp(Table, { plan: { intent: { kind: 'adoptSelected', sourceIds: ['a'] }, plan_ref: 'a', plan: [{ target: 'Example', scan: { summary: { high: 0, medium: 2, low: 1 } } }], warnings: [], adoption: { adoptable: 1, remaining: 0, skipped: [{ name: 'Other', reason: 'not-selected' }] } } })
  for (const name of ['UBadge','UButton']) app.component(name, { props: ['label','color'], setup: (p: any, { slots }: any) => () => h('span', { 'data-color': p.color }, [p.label,slots.default?.()]) })
  const html = await renderToString(app)
  expect(html).not.toContain('Will be brought in')
  expect(html).toContain('Left out')
  expect(html).toContain('Medium 2')
  expect(html).toContain('Low 1')
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('not-selected')
  expect(html).not.toContain('Medium and Low (0)')
})

it('keeps clean confirmation compact with one Skill row and severity totals', async () => {
  const { createSSRApp, h } = await import('vue')
  const { renderToString } = await import('@vue/server-renderer')
  const { default: Table } = await import('../../app/components/skills/AdoptionResultTable.vue')
  const app = createSSRApp(Table, { plan: { plan: [{ target: 'Clean', scan: { summary: { high: 0, medium: 0, low: 0 } } }], adoption: { adoptable: 1, skipped: [] } } })
  for (const name of ['UBadge','UButton','UAlert']) app.component(name, { props: ['label'], setup: (p: any, { slots }: any) => () => h('span', [p.label,slots.default?.()]) })
  const html = await renderToString(app)
  expect(html).toContain('Will be added')
  expect(html).toContain('High 0')
  expect(html).not.toContain('Review findings')
  expect(html).not.toContain('Reason')
})
