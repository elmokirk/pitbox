import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { useActionPlan } from '../../app/composables/useActionPlan'
import * as actionApi from '../../app/composables/useActionPlan'
import * as selectionApi from '../../app/composables/useAdoptionSelection'
import AdoptionSelectionDialog from '../../app/pages/skills/import.vue'
import type { AdoptionCatalog, AdoptionUnit } from '../../shared/types/adoption'

function unit(index: number): AdoptionUnit {
  const name = `sample-${index}`
  return { name, state: 'identical', difference: null, changed_files: [], changed_files_total: 0, divergent: false, sources: [{
    newest: false, source_id: index.toString(16).padStart(64, '0'), sha256: 'a'.repeat(64),
    path: `/synthetic-fixture/${name}`, harnesses: ['claude-code'],
    names: [{ name, role: 'root' }], conflicts: [], errors: [], scan_status: 'pending'
  }] }
}
function catalog(count = 400): AdoptionCatalog {
  return { catalog_version: 1, complete: true, discovery_errors: [], units: Array.from({ length: count }, (_, index) => unit(index)) }
}
function setup(data = catalog()) {
  const action = { phase: ref('idle'), cancel: vi.fn(), preview: vi.fn() }
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValue(data))
  return { action, selection: selectionApi.useAdoptionSelection(action as any) }
}
beforeEach(() => {
  for (const [key, value] of Object.entries({ computed, ref, shallowRef, watch })) vi.stubGlobal(key, value)
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('selects 400 synthetic units only on request, previews exactly those IDs and clears the old plan', async () => {
  const { action, selection } = setup()
  await selection.load()
  expect(selection.selected.value).toEqual([])
  expect(selection.canReview.value).toBe(false)
  action.cancel.mockClear()
  selection.selectConflictFree()
  expect(action.cancel).toHaveBeenCalledTimes(1)
  expect(selection.selected.value).toHaveLength(400)
  expect(selection.canReview.value).toBe(true)
  expect(action.preview).not.toHaveBeenCalled()
  await selection.review()
  expect(action.preview).toHaveBeenCalledExactlyOnceWith({ kind: 'adoptSelected', sourceIds: catalog().units.map(unit => unit.sources[0]!.source_id) })
  selection.clearSelection()
  expect(action.cancel).toHaveBeenCalledTimes(2)
  expect(selection.sourceIds.value).toEqual([])
  expect(selection.canReview.value).toBe(false)
})

it('leaves divergent, invalid, registry and all root/member collision participants for individual decisions', async () => {
  const data = catalog(12)
  data.units[0]!.divergent = true
  data.units[0]!.sources.push({ ...unit(100).sources[0]!, names: [...data.units[0]!.sources[0]!.names] })
  data.units[1]!.sources[0]!.errors.push({ code: 'invalid', message: 'Synthetic invalid source' })
  data.units[2]!.sources[0]!.conflicts.push({ code: 'registry-collision', name: 'sample-2', role: 'root' })
  // Root/member collision, including a participant with no conflict annotation.
  data.units[3]!.sources[0]!.names.push({ name: 'sample-4', role: 'member' })
  data.units[3]!.sources[0]!.conflicts.push({ code: 'candidate-collision', name: 'sample-4', role: 'member', units: ['sample-4'] })
  // Member/member collision and a member present only in an unchosen divergent copy.
  for (const index of [5, 6]) data.units[index]!.sources[0]!.names.push({ name: 'shared', role: 'member' })
  data.units[0]!.sources[1]!.names.push({ name: 'sample-7', role: 'member' })
  data.units[8]!.sources[0]!.source_id = null
  const { action, selection } = setup(data)
  await selection.load()
  selection.select('sample-0', true)
  const manualId = data.units[0]!.sources[1]!.source_id!
  selection.chooseSource('sample-0', manualId)
  selection.select('sample-4', true)
  selection.selectConflictFree()
  expect(selection.selected.value).toEqual(['sample-0', 'sample-4', 'sample-9', 'sample-10', 'sample-11'])
  expect(selection.choices.value['sample-0']).toBe(manualId)
  expect(selection.canReview.value).toBe(true)
  await selection.review()
  expect(action.preview).toHaveBeenLastCalledWith({ kind: 'adoptSelected', sourceIds: [manualId, data.units[4]!.sources[0]!.source_id, ...data.units.slice(9).map(unit => unit.sources[0]!.source_id)] })
  selection.clearSelection()
  expect(selection.choices.value['sample-0']).toBeUndefined()
})

it('preserves both manually selected collision participants instead of choosing a winner', async () => {
  const data = catalog(3)
  data.units[0]!.sources[0]!.names.push({ name: 'sample-1', role: 'member' })
  const { selection } = setup(data)
  await selection.load()
  selection.select('sample-0', true); selection.select('sample-1', true)
  selection.selectConflictFree()
  expect(selection.selected.value).toEqual(['sample-0', 'sample-1', 'sample-2'])
  expect(selection.issues.value.join(' ')).toContain('shared by sample-0 and sample-1')
  expect(selection.canReview.value).toBe(false)
})

it('keeps manual checkbox exclusions and identical-copy choices until clear or reload', async () => {
  const data = catalog(3)
  data.units[0]!.sources.push({ ...unit(100).sources[0]!, names: [...data.units[0]!.sources[0]!.names] })
  const { action, selection } = setup(data)
  await selection.load()
  selection.chooseSource('sample-0', data.units[0]!.sources[1]!.source_id!)
  selection.select('sample-1', false)
  selection.selectConflictFree()
  expect(selection.selected.value).toEqual(['sample-0', 'sample-2'])
  expect(selection.sourceIds.value[0]).toBe(data.units[0]!.sources[1]!.source_id)
  action.cancel.mockClear()
  selection.selectConflictFree()
  expect(action.cancel).not.toHaveBeenCalled()
  selection.clearSelection(); selection.selectConflictFree()
  expect(selection.selected.value).toHaveLength(3)
  selection.select('sample-1', false)
  await selection.load(); selection.selectConflictFree()
  expect(selection.selected.value).toHaveLength(3)
})

it('excludes reported collision partners and mixed invalid copies even without shared name rows', async () => {
  const data = catalog(5)
  data.units[0]!.sources[0]!.conflicts.push({ code: 'candidate-collision', name: 'shared', role: 'member', units: ['sample-1'] })
  data.units[2]!.sources.push({ ...unit(100).sources[0]!, errors: [{ code: 'invalid', message: 'Synthetic failure' }] })
  data.units[3]!.sources = []
  const { selection } = setup(data)
  await selection.load(); selection.selectConflictFree()
  expect(selection.selected.value).toEqual(['sample-4'])
})

it('keeps the 500-unit bound and blocks bulk selection while discovery is incomplete', async () => {
  const data = catalog(501), { action, selection } = setup(data)
  await selection.load()
  selection.select('sample-500', true)
  selection.selectConflictFree()
  expect(selection.selected.value).toHaveLength(500)
  expect(selection.selected.value[0]).toBe('sample-500')
  expect(selection.canSelectConflictFree.value).toBe(false)
  expect(selection.canReview.value).toBe(true)
  selection.select('sample-499', true)
  expect(selection.selected.value).toHaveLength(501)
  expect(selection.canReview.value).toBe(false)
  data.complete = false
  await selection.load()
  action.cancel.mockClear()
  selection.selectConflictFree()
  expect(selection.selected.value).toEqual([])
  expect(action.cancel).not.toHaveBeenCalled()
})

it('uses the server confirmation budget for bulk and manual selection before preview', async () => {
  const data = { ...catalog(501), selection_limit: 497 }, { action, selection } = setup(data)
  await selection.load(); selection.selectConflictFree()
  expect(selection.selected.value).toHaveLength(497)
  expect(selection.canReview.value).toBe(true)
  expect(selection.canSelectConflictFree.value).toBe(false)
  selection.select('sample-500', true)
  expect(selection.canReview.value).toBe(false)
  expect(selection.issues.value.join(' ')).toMatch(/497.*smaller batch/i)
  await selection.review()
  expect(action.preview).not.toHaveBeenCalled()
  selection.select('sample-500', false)
  await selection.review()
  expect(action.preview.mock.calls[0]![0].sourceIds).toHaveLength(497)
})

it('invalidates in-flight previews after bulk selection and clear, without changing anything during execution', async () => {
  let resolve!: (data: any) => void
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValueOnce(catalog(3)).mockImplementation(() => new Promise(done => { resolve = done })))
  const action = useActionPlan(), selection = selectionApi.useAdoptionSelection(action)
  await selection.load(); selection.select('sample-0', true)
  let pending = selection.review()
  selection.selectConflictFree()
  resolve({ intent: { kind: 'adoptSelected', sourceIds: [unit(0).sources[0]!.source_id] }, plan_ref: 'a'.repeat(64), plan: [], warnings: [] })
  await pending
  expect(action.phase.value).toBe('idle'); expect(action.plan.value).toBeNull()
  pending = selection.review()
  selection.clearSelection()
  resolve({ intent: { kind: 'adoptSelected', sourceIds: catalog(3).units.map(unit => unit.sources[0]!.source_id) }, plan_ref: 'b'.repeat(64), plan: [], warnings: [] })
  await pending
  expect(action.phase.value).toBe('idle'); expect(action.plan.value).toBeNull()
  selection.selectConflictFree()
  const selected = [...selection.selected.value], choices = { ...selection.choices.value }
  action.phase.value = 'executing'
  selection.clearSelection(); selection.selectConflictFree(); selection.select('sample-0', false)
  selection.chooseSource('sample-0', unit(0).sources[0]!.source_id!)
  await selection.load()
  expect(selection.selected.value).toEqual(selected); expect(selection.choices.value).toEqual(choices)
  expect(selection.canSelectConflictFree.value).toBe(false)
})

it('offers working bulk and clear controls with 400-unit counts, individual decisions and pending scan status', async () => {
  const data = catalog()
  data.units[0]!.divergent = true
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValue(data))
  const action = useActionPlan(), selection = selectionApi.useAdoptionSelection(action)
  vi.spyOn(action, 'preview')
  vi.spyOn(actionApi, 'useActionPlan').mockReturnValue(action)
  await selection.load()
  vi.spyOn(selectionApi, 'useAdoptionSelection').mockReturnValue({ ...selection, load: vi.fn() })
  const buttons = new Map<string, { disabled: boolean; click: () => void }>()
  async function render() {
    const app = createSSRApp(AdoptionSelectionDialog, { open: true })
    const stub = { props: ['title', 'label'], setup: (p: any, { slots }: any) => () => h('div', [p.title, p.label, slots.default?.(), slots.body?.(), slots.footer?.()]) }
    for (const name of ['UModal', 'UBadge', 'UAlert', 'UCheckbox', 'UIcon', 'USkeleton', 'NuxtLink']) app.component(name, stub)
    app.component('UTooltip', { props: ['text'], setup: (_: unknown, { slots }: any) => () => h('span', slots.default?.()) })
    app.component('UButton', { props: ['label', 'disabled'], setup: (p: any, { attrs }: any) => {
      buttons.set(p.label, { disabled: p.disabled, click: attrs.onClick })
      return () => h('button', { disabled: p.disabled }, p.label)
    } })
    return renderToString(app)
  }
  let html = await render()
  expect(html).toContain('0 selected')
  expect(html).toContain('399 Ready')
  expect(html).toContain('Review'); expect(html).not.toContain('/synthetic-fixture/')
  expect(buttons.get('Clear selection')?.disabled).toBe(true)
  buttons.get('Select all ready')!.click()
  html = await render()
  expect(html).toContain('399 selected'); expect(html).toContain('1 Needs decision')
  expect(action.preview).not.toHaveBeenCalled()
  expect(buttons.get('Select all ready')?.disabled).toBe(true)
  expect(buttons.get('Clear selection')?.disabled).toBe(false)
  action.phase.value = 'executing'
  await render()
  expect(buttons.get('Clear selection')?.disabled).toBe(true)
  action.phase.value = 'idle'
  buttons.get('Clear selection')!.click()
  expect(selection.selected.value).toEqual([])
})

