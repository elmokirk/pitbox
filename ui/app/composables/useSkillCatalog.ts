import type { AuditResponse, PacksResponse, RegistryResponse, SearchResponse } from '#shared/types/pitbox'
import { auditTargetIds, groupAuditSkill, groupInstalled, isLinkedTarget } from '../utils/harnessStorage'
import { PAGE_SIZE } from '#shared/constants'
import { useFeedback } from './useFeedback'
import { filterSkills, type SkillFacets } from '../utils/skillFacets'
import { filterByInstallMode, type InstallMode } from '../utils/skillTableFilters'

import { sortSkills, type SkillSort } from '../utils/skillColumnMenu'
import { tagVocabulary } from '../utils/skillTags'
import { useAuditObservation } from './useAuditObservation'
import { filterBySource } from '../utils/skillSource'

const param = (value: unknown) => typeof value === 'string' ? value : ''

export function useSkillCatalog() {
  const toast = useToast()
  const feedback = useFeedback()
  const route = useRoute()
  const registryRequest = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
  const auditRequest = useLazyFetch<AuditResponse>('/api/harness-audit', { key: 'harness-audit' })
  const { data: packs } = useLazyFetch<PacksResponse>('/api/packs', { key: 'packs' })
  const { data, pending: registryPending, error, refresh: refreshRegistry } = registryRequest
  const { pending: auditPending, error: auditError, refresh: refreshAudit } = auditRequest
  const view = useState('pitbox:catalog-view', () => ({
    query: param(route.query.q),
    sourceQuery: param(route.query.source),
    facets: {
      areas: param(route.query.areas).split(',').filter(Boolean),
      tags: param(route.query.tags).split(',').filter(Boolean),
      lifecycle: param(route.query.lifecycle),
      installed: param(route.query.installed)
    } as SkillFacets,
    page: Math.max(1, Number(route.query.page) || 1),
    installMode: 'all' as InstallMode,
    sort: null as SkillSort | null
  }))
  const sort = toRef(view.value, 'sort')
  const query = toRef(view.value, 'query')
  const sourceQuery = toRef(view.value, 'sourceQuery')
  watch(() => route.query.source, value => { if (typeof value === 'string') sourceQuery.value = value }, { immediate: true })
  const facets = view.value.facets
  const page = toRef(view.value, 'page')
  const installMode = toRef(view.value, 'installMode')
  const refreshPending = shallowRef(false)
  const refreshError = shallowRef('')
  const { audit, auditState } = useAuditObservation(auditRequest, refreshPending, refreshError)
  async function refresh() {
    if (refreshPending.value) return
    refreshPending.value = true
    refreshError.value = ''
    try {
      // Both regenerate projections through the workspace-locked CLI.
      await $fetch('/api/registry', { query: { refresh: '1' } })
      await $fetch('/api/harness-audit', { query: { refresh: '1' } })
      await Promise.all([refreshRegistry(), refreshAudit()])
      if (error.value || auditError.value) throw error.value || auditError.value
      toast.add({ title: 'Updated just now' })
    } catch (cause) {
      refreshError.value = feedback.failure('Refresh Skills', cause)
    } finally { refreshPending.value = false }
  }
  const hits = shallowRef<SearchResponse | null>(null)
  const searching = shallowRef(false)
  const searchError = shallowRef('')
  // Same targets and order as the Choose harnesses matrix.
  const harnesses = computed(() => auditTargetIds(audit.value))
  // Filters match the Installations column: target ids with a copy, from the audit when it has per-target data.
  const auditByName = computed(() => new Map((audit.value?.skills || []).map(row => [row.name, row])))
  const rows = computed(() => (data.value?.skills || []).map((skill) => {
    const targets = audit.value?.install_targets && auditByName.value.get(skill.name)?.targets
    const packNames = (packs.value?.packs || []).filter(pack => pack.members.includes(skill.name)).map(pack => pack.name)
    return { ...skill, packs: packNames, installed_in: targets ? harnesses.value.filter(id => targets[id] && !['missing', 'linked'].includes(targets[id].kind)) : groupInstalled(skill.installed_in || [], audit.value?.storage_groups).filter(id => !isLinkedTarget(auditByName.value.get(skill.name), id) && (!audit.value?.install_targets || harnesses.value.includes(id))) }
  }))
  const auditRows = computed(() => audit.value?.skills.map(row => groupAuditSkill(row, audit.value?.storage_groups)) || null)
  const areas = computed(() => [...new Set(rows.value.map(s => s.category).filter((s): s is string => !!s))].sort())
  const tags = computed(() => data.value?.tag_vocabulary || tagVocabulary(rows.value))
  const searchText = computed(() => query.value.trim())
  const descriptionOnly = computed(() => /^".*"$/.test(searchText.value) || /^description:/i.test(searchText.value))
  const phrase = computed(() => searchText.value.replace(/^description:/i, '').replace(/^"|"$/g, '').trim().toLowerCase())

  watch([searchText, rows], ([text, skills], _old, cleanup) => {
    hits.value = null
    searchError.value = ''
    if (!text || !skills.length) { searching.value = false; return }
    searching.value = true
    const controller = new AbortController()
    let current = true
    const timeout = setTimeout(async () => {
      try {
        const response = await $fetch<SearchResponse>('/api/search', { query: { q: descriptionOnly.value ? phrase.value : text }, signal: controller.signal })
        if (current) hits.value = response
      } catch (cause) {
        if (current) searchError.value = feedback.failure('Search Skills', cause)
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
    const results = filterSkills(filterBySource(rows.value, sourceQuery.value), searchText.value ? hitsByName : null, facets)
    if (!searchText.value) return results.sort((a, b) => a.name.localeCompare(b.name))
    return results.map(skill => ({ ...skill, description: hitsByName.get(skill.name)?.description || skill.description }))
      .sort((a, b) => (hitsByName.get(a.name)?.index ?? Infinity) - (hitsByName.get(b.name)?.index ?? Infinity))
  })
  const selectionRows = computed(() => filterByInstallMode(sortSkills(filtered.value, sort.value), auditRows.value, installMode.value))
  const result = computed(() => ({ total: selectionRows.value.length, skills: selectionRows.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE) }))
  function changeFilter() { page.value = 1 }
  watch([installMode, sort, sourceQuery], changeFilter)
  watch(() => result.value.total, total => { page.value = Math.min(page.value, Math.max(1, Math.ceil(total / PAGE_SIZE))) })
  return { sort, rows, selectionRows, auditRows, auditState, auditPending, auditError, installMode, data, pending: registryPending, refreshing: refreshPending, error, refreshError, refresh, query, sourceQuery, facets, page, hits, searching, searchError, descriptionOnly, phrase, areas, tags, harnesses, result, changeFilter }
}
