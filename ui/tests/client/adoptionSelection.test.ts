import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, nextTick, ref, shallowRef, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { useAdoptionSelection } from '../../app/composables/useAdoptionSelection'
import * as selectionApi from '../../app/composables/useAdoptionSelection'
import { useActionPlan } from '../../app/composables/useActionPlan'
import AdoptionSelectionDialog from '../../app/pages/skills/import.vue'
import ActionPlanDialog from '../../app/components/actions/ActionPlanDialog.vue'

const a = 'a'.repeat(64), b = 'b'.repeat(64), c = 'c'.repeat(64)
function source(id: string, member?: string) {
  return { newest: false, source_id: id, path: `/private-fixture/${id}/demo`, sha256: id, harnesses: ['claude-code'], names: [{ name: 'demo', role: 'root' }, ...(member ? [{ name: member, role: 'member' }] : [])], conflicts: [], errors: [], scan_status: 'pending' }
}
function catalog() {
  return { catalog_version: 1, complete: true, discovery_errors: [], units: [
    { name: 'demo', state: 'content-differs', difference: 'Copy 2 changes content.', changed_files: [], changed_files_total: 0, divergent: true, sources: [source(a, 'shared-member'), source(b, 'shared-member')] },
    { name: 'other', state: 'identical', difference: null, changed_files: [], changed_files_total: 0, divergent: false, sources: [{ ...source(c, 'shared-member'), names: [{ name: 'other', role: 'root' }, { name: 'shared-member', role: 'member' }] }] }
  ] }
}
beforeEach(() => {
  for (const [key, value] of Object.entries({ computed, ref, shallowRef, watch })) vi.stubGlobal(key, value)
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
async function renderAction(action: ReturnType<typeof useActionPlan>) {
  const app = createSSRApp(ActionPlanDialog, { action })
  for (const name of ['UModal', 'UButton', 'UBadge', 'UAlert', 'UIcon', 'UTooltip', 'NuxtLink']) app.component(name, { props: ['label', 'title', 'disabled', 'text'], setup: (p: any, { slots }: any) => () => h('div', { 'data-disabled': p.disabled }, [p.label, p.title, slots.default?.(), slots.body?.(), slots.footer?.()]) })
  return renderToString(app)
}
it('requires an explicit divergent source, resolves selected member conflicts by exclusion and invalidates every old plan', async () => {
  const data = catalog(), cancel = vi.fn(), preview = vi.fn(), action: any = { phase: ref('idle'), cancel, preview }
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValue(data))
  const selection = useAdoptionSelection(action)
  await selection.load()
  selection.select('demo', true)
  expect(selection.canReview.value).toBe(false)
  selection.chooseSource('demo', b)
  expect(selection.canReview.value).toBe(true)
  selection.select('other', true)
  expect(selection.issues.value.join(' ')).toContain('shared-member')
  expect(selection.canReview.value).toBe(false)
  selection.select('other', false)
  await selection.review()
  expect(preview).toHaveBeenLastCalledWith({ kind: 'adoptSelected', sourceIds: [b] })
  action.phase.value = 'ready'
  selection.chooseSource('demo', a)
  expect(cancel).toHaveBeenCalled()
  await selection.review()
  expect(preview).toHaveBeenLastCalledWith({ kind: 'adoptSelected', sourceIds: [a] })
  selection.chooseSource('demo', '../outside')
  expect(selection.sourceIds.value).toEqual([a])
})
it('blocks registry collisions and invalid sources while incomplete discovery never enables review', async () => {
  const data = catalog()
  data.units[1].sources[0].conflicts = [{ code: 'registry-collision', name: 'shared-member', role: 'member' }] as any
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValue(data))
  const selection = useAdoptionSelection({ phase: ref('idle'), cancel: vi.fn(), preview: vi.fn() } as any)
  await selection.load(); selection.select('other', true)
  expect(selection.canReview.value).toBe(false)
  data.complete = false
  await selection.load(); selection.select('demo', true); selection.chooseSource('demo', a)
  expect(selection.canReview.value).toBe(false)
})
it('cancel discards a late catalog or comparison response without reviving a selection', async () => {
  let resolve!: (data: any) => void
  vi.stubGlobal('$fetch', () => new Promise(done => { resolve = done }))
  const action: any = { phase: ref('idle'), cancel: vi.fn(), preview: vi.fn() }
  const selection = useAdoptionSelection(action)
  const pending = selection.load()
  selection.cancel()
  resolve(catalog()); await pending
  expect(selection.catalog.value).toBeNull()
  expect(selection.sourceIds.value).toEqual([])
  const comparison = selection.compare(a, b)
  selection.cancel()
  resolve({ files: [], counts: {} }); await comparison
  expect(selection.diff.value).toBeNull()
})

it('checks selected names from the chosen source, rather than blocking every catalog candidate conflict', async () => {
  const data = catalog()
  data.units[0].sources[1].names = [{ name: 'demo', role: 'root' }, { name: 'different-member', role: 'member' }]
  data.units[0].sources[0].conflicts = [{ code: 'candidate-collision', name: 'shared-member', role: 'member', units: ['other'] }] as any
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValue(data))
  const selection = useAdoptionSelection({ phase: ref('idle'), cancel: vi.fn(), preview: vi.fn() } as any)
  await selection.load(); selection.select('demo', true); selection.select('other', true)
  selection.chooseSource('demo', a)
  expect(selection.canReview.value).toBe(false)
  selection.chooseSource('demo', b)
  expect(selection.canReview.value).toBe(true)
  expect(selection.sourceIds.value).toEqual([b, c])
})

