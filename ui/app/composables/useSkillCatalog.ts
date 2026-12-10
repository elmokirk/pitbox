import type { AuditResponse, PacksResponse, RegistryResponse, SearchResponse } from '#shared/types/pitbox'
import { auditTargetIds, groupAuditSkill, groupInstalled, isLinkedTarget } from '../utils/harnessStorage'
import { PAGE_SIZE } from '#shared/constants'
import { filterSkills, type SkillFacets } from '../utils/skillFacets'
import { filterByInstallMode, type InstallMode } from '../utils/skillTableFilters'

import { sortSkills, type SkillSort } from '../utils/skillColumnMenu'
import { tagVocabulary } from '../utils/skillTags'
import { useAuditObservation } from './useAuditObservation'
import { filterBySource } from '../utils/skillSource'
import { isInboxRoot } from '../utils/view/skillPath'
import { observeWorkspaceReads } from './useOperations'
import { useFindingsRetry } from './useFindingsRetry'

const grouping = (value: unknown): 'source' | 'library' | 'lifecycle' | 'none' => value === 'source' || value === 'library' || value === 'lifecycle' ? value : 'none'
const param = (value: unknown) => typeof value === 'string' ? value : ''
const emptyInboxFilters = () => ({ query: '', sourceQuery: '', facets: { areas: [], tags: [], lifecycle: '', installed: '' } as SkillFacets })

