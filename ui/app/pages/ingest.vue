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

const { data: intake, pending: intakePending, error: intakeError, refresh: refreshIntake } = useLazyFetch<{ raw: RawItem[] }>('/api/ingest', { key: 'ingest' })
const { data: requests, pending: requestsPending, error: requestsError, refresh: refreshRequests } = useLazyFetch<RequestsResponse>('/api/requests', { key: 'requests' })
const { data: registry, pending: registryPending, error: registryError, refresh: refreshRegistry } = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry' })
const { approved, today: decidedToday } = useDecidedRequests(requests)
const installedOlder = ref(false)
const action = useActionPlan(async () => {
  installedOlder.value = !!(action.receipt.value?.data?.applied as { installed_copies_older?: boolean } | undefined)?.installed_copies_older
  await Promise.all([refreshIntake(), refreshRequests(), refreshRegistry()])
})
const followUpOpen = ref(false)
const followUpNames = ref<string[]>([])
function followUp(intent: ActionIntent) {
  if (intent.kind === 'manageInstall' && !intent.targets.length) { followUpNames.value = intent.names; followUpOpen.value = true }
  else void action.preview(intent)
}
const candidates = computed(() => (registry.value?.skills || []).filter(s => s.lifecycle === 'inbox'))
const reviewCount = computed(() => candidates.value.filter(isInboxRoot).length)
const { refreshing, retry, retryable, updated } = useInboxRetry([refreshIntake, refreshRequests, refreshRegistry], [intakeError, requestsError, registryError])
</script>

<template>
  <div class="inbox">
    <div class="sb-toolbar mb-5"><p class="text-sm text-muted grow">Add sources, review candidates and respond to your agents.</p><UButton v-if="registry && !registryPending && !registryError" to="/?lifecycle=inbox&amp;group=library&amp;review=1" color="neutral" variant="outline" :label="'To review ' + reviewCount" /><UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" :label="retryable ? 'Retry inbox' : 'Refresh inbox'" :loading="refreshing" :disabled="refreshing" @click="retry" /></div>
    <p v-if="retryable" role="alert">Some inbox data is unavailable. {{ intakeError?.message || requestsError?.message || registryError?.message }}. Refresh after checking the CLI.</p>
    <p v-if="updated && !refreshing && !retryable" role="status" class="text-sm text-muted mb-4">Updated just now</p>
    <SkillLoadFailures :failures="registry?.load_failures" />
    <UTabs :items="[{ label: 'Sources & candidates', slot: 'sources', value: 'sources' }, { label: 'Agent requests', slot: 'requests', value: 'requests' }]" default-value="sources" variant="pill" :ui="{ content: 'pt-5', list: 'flex-wrap h-auto', trigger: 'whitespace-normal grow justify-center' }">
      <template #sources><LoadingSkeleton v-if="intakePending || registryPending" label="Loading sources and candidates" :rows="4" /><SourceIntake v-else-if="intake && registry && !intakeError" :raw="intake.raw" :candidates="candidates" :busy="action.phase.value === 'executing'" @staged="refreshIntake" @ingest="action.preview({ kind: 'ingest', ...$event })" @activate="action.preview({ kind: 'activate', name: $event })" /></template>
      <template #requests><LoadingSkeleton v-if="requestsPending" label="Loading agent requests" :rows="4" /><RequestQueue v-else-if="requests && !requestsError" :pending="requests.pending" :approved="approved" :decided="decidedToday" :busy="action.phase.value === 'executing'" @follow-up="followUp" @decide="(id, decision, answers, reason) => action.preview({ kind: 'requestDecision', id, decision, answers, ...(reason ? { reason } : {}) })" /></template>
    </UTabs>
    <p v-if="installedOlder" role="status">Installed copies are now older; review them under <NuxtLink to="/audit">Installations</NuxtLink>.</p>
    <ManageAgentsDialog v-if="followUpOpen" v-model:open="followUpOpen" :names="followUpNames" />
    <ActionPlanDialog :action="action" />
  </div>
</template>

<style scoped>
.inbox { min-width: 0; }
</style>
