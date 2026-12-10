import { computed, ref, shallowRef, type Ref } from 'vue'
import { importStatus } from '../utils/importReview'
import type { AdoptionCatalog, AdoptionSource } from '#shared/types/adoption'
import type { CopyDiff } from '#shared/types/pitbox'
import type { useActionPlan } from './useActionPlan'

export function useAdoptionSelection(action: ReturnType<typeof useActionPlan>, lastComplete: Ref<AdoptionCatalog | null> = shallowRef(null)) {
  const catalog = ref<AdoptionCatalog | null>(lastComplete.value)
  const loading = ref(!!lastComplete.value), error = shallowRef<unknown>(null)
  const selected = ref<string[]>([]), choices = ref<Record<string, string>>({})
  const autoChosen = ref(new Set<string>())
  const omitted = ref<string[]>([])
  const diff = ref<CopyDiff | null>(null), comparing = ref(false), compareError = ref('')
  const newestUndo = ref<{ selected: string[]; choices: Record<string,string>; omitted: string[]; autoChosen: string[] } | null>(null)
  let generation = 0, comparison = 0
  let controller: AbortController | undefined
  const executing = () => action.phase.value === 'executing'
  const selectionLocked = computed(() => loading.value || !!error.value || executing())
  const selectionLimit = computed(() => catalog.value?.selection_limit ?? 500)
  const chosen = (name: string) => catalog.value?.units.find(unit => unit.name === name)?.sources.find(source => source.source_id === choices.value[name])
  function invalidSource(source: AdoptionSource) { return !source.source_id || source.errors.length > 0 || source.conflicts.some(conflict => conflict.code === 'registry-collision') }
  const bulkEligible = computed(() => {
    const units = catalog.value?.units || [], excluded = new Set<string>(), owners = new Map<string, Set<string>>()
    for (const unit of units) {
      if (unit.divergent || !unit.sources.length || unit.sources.some(invalidSource)) excluded.add(unit.name)
      for (const source of unit.sources) {
        for (const conflict of source.conflicts) {
          excluded.add(unit.name)
          for (const name of conflict.units || []) excluded.add(name)
        }
        // Include names from every copy, even unchosen divergent or invalid sources.
        for (const entry of source.names) {
          if (!owners.has(entry.name)) owners.set(entry.name, new Set())
          owners.get(entry.name)!.add(unit.name)
        }
      }
    }
    for (const names of owners.values()) if (names.size > 1) for (const name of names) excluded.add(name)
    return units.filter(unit => !excluded.has(unit.name)).map(unit => unit.name)
  })
  const bulkAvailable = computed(() => bulkEligible.value.filter(name => !selected.value.includes(name) && !omitted.value.includes(name)))
  const canSelectConflictFree = computed(() => !!catalog.value?.complete && !selectionLocked.value && selected.value.length < selectionLimit.value && bulkAvailable.value.length > 0)
  const canClearSelection = computed(() => !selectionLocked.value && (selected.value.length > 0 || omitted.value.length > 0))
  const sourceIds = computed(() => selected.value.flatMap(name => chosen(name)?.source_id ? [chosen(name)!.source_id!] : []))
  const issues = computed(() => {
    const issues: string[] = [], owners = new Map<string, string>()
    if (selected.value.length > selectionLimit.value) issues.push(`Select at most ${selectionLimit.value} units for this installation; choose a smaller batch before review, then reload the catalog for the next batch.`)
    for (const name of selected.value) {
      const source = chosen(name)
      if (!source) { issues.push(`${name}: choose a source.`); continue }
      if (invalidSource(source)) issues.push(`${name}: source is invalid or conflicts with the workspace.`)
      for (const entry of source.names) {
        const owner = owners.get(entry.name)
        if (owner) issues.push(`${entry.name}: shared by ${owner} and ${name}; leave one whole unit out.`)
        owners.set(entry.name, name)
      }
    }
    return issues
  })
  const canReview = computed(() => !!catalog.value?.complete && !selectionLocked.value && selected.value.length > 0 && selected.value.length <= selectionLimit.value && !issues.value.length && sourceIds.value.length === selected.value.length)
  function invalidate() { action.cancel() }
  async function load() {
    if (executing()) return
    const current = ++generation
    invalidate(); autoChosen.value.clear(); selected.value = []; omitted.value = []; newestUndo.value = null
    choices.value = {}
    cancelCompare()
    loading.value = true; error.value = null
    try {
      const result = await $fetch<AdoptionCatalog>('/api/adoption/catalog')
      if (current !== generation) return
      if (!result.complete && catalog.value?.complete) {
        error.value = { data: { code: 'discovery-incomplete', message: 'Pitbox could not read all installed Skills.', hint: 'Check access to the agent folders, then retry.' } }
        return
      }
      if (result.complete) lastComplete.value = result
      catalog.value = result
      for (const unit of result.units) {
        // Only byte-identical sources may share a default. Divergent copies require a decision.
        if (!unit.divergent) {
          const source = unit.sources.find(source => !invalidSource(source))
          if (source?.source_id) choices.value[unit.name] = source.source_id
        }
      }
    } catch (cause) { if (current === generation) error.value = cause }
    finally { if (current === generation) loading.value = false }
  }
  function select(name: string, checked: boolean) {
    if (selectionLocked.value || !catalog.value?.units.some(unit => unit.name === name)) return
    newestUndo.value = null
    invalidate()
    selected.value = [...selected.value.filter(value => value !== name), ...(checked ? [name] : [])]
    omitted.value = [...omitted.value.filter(value => value !== name), ...(checked ? [] : [name])]
  }
  function selectConflictFree() {
    if (!canSelectConflictFree.value) return
    newestUndo.value = null
    invalidate()
    selected.value = [...selected.value, ...bulkAvailable.value.slice(0, selectionLimit.value - selected.value.length)]
  }
  const newestCandidates = computed(() => (catalog.value?.units || []).filter(unit => importStatus(unit) === 'Needs decision' && !choices.value[unit.name] && unit.sources.some(source => source.newest)))
  function selectNewest() {
    if (!catalog.value?.complete || selectionLocked.value) return
    const snapshot = { selected: [...selected.value], choices: { ...choices.value }, omitted: [...omitted.value], autoChosen: [...autoChosen.value] }
    for (const unit of newestCandidates.value) {
      if (!selected.value.includes(unit.name) && selected.value.length >= selectionLimit.value) break
      chooseSource(unit.name, unit.sources.find(source => source.newest)!.source_id!, true)
      select(unit.name, true)
    }
    newestUndo.value = snapshot
  }
  function undoNewest() {
    if (!newestUndo.value || selectionLocked.value) return
    invalidate(); autoChosen.value = new Set(newestUndo.value.autoChosen); selected.value = newestUndo.value.selected; choices.value = newestUndo.value.choices; omitted.value = newestUndo.value.omitted; newestUndo.value = null
  }
  function clearSelection() {
    if (!canClearSelection.value) return
    invalidate(); autoChosen.value.clear(); selected.value = []; omitted.value = []; newestUndo.value = null
    choices.value = Object.fromEntries(Object.entries(choices.value).filter(([name]) => !catalog.value?.units.find(u => u.name === name)?.divergent))
  }
  function chooseSource(name: string, id: string, automatic = false) {
    if (selectionLocked.value || !catalog.value?.units.find(unit => unit.name === name)?.sources.some(source => source.source_id === id)) return
    newestUndo.value = null
    if (automatic) autoChosen.value.add(name); else autoChosen.value.delete(name)
    invalidate(); choices.value = { ...choices.value, [name]: id }
    if (!selected.value.includes(name)) select(name, true)
    comparison++; diff.value = null; compareError.value = ''; comparing.value = false
  }
  function cancelCompare() { controller?.abort(); comparison++; comparing.value = false; diff.value = null; compareError.value = '' }
  async function compare(sourceId: string, baseId?: string) {
    controller?.abort()
    controller = new AbortController()
    const current = ++comparison
    diff.value = null; comparing.value = true; compareError.value = ''
    try {
      const result = await $fetch<CopyDiff>('/api/adoption/compare', { signal: controller.signal, query: { sourceId, ...(baseId ? { baseId } : {}) } })
      if (current === comparison) diff.value = result
    } catch (cause: any) { if (current === comparison) compareError.value = (cause?.statusCode || cause?.data?.statusCode) === 409 ? 'Source changed; reload the catalog' : cause?.data?.message || cause?.data?.statusMessage || 'Comparison unavailable. The source may have changed, or its folder and Skill name do not match the audited name. Inspect it locally or choose another copy.' }
    finally { if (current === comparison) comparing.value = false }
  }
  async function review() { if (canReview.value) await action.preview({ kind: 'adoptSelected', sourceIds: [...sourceIds.value] }) }
  function cancel() {
    if (executing()) return
    controller?.abort(); generation++; comparison++; invalidate(); catalog.value = null; selected.value = []; omitted.value = []; choices.value = {}; autoChosen.value.clear()
    diff.value = null; loading.value = false; comparing.value = false; error.value = null; compareError.value = ''
  }
  return { omitted, newestUndo, undoNewest, cancelCompare, newestCandidates, selectNewest, catalog, loading, error, selected, choices, sourceIds, issues, canReview, selectionLimit, bulkAvailable, canSelectConflictFree, canClearSelection, diff, comparing, compareError, load, select, selectConflictFree, clearSelection, chooseSource, compare, review, cancel, invalidSource }
}
