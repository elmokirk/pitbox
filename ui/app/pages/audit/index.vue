<script setup lang="ts">
import LoadingSkeleton from '../../components/LoadingSkeleton.vue'
import WorkspaceLoadError from '../../components/actions/WorkspaceLoadError.vue'
import WorkspaceActionTooltip from '../../components/actions/WorkspaceActionTooltip.vue'
import DoctorHealth from '../../components/installations/DoctorHealth.vue'
import type { DoctorResponse, AuditResponse } from '#shared/types/pitbox'
import AuditMatrix from '../../components/installations/AuditMatrix.vue'
import AgentTargetSelect from '../../components/brand/AgentTargetSelect.vue'
import { brandFor } from '../../utils/agentBrands'
import ActionPlanDialog from '../../components/actions/ActionPlanDialog.vue'
import { statusOptions, worstState, installationProblemSummary } from '../../utils/installationHealth'
import { filterInstallations } from '../../utils/installationFilters'
import { auditTargetIds, groupAuditSkill } from '../../utils/harnessStorage'
import AuditStatus from '../../components/installations/AuditStatus.vue'
import { useAuditObservation } from '../../composables/useAuditObservation'
import { observeWorkspaceReads, useOperations } from '../../composables/useOperations'
const auditRequest = useLazyFetch<AuditResponse>('/api/harness-audit', { key: 'harness-audit' })
const { pending, error, refresh: refreshView } = auditRequest
const { data: health, pending: healthPending, error: healthError, refresh: recheckHealth } = useLazyFetch<DoctorResponse>('/api/doctor', { key: 'doctor' })
const refreshing = shallowRef(false)
const refreshError = shallowRef<unknown>(null)
const { audit: data, auditState } = useAuditObservation(auditRequest, refreshing, refreshError)
observeWorkspaceReads(() => auditRequest.data.value)
const { current } = useOperations()
const updated = shallowRef(false)
async function refresh() {
  refreshing.value = true
  refreshError.value = null
  updated.value = false
  try {
    await $fetch('/api/harness-audit', { query: { refresh: '1' } })
    await refreshView()
    if (error.value) throw error.value
    if (data.value?.stale && !data.value.operation_running) throw new Error('Current installation verification is unavailable')
    updated.value = !data.value?.operation_running
  } catch (cause) {
    refreshError.value = cause
  } finally { refreshing.value = false }
}
watch(current, (operation, previous) => {
  if (!operation && previous && data.value?.operation_running && !refreshing.value) void refresh()
})
const mode = shallowRef('attention')
const query = shallowRef(typeof useRoute().query.q === 'string' ? useRoute().query.q as string : '')
const tool = ref('all')
const harnesses = computed(() => auditTargetIds(data.value))
const options = computed(() => harnesses.value.map(id => ({ value: id, label: brandFor(id).label })))
const allRows = computed(() => data.value?.skills.map(row => groupAuditSkill(row, data.value?.storage_groups)) || [])
const installationProblems = computed(() => installationProblemSummary(allRows.value, harnesses.value))
const visibleTargets = computed(() => tool.value === 'all' ? harnesses.value : [tool.value])
const statuses = computed(() => statusOptions(allRows.value, query.value, visibleTargets.value))
const foreignStatus = computed(() => statuses.value.find(status => status.key === 'foreign'))
const filterOptions = computed(() => [
  { label: 'Needs attention', value: 'attention', color: 'warning' as const, count: statuses.value.filter(s => s.rank > 1 && s.key !== 'foreign').reduce((sum, s) => sum + s.count, 0) },
  { label: 'All states', value: 'all', color: 'neutral' as const, count: statuses.value.reduce((sum, s) => sum + s.count, 0) },
  ...statuses.value
])
const selectedStatus = computed(() => filterOptions.value.find(status => status.value === mode.value))
const rows = computed(() => {
  const found = filterInstallations(allRows.value, query.value, 'all', tool.value)
  return found.filter(row => {
    const state = worstState(row, visibleTargets.value)
    return mode.value === 'all' || (mode.value === 'attention' ? state.rank > 1 && state.key !== 'foreign' : state.key === mode.value)
  })
})
const workspaceError = computed(() => refreshError.value || error.value)
const action = useActionPlan(undefined, () => workspaceError.value)
function openImport() { if (!action.blockIfWorkspaceUnavailable()) return navigateTo('/skills/import') }
function clearFilters() { query.value = ''; mode.value = 'all'; tool.value = 'all' }
</script>