it('invalidates an in-flight preview after changing the chosen source or cancelling', async () => {
  let resolve!: (data: any) => void
  const fetch = vi.fn().mockResolvedValueOnce(catalog()).mockImplementationOnce(() => new Promise(done => { resolve = done }))
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan(), selection = useAdoptionSelection(action)
  await selection.load(); selection.select('demo', true); selection.chooseSource('demo', a)
  const pending = selection.review()
  selection.chooseSource('demo', b)
  resolve({ intent: { kind: 'adoptSelected', sourceIds: [a] }, plan_ref: a, plan: [], warnings: [] })
  await pending
  expect(action.plan.value).toBeNull(); expect(action.phase.value).toBe('idle')
  expect(selection.sourceIds.value).toEqual([b])
})
it('renders whole bundle selection, pending scan, branded sources and no default source paths', async () => {
  vi.stubGlobal('useActionPlan', useActionPlan)
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValue(catalog()))
  const selection = useAdoptionSelection(useActionPlan())
  await selection.load()
  vi.spyOn(selectionApi, 'useAdoptionSelection').mockReturnValueOnce({ ...selection, load: vi.fn() })
  const app = createSSRApp(AdoptionSelectionDialog, { open: true })
  const stub = (props: string[] = []) => ({ props, setup: (p: any, { slots }: any) => () => h('div', [p.label, p.title, slots.default?.(), slots.body?.(), slots.footer?.()]) })
  for (const name of ['UModal', 'UButton', 'UBadge', 'UAlert', 'UCheckbox', 'UFormField', 'UIcon', 'USkeleton', 'NuxtLink']) app.component(name, stub(['title', 'label']))
  app.component('UTooltip', { props: ['text'], setup: (_: unknown, { slots }: any) => () => h('span', slots.default?.()) })
  const html = await renderToString(app)
  expect(html).toContain('Bring installed Skills')
  expect(html).toContain('Review')
  expect(html).toContain('demo')
  expect(html).toContain('data-target-label')
  expect(html).toContain('i-simple-icons-claude')
  expect(html).not.toContain('/private-fixture/')
  expect(html).not.toContain('installed at')
})
it('retains strict blocked findings and reports selected/adopted/deferred receipt counts', async () => {
  const intent = { kind: 'adoptSelected', sourceIds: [a] } as const
  const plan = { intent, blocked: true, plan_ref: a, warnings: [], plan: [{ target: 'demo', type: 'adopt', scan: { summary: { high: 1, medium: 0, low: 0 }, findings: [{ severity: 'high', rule: 'shell-pipe', message: 'unsafe fixture command', file: 'setup.sh', line: 1 }] } }] }
  const fetch = vi.fn().mockResolvedValue(plan)
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan()
  await action.preview(intent as any); await action.execute()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(await renderAction(action)).toContain('unsafe fixture command')
  action.plan.value = null
  action.phase.value = 'finished'
  action.receipt.value = { actions: [{ type: 'adopt', target: 'demo', result: 'skills/in-progress/knowledge/demo' }], warnings: [], errors: [], data: { selected: 1, adopted: 1, deferred: 2 } }
  const html = await renderAction(action)
  expect(html).toContain('1 Added'); expect(html).not.toContain('0 Blocked')
  const defaultView = html.replace(/<details[\s\S]*?<\/details>/g, '')
  expect(defaultView).toContain('Show all 1 Skills')
  expect(defaultView).toContain('1 Skills added.')
  expect(defaultView).not.toContain('skills/in-progress/knowledge/demo')
})
it('marks a lost apply receipt unknown, clears the plan and never automatically retries', async () => {
  const intent = { kind: 'adoptSelected', sourceIds: [a] }
  const fetch = vi.fn().mockResolvedValueOnce({ intent, plan_ref: a, plan: [], warnings: [] }).mockRejectedValueOnce({ statusCode: 504 })
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan()
  await action.preview(intent as any); await action.execute(); await action.execute(); await nextTick()
  expect(action.error.value).toContain('Outcome unknown')
  expect(action.receipt.value).toBeNull(); expect(action.plan.value).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
  const html = await renderAction(action)
  expect(html).toContain('Adoption outcome unknown')
  expect(html).not.toContain('Confirm changes')
  expect(html).not.toContain('Preparing your review')
})

it('does not report an incomplete response as a successful adoption receipt', async () => {
  const intent = { kind: 'adoptSelected', sourceIds: [a] }
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValueOnce({ intent, plan_ref: a, plan: [], warnings: [] }).mockResolvedValueOnce({ actions: [], errors: [], warnings: [] }))
  const action = useActionPlan()
  await action.preview(intent as any); await action.execute()
  expect(action.error.value).toContain('Outcome unknown')
  expect(action.receipt.value).toBeNull()
  expect(action.phase.value).toBe('failed')
})

it('confirms exactly the reviewed IDs and counts only a verified receipt as success', async () => {
  const intent = { kind: 'adoptSelected', sourceIds: [b, a] }
  const receipt = { actions: [{ type: 'adopt', target: 'demo' }, { type: 'adopt', target: 'other' }], errors: [], warnings: [], data: { selected: 2, adopted: 2, deferred: 1 } }
  const fetch = vi.fn().mockResolvedValueOnce({ intent, plan_ref: c, plan: [], warnings: [] }).mockResolvedValueOnce(receipt)
  const refresh = vi.fn()
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan(refresh)
  await action.preview(intent as any); await action.execute()
  expect(fetch).toHaveBeenLastCalledWith('/api/actions/execute', { method: 'POST', body: { intent, plan_ref: c } })
  expect(action.receipt.value).toEqual(receipt)
  expect(action.phase.value).toBe('finished')
  expect(refresh).toHaveBeenCalledTimes(1)
})