it('selects newest only after an explicit request and only for content conflicts', async () => {
  const data = catalog(3)
  data.units[0]!.divergent = true
  data.units[0]!.state = 'content-differs'
  data.units[0]!.sources[0]!.newest = true
  data.units[1]!.state = 'line-endings-only'
  data.units[1]!.sources[0]!.newest = true
  const { selection } = setup(data)
  await selection.load()
  expect(selection.newestCandidates.value).toHaveLength(1)
  expect(selection.selected.value).toEqual([])
  selection.selectNewest()
  expect(selection.selected.value).toEqual(['sample-0'])
  expect(selection.choices.value['sample-0']).toBe(data.units[0]!.sources[0]!.source_id)
  selection.undoNewest()
  expect(selection.selected.value).toEqual([])
  expect(selection.choices.value['sample-0']).toBeUndefined()
})
it('aborts the prior compare request when another pair is opened', async () => {
  const { selection } = setup(catalog(2)); await selection.load()
  const signals: AbortSignal[] = []
  vi.stubGlobal('$fetch', vi.fn((_url, options) => { signals.push(options.signal); return new Promise(() => {}) }))
  void selection.compare('a', 'b'); void selection.compare('b', 'a')
  expect(signals[0]!.aborted).toBe(true)
  expect(signals[1]!.aborted).toBe(false)
  selection.cancel(); expect(signals[1]!.aborted).toBe(true)
})
it('undo restores explicit omissions as well as choices and selection', async () => {
  const data = catalog(2)
  data.units[0]!.divergent = true
  data.units[0]!.sources[0]!.newest = true
  const { selection } = setup(data)
  await selection.load()
  selection.select('sample-0', false)
  const before = [...selection.omitted.value]
  selection.selectNewest(); selection.undoNewest()
  expect(selection.omitted.value).toEqual(before)
  expect(selection.selected.value).toEqual([])
})
