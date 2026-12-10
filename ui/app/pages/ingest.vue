<script setup lang="ts">
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import SkillLoadFailures from '../components/skills/SkillLoadFailures.vue'
import type { RegistryResponse, RawItem, RequestsResponse, ActionIntent } from '#shared/types/pitbox'
import { useDecidedRequests } from '../composables/useDecidedRequests'
import { useInboxRetry } from '../composables/useInboxRetry'
import { isInboxRoot } from '../utils/view/skillPath'
import SourceIntake from '../components/inbox/SourceIntake.vue'
import RequestQueue from '../components/inbox/RequestQueue.vue'
import ManageAgentsDialog from '../components/skills/ManageAgentsDialog.vue'
import ActionPlanDialog from '../components/actions/ActionPlanDialog.vue'
import WorkspaceLoadError from '../components/actions/WorkspaceLoadError.vue'
import WorkspaceActionTooltip from '../components/actions/WorkspaceActionTooltip.vue'
import { observeWorkspaceReads } from '../composables/useOperations'

const { data: intake, pending: intakePending, error: intakeError, refresh: refreshIntake } = useLazyFetch<{ raw: RawItem[] }>('/api/ingest', { key: 'ingest' })
const { data: requests, pending: requestsPending, error: requestsError, refresh: refreshRequests } = useLazyFetch<RequestsResponse>('/api/requests', { key: 'requests' })
const { data: registry, pending: registryPending, error: registryError, refresh: refreshRegistry } = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
observeWorkspaceReads(() => registry.value)
const workspaceError = computed(() => registryError.value || intakeError.value || requestsError.value)
const { approved, today: decidedToday } = useDecidedRequests(requests)
const installedOlder = ref(false)
const action = useActionPlan(async () => {
  installedOlder.value = !!(action.receipt.value?.data?.applied as { installed_copies_older?: boolean } | undefined)?.installed_copies_older
  await Promise.all([refreshIntake(), refreshRequests(), refreshRegistry()])
}, () => workspaceError.value)
const followUpOpen = ref(false)
const followUpNames = ref<string[]>([])
function followUp(intent: ActionIntent) {
  if (action.blockIfWorkspaceUnavailable()) return
  if (intent.kind === 'manageInstall' && !intent.targets.length) { followUpNames.value = intent.names; followUpOpen.value = true }
  else void action.preview(intent)
}
const reviewCount = computed(() => (registry.value?.skills || []).filter(isInboxRoot).length)
// Navigation only: the review page itself guards every write.
const reviewLabel = computed(() => `Review ${reviewCount.value} ${reviewCount.value === 1 ? 'Skill' : 'Skills'}`)
const reviewRoute = { path: '/', query: { review: '1' } }
const { refreshing, retry, retryable, updated } = useInboxRetry([refreshIntake, refreshRequests, refreshRegistry], [intakeError, requestsError, registryError])
</script>

<template>
  <div class="inbox">
    <div class="sb-toolbar mb-5">
      <p class="text-sm text-muted grow">Add Sources, review new Skills and respond to your agents.</p>
      <WorkspaceActionTooltip v-if="workspaceError || (registry && !registryPending)" :blocked="!!workspaceError">
        <UButton :to="workspaceError ? undefined : reviewRoute" icon="i-lucide-list-checks" :color="reviewCount ? 'primary' : 'neutral'" :variant="reviewCount ? 'solid' : 'outline'" :label="reviewLabel" :disabled="!!workspaceError" @click="action.blockIfWorkspaceUnavailable()" />
      </WorkspaceActionTooltip>
      <UButton v-if="!retryable" color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Refresh inbox" :loading="refreshing" @click="retry" />
    </div>
    <WorkspaceLoadError v-if="retryable" :cause="workspaceError" title="Some Inbox data is unavailable" :pending="refreshing" @retry="retry" />
    <p v-if="updated && !refreshing && !retryable" role="status" class="text-sm text-muted mb-4">Updated just now</p>
    <SkillLoadFailures :failures="registry?.load_failures" />
    <UTabs :items="[{ label: 'Sources', slot: 'sources', value: 'sources' }, { label: 'Agent requests', slot: 'requests', value: 'requests' }]" default-value="sources" variant="pill" :ui="{ content: 'pt-5', list: 'flex-wrap h-auto', trigger: 'whitespace-normal grow justify-center' }">
      <template #sources><LoadingSkeleton v-if="intakePending || registryPending" label="Loading Sources" :rows="4" /><SourceIntake v-else-if="intake && registry" :raw="intake.raw" :busy="action.phase.value === 'executing'" :workspace-blocked="!!workspaceError" @blocked="action.blockIfWorkspaceUnavailable" @staged="refreshIntake" @ingest="action.preview({ kind: 'ingest', ...$event })" /></template>
      <template #requests><LoadingSkeleton v-if="requestsPending" label="Loading agent requests" :rows="4" /><RequestQueue v-else-if="requests" :pending="requests.pending" :approved="approved" :decided="decidedToday" :busy="action.phase.value === 'executing'" :workspace-blocked="!!workspaceError" @blocked="action.blockIfWorkspaceUnavailable" @follow-up="followUp" @decide="(id, decision, answers, reason, acceptFindings) => action.preview({ kind: 'requestDecision', id, decision, answers, ...(reason ? { reason } : {}), ...(acceptFindings ? { acceptFindings } : {}) })" /></template>
    </UTabs>
    <p v-if="installedOlder" role="status">Installed copies are now older; review them under <NuxtLink to="/audit">Installations</NuxtLink>.</p>
    <ManageAgentsDialog v-if="followUpOpen" v-model:open="followUpOpen" :names="followUpNames" :workspace-error="workspaceError" />
    <ActionPlanDialog :action="action" />
  </div>
</template>

<style scoped>
.inbox { min-width: 0; }
</style>
