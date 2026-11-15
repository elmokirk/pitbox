import { computed, ref } from 'vue'
import type { AdoptionCatalog, AdoptionSource } from '#shared/types/adoption'
import type { CopyDiff } from '#shared/types/pitbox'
import type { useActionPlan } from './useActionPlan'

export function useAdoptionSelection(action: ReturnType<typeof useActionPlan>) {
  const catalog = ref<AdoptionCatalog | null>(null)
  const loading = ref(false), error = ref('')
  const selected = ref<string[]>([]), choices = ref<Record<string, string>>({})
  const omitted = ref<string[]>([])
  const diff = ref<CopyDiff | null>(null), comparing = ref(false), compareError = ref('')
  let generation = 0, comparison = 0
  const executing = () => action.phase.value === 'executing'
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
  const individualReviewCount = computed(() => (catalog.value?.units || []).filter(unit => !bulkEligible.value.includes(unit.name) && !selected.value.includes(unit.name) && !omitted.value.includes(unit.name)).length)
  const canSelectConflictFree = computed(() => !!catalog.value?.complete && !loading.value && !executing() && selected.value.length < selectionLimit.value && bulkAvailable.value.length > 0)
  const canClearSelection = computed(() => !executing() && (selected.value.length > 0 || omitted.value.length > 0))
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
  const canReview = computed(() => !!catalog.value?.complete && !loading.value && !executing() && selected.value.length > 0 && selected.value.length <= selectionLimit.value && !issues.value.length && sourceIds.value.length === selected.value.length)
  function invalidate() { action.cancel() }
  async function load() {
    if (executing()) return
    const current = ++generation
    invalidate(); selected.value = []; omitted.value = []; choices.value = {}; catalog.value = null
    comparison++; diff.value = null; compareError.value = ''; comparing.value = false
    loading.value = true; error.value = ''
    try {
      const result = await $fetch<AdoptionCatalog>('/api/adoption/catalog')
      if (current !== generation) return
      catalog.value = result
      for (const unit of result.units) {
        // Only byte-identical sources may share a default. Divergent copies require a decision.
        if (!unit.divergent) {
          const source = unit.sources.find(source => !invalidSource(source))
          if (source?.source_id) choices.value[unit.name] = source.source_id
        }
      }
    } catch { if (current === generation) error.value = 'Catalog unavailable. Reload to inspect installed sources; nothing can be applied.' }
    finally { if (current === generation) loading.value = false }
  }
  function select(name: string, checked: boolean) {
    if (executing() || !catalog.value?.units.some(unit => unit.name === name)) return
    invalidate()
    selected.value = [...selected.value.filter(value => value !== name), ...(checked ? [name] : [])]
    omitted.value = [...omitted.value.filter(value => value !== name), ...(checked ? [] : [name])]
  }
  function selectConflictFree() {
    if (!canSelectConflictFree.value) return
    invalidate()
    selected.value = [...selected.value, ...bulkAvailable.value.slice(0, selectionLimit.value - selected.value.length)]
  }
  function clearSelection() {
    if (!canClearSelection.value) return
    invalidate(); selected.value = []; omitted.value = []
  }
  function chooseSource(name: string, id: string) {
    if (executing() || !catalog.value?.units.find(unit => unit.name === name)?.sources.some(source => source.source_id === id)) return
    invalidate(); choices.value = { ...choices.value, [name]: id }
    comparison++; diff.value = null; compareError.value = ''; comparing.value = false
  }
  async function compare(sourceId: string, baseId?: string) {
    const current = ++comparison
    diff.value = null; comparing.value = true; compareError.value = ''
    try {
      const result = await $fetch<CopyDiff>('/api/adoption/compare', { query: { sourceId, ...(baseId ? { baseId } : {}) } })
      if (current === comparison) diff.value = result
    } catch { if (current === comparison) compareError.value = 'Comparison unavailable. The source may have changed, or its folder and Skill name do not match the audited name. Inspect it locally or choose another copy.' }
    finally { if (current === comparison) comparing.value = false }
  }
  async function review() { if (canReview.value) await action.preview({ kind: 'adoptSelected', sourceIds: [...sourceIds.value] }) }
  function cancel() {
    if (executing()) return
    generation++; comparison++; invalidate(); catalog.value = null; selected.value = []; omitted.value = []; choices.value = {}
    diff.value = null; loading.value = false; comparing.value = false; error.value = ''; compareError.value = ''
  }
  return { catalog, loading, error, selected, choices, sourceIds, issues, canReview, selectionLimit, bulkAvailable, individualReviewCount, canSelectConflictFree, canClearSelection, diff, comparing, compareError, load, select, selectConflictFree, clearSelection, chooseSource, compare, review, cancel, invalidSource }
}
