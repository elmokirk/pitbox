<script setup lang="ts">
import LoadingSkeleton from '../LoadingSkeleton.vue'
import RequestChanges from './RequestChanges.vue'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import type { CopyDiff, SkillScan, RequestSummary, ActionIntent } from '#shared/types/pitbox'
import { useFeedback } from '../../composables/useFeedback'
import { requesterLabel, decisionBadge, decisionNextStep, requestFollowUp, requestActionLabel } from '#shared/requestFeedback'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
const props = defineProps<{ pending: RequestSummary[]; decided?: RequestSummary[]; approved?: RequestSummary[]; busy: boolean; workspaceBlocked?: boolean }>()
const emit = defineEmits<{ decide: [id: string, decision: 'approve' | 'deny', answers: string[], reason?: string, acceptFindings?: true]; followUp: [intent: ActionIntent]; blocked: [] }>()
const busy = computed(() => props.busy || props.workspaceBlocked)
const feedback = useFeedback()
const detail = ref<Record<string, unknown> | null>(null)
const open = ref(false)
const loading = ref(false)
const error = ref('')
const answers = ref<string[]>([])
const reason = ref('')
const diff = ref<CopyDiff>()
const scan = ref<SkillScan>()
type SourceRisk = { name: string; findings: Array<{ rule: string; file: string; line: number }> }
const risks = ref<SourceRisk[]>([])
const acceptRisks = ref(false)
const installSource = computed(() => detail.value?.action === 'install-source')
const risksPending = computed(() => installSource.value && risks.value.length > 0 && !acceptRisks.value)
const proposal = computed(() => detail.value?.kind === 'propose_skill' || detail.value?.action === 'propose')
const missingTargets = computed(() => detail.value?.action === 'unsync' && (!Array.isArray(detail.value.targets) || !detail.value.targets.length))
async function inspect(id: string) {
  if (props.workspaceBlocked) return emit('blocked')
  detail.value = null
  diff.value = undefined
  scan.value = undefined
  risks.value = []
  acceptRisks.value = false
  error.value = ''
  answers.value = []
  reason.value = ''
  loading.value = true
  open.value = true
  try {
    const result = await $fetch<{ request: Record<string, unknown>; diff?: CopyDiff; scan?: SkillScan; risks?: SourceRisk[] }>('/api/requests/detail', { query: { id } })
    const { request } = result
    detail.value = request
    diff.value = result.diff
    scan.value = result.scan
    risks.value = result.risks || []
    answers.value = (Array.isArray(request.questions) ? request.questions : []).map(() => '')
  } catch (cause) {
    error.value = feedback.failure('Open request', cause)
  } finally {
    loading.value = false
  }
}
function decide(decision: 'approve' | 'deny') {
  if (typeof detail.value?.id !== 'string') return
  open.value = false
  if (decision === 'approve' && installSource.value && acceptRisks.value) emit('decide', detail.value.id, decision, [...answers.value], undefined, true)
  else emit('decide', detail.value.id, decision, [...answers.value], decision === 'deny' ? reason.value : undefined)
}
</script>
<template>
  <section>
    <p class="text-sm text-muted mb-5">
      Your agents propose changes here. Approving a file proposal applies the reviewed files to your workspace.
      Approving a status or installation request shows the reviewed plan and applies it when you confirm.
    </p>
    <ul>
      <li v-for="request in pending" :key="request.id" class="request-row">
        <UIcon name="i-lucide-message-square" class="size-4 text-muted" />
        <div class="grow min-w-0">
          <strong class="font-medium break-words">{{ request.skill }}</strong>
          <p class="text-sm text-muted">Requested by {{ requesterLabel(request.requested_by) }}</p>
          <p class="text-xs text-muted">{{ requestActionLabel(request.action) }} · {{ request.reason || 'No reason provided' }}</p>
          <div v-if="request.targets?.length" class="flex flex-wrap items-center gap-2 text-xs text-muted">Targets: <AgentTargetLabel v-for="target in request.targets" :key="target" :target="target" short /></div>
          <p v-else-if="request.action === 'unsync'" class="text-sm text-muted">Ask the agent to re-request with targets. Reject this request.</p>
        </div>
        <WorkspaceActionTooltip :blocked="!!workspaceBlocked"><UButton color="neutral" variant="outline" size="sm" label="Review" :disabled="workspaceBlocked" @click="inspect(request.id)" /></WorkspaceActionTooltip>
      </li>
    </ul>
    <div v-if="!pending.length && !approved?.length" class="empty">
      <UIcon name="i-lucide-check" class="size-6 mb-3" />
      <p>You're up to date. No pending agent requests. Connect your agent using the sidebar, then ask it to propose a Skill or request a change.</p>
    </div>
    <section v-if="approved?.length" aria-label="Approved, waiting for you" class="mt-6">
      <h2>Approved, waiting for you</h2>
      <article v-for="request in approved" :key="request.id" class="request-decision">
        <div><UBadge color="success">Approved</UBadge> <strong>{{ request.skill }}</strong></div>
        <p>Requested by {{ requesterLabel(request.requested_by) }}</p>
        <div v-if="request.targets?.length" class="flex flex-wrap items-center gap-2">Targets: <AgentTargetLabel v-for="target in request.targets" :key="target" :target="target" short /></div>
        <p>{{ decisionNextStep(request.status, request.action, request.completed) }}</p>
        <div class="sb-action-row"><WorkspaceActionTooltip v-if="requestFollowUp(request)" :blocked="!!workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton color="neutral" variant="outline" :disabled="operationBusy || busy" :label="requestFollowUp(request)!.label" @click="emit('followUp', requestFollowUp(request)!.intent)" /></WorkspaceActionTooltip></div>
      </article>
    </section>
    <details v-if="decided?.length" aria-label="Done today" class="mt-6">
      <summary>Done today</summary>
      <article v-for="request in decided" :key="request.id" class="request-decision">
        <div>
          <UBadge :color="decisionBadge(request).color">{{ decisionBadge(request).label }}</UBadge> <strong>{{ request.skill }}</strong>
        </div>
        <p>Requested by {{ requesterLabel(request.requested_by) }}</p>
        <p>{{ request.completed === true ? 'The approved action is complete.'
          : decisionNextStep(request.status, request.action, request.completed) }}</p>
        <WorkspaceActionTooltip v-if="request.completed !== true && requestFollowUp(request)" :blocked="!!workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton class="mt-2 justify-self-start" color="neutral" variant="outline" :disabled="operationBusy || busy" :label="requestFollowUp(request)!.label" @click="emit('followUp', requestFollowUp(request)!.intent)" /></WorkspaceActionTooltip>
      </article>
    </details>
    <UModal v-model:open="open" title="Review agent request" :ui="{ content: 'sm:max-w-6xl' }" description="Inspect the file differences and scan before confirming a plan.">
      <template #body>
        <LoadingSkeleton v-if="loading" label="Loading the complete draft" :rows="6" />
        <UAlert v-if="error" color="error" title="Draft unavailable" :description="error" />
        <template v-if="detail">
          <div class="sb-notice">
            <strong>{{ detail.skill }}</strong>
            <p>Requested by {{ requesterLabel(detail.requested_by) }}</p>
            <p class="mt-1 text-sm">{{ detail.reason || 'No reason provided' }}</p>
            <div v-if="Array.isArray(detail.targets) && detail.targets.length" class="mt-1 flex flex-wrap items-center gap-2 text-sm">Targets: <AgentTargetLabel v-for="target in detail.targets" :key="String(target)" :target="String(target)" short /></div>
            <p v-if="missingTargets" class="mt-1 text-sm">Ask the agent to re-request with targets. Reject this request.</p>
          </div>
          <div v-if="Array.isArray(detail.questions)" class="grid gap-3">
            <UFormField v-for="(question, index) in detail.questions" :key="index" :label="String(question?.q || JSON.stringify(question))">
              <UInput class="w-full" :model-value="answers[index] || ''" @update:model-value="answers[index] = String($event)" />
            </UFormField>
          </div>
          <UFormField label="Reason for denial (optional)" description="Tell the agent what to change before trying again.">
            <UTextarea v-model="reason" :maxlength="1024" class="w-full" />
          </UFormField>
          <div v-if="installSource" class="grid gap-3 text-sm" data-testid="install-source-review">
            <p>Install every Skill of the GitHub Source <strong>{{ detail.skill }}</strong> in the agents above. Approval previews the same reviewed plan as <code>pitbox add</code> and runs it after you confirm.</p>
            <div v-if="risks.length" class="sb-notice">
              <p><strong>{{ risks.map(risk => risk.name).join(', ') }}</strong> {{ risks.length === 1 ? 'has' : 'have' }} High findings.</p>
              <ul class="mt-2"><li v-for="risk in risks" :key="risk.name"><span v-for="finding in risk.findings" :key="finding.rule + finding.file + finding.line" class="block">{{ risk.name }}: {{ finding.rule }} {{ finding.file }}:{{ finding.line }}</span></li></ul>
              <UCheckbox v-model="acceptRisks" class="mt-3" label="I reviewed these findings and accept them for exactly these files" />
            </div>
          </div>
          <RequestChanges v-else :name="String(detail.skill)" :diff="diff" :scan="scan" />
          <details class="text-sm text-muted">
            <summary>Complete request record</summary>
            <pre class="draft sb-code mt-3" tabindex="0" aria-label="Complete agent request">{{ JSON.stringify(detail, null, 2) }}</pre>
          </details>
          <p v-if="installSource" class="text-sm text-muted">{{ risksPending ? 'Accept the findings above, or deny the request.' : 'Approval installs these Skills after you confirm the plan.' }}</p>
          <p v-else-if="proposal" class="text-sm text-muted">
            Approval applies these files. New Skills go to Inbox.
            Existing Skills keep their current status. Installed copies stay unchanged.
          </p>
          <p v-else class="text-sm text-muted">Approval shows the reviewed plan. Confirming it applies the change.</p>
        </template>
      </template>
      <template #footer>
        <UButton color="neutral" variant="outline" label="Close" @click="open = false" />
        <WorkspaceActionTooltip v-if="detail" :blocked="!!workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton color="error" variant="outline" :disabled="operationBusy || busy" :label="missingTargets ? 'Reject request' : 'Review denial'" @click="decide('deny')" /></WorkspaceActionTooltip>
        <WorkspaceActionTooltip v-if="detail && !missingTargets" :blocked="!!workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton :disabled="operationBusy || busy || risksPending" :label="installSource ? 'Review installation' : proposal ? `Apply these files to ${detail.skill} ${diff?.workspace.path ? '(keep current status)' : '(Inbox)'}` : 'Review approval'" @click="decide('approve')" /></WorkspaceActionTooltip>
      </template>
    </UModal>
  </section>
</template>
<style scoped>
.request-row { display: flex; align-items: center; gap: 12px; padding: 14px 4px; border-bottom: 1px solid var(--sb-line); }
.request-decision { display: grid; gap: 6px; padding: 16px 0; border-bottom: 1px solid var(--sb-line); font-size: 14px; }
.draft { max-height: 360px; overflow: auto; padding: 12px; border: 1px solid var(--sb-line); border-radius: var(--sb-radius); }
</style>