export function useSkillCatalog() {
  const route = useRoute()
  const registryRequest = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
  const auditRequest = useLazyFetch<AuditResponse>('/api/harness-audit', { key: 'harness-audit' })
  const { data: packs, pending: packsPending, error: packsError, refresh: refreshPacks } = useLazyFetch<PacksResponse>('/api/packs', { key: 'packs' })
  const { data, pending: registryPending, error: registryError, refresh: refreshRegistry } = registryRequest
  const { pending: auditPending, error: auditError, refresh: refreshAudit } = auditRequest
  const findings = useFindingsRetry(data, refreshRegistry)
  const review = computed(() => route.query.review === '1')
  const initialQuery = review.value ? {} : route.query
  const view = useState('pitbox:catalog-view', () => ({
    query: param(initialQuery.q),
    sourceQuery: param(initialQuery.source),
    facets: {
      areas: param(initialQuery.areas).split(',').filter(Boolean),
      tags: param(initialQuery.tags).split(',').filter(Boolean),
      lifecycle: param(initialQuery.lifecycle),
      installed: param(initialQuery.installed)
    } as SkillFacets,
    group: grouping(initialQuery.group),
    page: Math.max(1, Number(initialQuery.page) || 1),
    installMode: 'all' as InstallMode,
    sort: null as SkillSort | null
  }))
  const group = computed({
    get: () => review.value ? 'source' as const : view.value.group,
    set: value => { if (!review.value) view.value.group = value }
  })
  const sort = toRef(view.value, 'sort')
  const inboxView = ref(emptyInboxFilters())
  const filters = computed(() => review.value ? inboxView.value : view.value)
  const query = computed({ get: () => filters.value.query, set: value => { filters.value.query = value } })
  const sourceQuery = computed({ get: () => filters.value.sourceQuery, set: value => { filters.value.sourceQuery = value } })
  const facets = computed(() => filters.value.facets)
  watch(review, () => { inboxView.value = emptyInboxFilters() })
  const page = toRef(view.value, 'page')
  watch(() => ({ ...route.query }), (value, previous) => {
    if (value.review === '1') return
    const leavingReview = previous?.review === '1'
    if (leavingReview ? value.group !== undefined : value.group !== previous?.group) group.value = grouping(value.group)
    if (leavingReview ? value.lifecycle !== undefined : value.lifecycle !== previous?.lifecycle) view.value.facets.lifecycle = param(value.lifecycle)
    if (typeof value.source === 'string') view.value.sourceQuery = value.source
    if (typeof value.q === 'string') view.value.query = value.q
  }, { immediate: true })
  const installMode = toRef(view.value, 'installMode')
  const refreshPending = shallowRef(false)
  const refreshError = shallowRef<unknown>(null)
  const error = computed(() => refreshError.value || registryError.value || auditError.value || packsError.value)
  const refreshed = shallowRef(false)
  const loading = computed(() => registryPending.value || auditPending.value || packsPending.value || refreshPending.value)
  const { audit, auditState } = useAuditObservation(auditRequest, refreshPending, refreshError)
  async function refresh() {
    if (refreshPending.value) return
    refreshPending.value = true
    refreshError.value = null
    refreshed.value = false
    findings.reset()
    try {
      await $fetch('/api/registry', { query: { refresh: '1' } })
      await $fetch('/api/harness-audit', { query: { refresh: '1' } })
      await Promise.all([refreshRegistry(), refreshAudit(), refreshPacks()])
      const failure = error.value
      if (failure) throw failure
      refreshed.value = true
    } catch (cause) {
      refreshError.value = cause
    } finally { refreshPending.value = false }
  }
  const hits = shallowRef<SearchResponse | null>(null)
  observeWorkspaceReads(() => data.value, () => auditRequest.data.value, () => hits.value)
  const searching = shallowRef(false)
  const searchError = shallowRef<unknown>(null)
  const harnesses = computed(() => auditTargetIds(audit.value))
  const auditByName = computed(() => new Map((audit.value?.skills || []).map(row => [row.name, row])))
  const rows = computed(() => (data.value?.skills || []).map((skill) => {
    const targets = audit.value?.install_targets && auditByName.value.get(skill.name)?.targets
    const packNames = (packs.value?.packs || []).filter(pack => pack.members.includes(skill.name)).map(pack => pack.name)
    return { ...skill, packs: packNames, installed_in: targets ? harnesses.value.filter(id => targets[id] && !['missing', 'linked'].includes(targets[id].kind)) : groupInstalled(skill.installed_in || [], audit.value?.storage_groups).filter(id => !isLinkedTarget(auditByName.value.get(skill.name), id) && (!audit.value?.install_targets || harnesses.value.includes(id))) }
  }))
  const auditRows = computed(() => audit.value?.skills.map(row => groupAuditSkill(row, audit.value?.storage_groups)) || null)
  const inboxRows = computed(() => rows.value.filter(isInboxRoot))
  const filterRows = computed(() => review.value ? inboxRows.value : rows.value)
  const areas = computed(() => [...new Set(filterRows.value.map(s => s.category).filter((s): s is string => !!s))].sort())
  const tags = computed(() => (!review.value && data.value?.tag_vocabulary) || tagVocabulary(filterRows.value))
  const searchText = computed(() => query.value.trim())
  const descriptionOnly = computed(() => /^".*"$/.test(searchText.value) || /^description:/i.test(searchText.value))
  const phrase = computed(() => searchText.value.replace(/^description:/i, '').replace(/^"|"$/g, '').trim().toLowerCase())

  watch([searchText, rows], ([text, skills], _old, cleanup) => {
    hits.value = null
    searchError.value = null
    if (!text || !skills.length) { searching.value = false; return }
    searching.value = true
    const controller = new AbortController()
    let current = true
    const timeout = setTimeout(async () => {
      try {
        const response = await $fetch<SearchResponse>('/api/search', { query: { q: descriptionOnly.value ? phrase.value : text }, signal: controller.signal })
        if (current) hits.value = response
      } catch (cause) {
        if (current) searchError.value = cause
      } finally { if (current) searching.value = false }
    }, 250)
    cleanup(() => { current = false; clearTimeout(timeout); controller.abort() })
  }, { immediate: true })

  const filtered = computed(() => {
    if (searchText.value && (!hits.value || searchError.value || searching.value)) return []
    const eligible = descriptionOnly.value
      ? hits.value?.results.filter(hit => hit.description?.toLowerCase().includes(phrase.value))
      : hits.value?.results
    const hitsByName = new Map((eligible || []).map((hit, index) => [hit.name, { index, description: hit.description }]))
    const results = filterSkills(filterBySource(filterRows.value, sourceQuery.value), searchText.value ? hitsByName : null, facets.value)
    if (!searchText.value) return results.sort((a, b) => a.name.localeCompare(b.name))
    return results.map(skill => ({ ...skill, description: hitsByName.get(skill.name)?.description || skill.description }))
      .sort((a, b) => (hitsByName.get(a.name)?.index ?? Infinity) - (hitsByName.get(b.name)?.index ?? Infinity))
  })
  const selectionRows = computed(() => review.value
    ? filtered.value
    : filterByInstallMode(sortSkills(filtered.value, sort.value), auditRows.value, installMode.value))
  const result = computed(() => ({ total: selectionRows.value.length, skills: selectionRows.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE) }))
  function changeFilter() { if (!review.value) page.value = 1 }
  watch([installMode, sort, () => view.value.sourceQuery, () => view.value.query], changeFilter)
  watch(() => result.value.total, total => { if (!review.value) page.value = Math.min(page.value, Math.max(1, Math.ceil(total / PAGE_SIZE))) })
  return { group, review, findingsStalled: findings.stalled, sort, rows, inboxRows, filterRows, selectionRows, auditRows, auditState, installMode, data, loading, refreshing: refreshPending, refreshed, error, packsError, refreshError, refresh, query, sourceQuery, facets, page, hits, searching, searchError, descriptionOnly, phrase, areas, tags, harnesses, result, changeFilter }
}