<template>
  <section class="audit">
    <div class="heading"><p>See where Skills are installed and what needs attention.</p><UTooltip :text="`Snapshot: ${data?.generated || 'loading'}`"><UButton icon="i-lucide-refresh-cw" color="neutral" variant="outline" label="Refresh audit" :disabled="pending" :loading="refreshing" @click="refresh()" /></UTooltip></div>
    <DoctorHealth :data="health" :installations="installationProblems" :pending="healthPending" :error="healthError" @recheck="recheckHealth()" />
    <AuditStatus :state="auditState" :previous="!!data" :has-targets="!!harnesses.length" />
    <LoadingSkeleton v-if="(pending || refreshing) && !data" label="Auditing installed Skills in all agent folders..." shape="table" :rows="8" :columns="7" />
    <UBadge v-if="updated && auditState === 'ready'" color="success" variant="subtle" role="status" class="mb-4">Updated just now</UBadge>
    <WorkspaceLoadError v-if="refreshError || error" :cause="refreshError || error" title="Installation audit unavailable" :pending="refreshing" @retry="refresh" />
    <div v-if="data && harnesses.length" id="installation-findings" :aria-busy="pending || refreshing" :class="{ 'opacity-50': pending || refreshing }">
      <div class="sb-toolbar mb-4" role="search" aria-label="Find and filter installations">
        <UInput v-model="query" type="search" icon="i-lucide-search" aria-label="Find installed skill" placeholder="Find a Skill..." class="installation-search w-full sm:flex-1" />
        <AgentTargetSelect v-model="tool" :items="[{ label: 'All agents', value: 'all' }, ...options]" aria-label="Agent to inspect" />
        <USelect v-model="mode" :items="filterOptions" aria-label="Filter findings">
          <template #item-label="{ item }"><UBadge :color="item.color" variant="subtle">{{ item.label }} ({{ item.count }})</UBadge></template>
          <template #default><UBadge :color="selectedStatus?.color || 'neutral'" variant="subtle">{{ selectedStatus?.label }}</UBadge></template>
        </USelect>
        <UButton v-if="foreignStatus?.count" color="info" variant="soft" size="sm" :aria-pressed="mode === 'foreign'" :label="`Not in workspace (${foreignStatus!.count})`" @click="mode = 'foreign'" />
        <WorkspaceActionTooltip v-if="mode === 'foreign' && rows.length" :blocked="!!workspaceError" write v-slot="{ busy: operationBusy }">
          <UTooltip :disabled="operationBusy || !!workspaceError" text="List filters do not carry over. The page starts with nothing selected."><UButton color="primary" label="Bring installed Skills…" :disabled="operationBusy || !!workspaceError || auditState !== 'ready' || pending || refreshing" @click="openImport()" /></UTooltip>
        </WorkspaceActionTooltip>
        <span class="sb-count">{{ rows.length }} {{ rows.length === 1 ? 'result' : 'results' }}</span>
      </div>
      <AuditMatrix v-if="rows.length" :rows="rows" :groups="data.storage_groups" :harnesses="visibleTargets" :workspace-blocked="!!workspaceError" @blocked="action.blockIfWorkspaceUnavailable" />
      <div v-if="!rows.length" class="empty">
        <template v-if="auditState !== 'ready'"><p>Installation results are not current verification. Refresh to check again.</p></template>
        <template v-else-if="!data.skills.some(skill => skill.targets ? Object.values(skill.targets).some(target => !['missing', 'linked'].includes(target.kind)) : skill.present?.length)">
          <p>Nothing is installed in your agents yet. Open Skills and choose "Manage in agents" in the row menu to review your first installation.</p>
          <UButton to="/" label="Open Skills to install" variant="link" />
        </template>
        <template v-else><p>No findings match. Clear your search or choose All states to see installed Skills.</p><UButton label="Clear filters" variant="link" @click="clearFilters" /></template>
      </div>
    </div>
    <ActionPlanDialog :action="action" />
  </section>
</template>

<style scoped>
.heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; color: var(--sb-muted); margin-bottom: 20px; font-size: 14px; }
@media (max-width: 639px) { .installation-search { flex: 0 0 100%; width: 100%; } }
</style>
