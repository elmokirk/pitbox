<script setup lang="ts">
import LoadingSkeleton from '../LoadingSkeleton.vue'
import { computed, ref, watch, resolveComponent } from 'vue'
import InlineDialog from '../actions/InlineDialog'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import AgentTargetText from '../brand/AgentTargetText.vue'
import TargetChangeSummary from '../brand/TargetChangeSummary.vue'
import { independentInstallTargets } from '../../utils/harnessStorage'
import { brandFor } from '../../utils/agentBrands'
import SkillScanBlock from './SkillScanBlock.vue'
import LifecycleBadge from '../LifecycleBadge.vue'
import type { ActionPreview, ActionReceipt, AuditResponse, RegistryResponse, SkillScan } from '#shared/types/pitbox'
import { actionSummary, resultTitles } from '../../utils/view/actionSummary'
import BatchReceiptItems from '../actions/BatchReceiptItems.vue'
import ActionErrorDetails from '../actions/ActionErrorDetails.vue'
import { actionWarnings } from '../../utils/view/actionWarnings'
import { unlistedReceiptErrors, workspaceErrorDetail } from '#shared/actionError'
import WorkspaceActionTooltip from '../actions/WorkspaceActionTooltip.vue'
import { MANAGE_CHUNK, activationChanges, chunkChanges, loadManageState, matrixCell, packCheck, togglePack, manageChanges, previewChanges, executeChanges, type ManageState, type MatrixCell } from '../../utils/manageAgents'
import { useFeedback } from '../../composables/useFeedback'
import { planSummary } from '../../utils/view/planSummary'

import OperationProgress from '../actions/OperationProgress.vue'
import { useOperations } from '../../composables/useOperations'

const { current, activity } = useOperations()
const props = defineProps<{ names: string[]; pack?: string; activateOnly?: boolean; embedded?: boolean; workspaceError?: unknown }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ done: []; busy: [value: boolean] }>()
const feedback = useFeedback()
const state = ref<ManageState | null>(null)
const cells = ref<MatrixCell[]>([])
const loading = ref(false)
const error = ref('')
const reviewing = ref(false)
const busy = ref(false)
const applying = ref(false)
const activeBatch = computed(() => applying.value && current.value && ['sync-all', 'deactivate-selected'].includes(current.value.kind) ? current.value : null)
const canClose = computed(() => !busy.value || !!activeBatch.value)
const verification = ref<'idle' | 'checking' | 'verified' | 'failed'>('idle')
const registryQuery = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry', immediate: false })
const auditQuery = useLazyFetch<AuditResponse>('/api/harness-audit', { key: 'harness-audit', immediate: false })
const workspaceError = computed(() => props.workspaceError || registryQuery.error?.value || auditQuery.error?.value)
const workspaceFailure = computed(() => workspaceError.value ? { ...workspaceErrorDetail(workspaceError.value), source: 'Workspace' } : null)
watch(canClose, value => emit('busy', !value))
const plans = ref<ActionPreview[]>([])
const receipts = ref<ActionReceipt[]>([])
const receiptSummary = computed(() => actionSummary(receipts.value, props.activateOnly ? 'activate' : 'manage'))
const receiptTitle = computed(() => {
  const kinds = new Set(plans.value.map(plan => plan.intent.kind))
  return resultTitles[kinds.size === 1 ? plans.value[0]!.intent.kind : 'manage']
})
const targets = computed(() => independentInstallTargets(state.value?.install_targets || [], state.value?.skills))
const activationSelection = ref<string[]>([])
const eligibleNames = computed(() => props.names.filter(name => !state.value?.warnings?.some(warning => warning.skill === name)))
const activationRows = computed(() => [...new Set(props.names)].map(name => {
  const lifecycle = state.value?.skills.find(skill => skill.name === name)?.registry?.lifecycle
  const reason = lifecycle === 'inbox' ? '' : lifecycle === 'active' ? 'already active' : lifecycle ? 'Skill is outside Inbox' : 'Skill is unavailable'
  return { name, lifecycle, reason }
}))
const changes = computed(() => {
  const installs = props.activateOnly ? [] : manageChanges(cells.value)
  const selected = props.activateOnly ? activationSelection.value : cells.value.filter(cell => cell.staged && cell.checked && !cell.initial && !cell.reason).map(cell => cell.name)
  return chunkChanges([...activationChanges(state.value?.skills || [], selected), ...installs])
})
const parts = computed(() => plans.value.filter(plan => plan.intent.kind !== 'activate').length)
const chunked = computed(() => plans.value.some(plan => 'names' in plan.intent && plan.intent.names.length === MANAGE_CHUNK) && parts.value > 1)
const changedTargets = computed(() => targets.value.filter(target => summary(target.id, 'manageInstall') || summary(target.id, 'manageRemove')))
let generation = 0
async function load(refresh = false) {
  if (workspaceError.value && !refresh) return
  const current = ++generation
  loading.value = true
  error.value = ''
  state.value = null
  cells.value = []
  activationSelection.value = []
  try {
    const data = await loadManageState(props.names, (names, index) => $fetch<ManageState>('/api/manage-state', { query: { names: names.join(','), ...(props.pack ? { pack: '1' } : {}), ...(refresh && !index ? { refresh: '1' } : {}) } }))
    if (current !== generation || !open.value) return
    state.value = data
    activationSelection.value = activationRows.value.filter(row => !row.reason).map(row => row.name)
    cells.value = eligibleNames.value.flatMap(name => targets.value.map(target => matrixCell(data.skills.find(skill => skill.name === name) || { name }, target)))
  } catch (cause) { if (current === generation) error.value = feedback.failure('Load agent installations', cause) }
  finally { if (current === generation) loading.value = false }
}
watch(open, value => {
  if (value) { reviewing.value = false; plans.value = []; receipts.value = []; verification.value = 'idle'; void load() }
  else generation++
}, { immediate: true })
function column(id: string) { return cells.value.filter(cell => cell.target === id) }
function cell(name: string, target: string) { return cells.value.find(cell => cell.name === name && cell.target === target) }
function toggleColumn(target: string, value: boolean | 'indeterminate') {
  const updated = togglePack(column(target), value === true)
  cells.value = cells.value.map(cell => updated.find(item => item.name === cell.name && item.target === cell.target) || cell)
}
function summary(target: string, kind: 'manageInstall' | 'manageRemove') { return changes.value.reduce((total, change) => total + (change.kind !== 'activate' && change.targets.includes(target) && change.kind === kind ? change.names.length : 0), 0) }
async function review() {
  if (workspaceError.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    plans.value = await previewChanges(changes.value, intent => $fetch<ActionPreview>('/api/actions/preview', { method: 'POST', body: { intent } }))
    reviewing.value = true
  } catch (cause) { error.value = feedback.failure('Review agent changes', cause) }
  finally { busy.value = false }
}
async function confirm() {
  if (workspaceError.value || busy.value || receipts.value.length) return
  busy.value = true
  applying.value = true
  activity.value++
  try {
    receipts.value = await executeChanges(plans.value, plan => $fetch<ActionReceipt>('/api/actions/execute', { method: 'POST', body: { intent: plan.intent, plan_ref: plan.plan_ref } }), async reviewed => {
      const fresh = await $fetch<ActionPreview>('/api/actions/preview', { method: 'POST', body: { intent: reviewed.intent } })
      if (reviewedText(fresh) !== reviewedText(reviewed)) throw Object.assign(new Error('The reviewed plan changed'), { statusCode: 409 })
      return fresh
    })
  } finally { applying.value = false }
  await verify()
  emit('done')
}
async function verify() {
  if (verification.value === 'checking') return
  busy.value = true
  error.value = ''
  verification.value = 'checking'
  try {
    await refreshNuxtData(['registry', 'harness-audit'])
    if (registryQuery.error.value || auditQuery.error.value) throw registryQuery.error.value || auditQuery.error.value
    if (!registryQuery.data.value || registryQuery.data.value.stale || !auditQuery.data.value || auditQuery.data.value.stale) throw new Error('Current installation verification is unavailable')
    verification.value = 'verified'
    if (receiptSummary.value?.color === 'success') feedback.success('Installations verified', 'Changes applied and the installation check completed.')
  } catch (cause) {
    verification.value = 'failed'
    error.value = feedback.failure('Installation verification unavailable', cause)
  } finally { busy.value = false }
}
function scanColor(plan: ActionPreview) {
  const summary = plan.scan && 'summary' in plan.scan ? plan.scan.summary : null
  return !summary || summary.high || ('critical' in summary && summary.critical) ? 'text-error' : summary.medium ? 'text-warning' : 'text-info'
}
function field(entry: unknown, key: string) { return entry && typeof entry === 'object' ? (entry as Record<string, unknown>)[key] : undefined }
function planScans(plan: ActionPreview) {
  const scans = plan.plan.flatMap(entry => Array.isArray(field(entry, 'scans')) ? field(entry, 'scans') as Array<{ name: string; scan?: SkillScan }> : [])
  return [...new Map(scans.filter(item => item.scan).map(item => [item.name, item])).values()]
}
function reviewRows(plan: ActionPreview) { return plan.plan.flatMap(entry => Array.isArray(field(entry, 'steps')) ? field(entry, 'steps') as unknown[] : [entry]) }
// What the owner reviewed for a chunk: its summaries and warnings. A later chunk runs only when a fresh preview shows the same.
function reviewedText(plan: ActionPreview) { return JSON.stringify([reviewRows(plan).map(planSummary), actionWarnings(plan.warnings)]) }
function results(receipt: ActionReceipt): unknown[] { return Array.isArray(receipt.data?.skill_results) ? receipt.data.skill_results : receipt.actions }
</script>
<template>
  <component v-if="open" :is="embedded ? InlineDialog : resolveComponent('UModal')" v-model:open="open" :title="receipts.length ? receiptTitle : reviewing ? 'Review agent changes' : activateOnly ? 'Activate selected' : 'Choose agents'" :description="receipts.length ? undefined : reviewing ? 'Check the changes for each Skill.' : activateOnly ? 'Select the Skills to activate.' : 'Choose where each Skill is installed.'" :dismissible="canClose" :close="!canClose ? { disabled: true } : true" :ui="{ content: 'sm:max-w-6xl z-[50]', overlay: 'z-[50]' }">
    <template #body>
      <OperationProgress v-if="activeBatch" :operation="activeBatch" />
      <div class="sb-action-row"><UButton label="Refresh installed copies" color="neutral" variant="outline" :disabled="loading || busy || reviewing && !receipts.length" @click="receipts.length ? verify() : load(true)" /></div>
      <ActionErrorDetails v-if="workspaceFailure" :error="workspaceFailure" show-item />
      <UAlert v-else-if="error" color="error" title="Agent changes need attention" :description="error" />
      <LoadingSkeleton v-if="loading" label="Loading installed copies" shape="table" :rows="2" :columns="7" />
      <UAlert v-for="warning in state?.warnings" :key="warning.skill" color="warning" :title="warning.message" :description="`${warning.hint} (${warning.code})`" />
      <template v-if="!loading && !reviewing && state">
        <template v-if="activateOnly">
          <p class="mb-3">{{ changes.length }} {{ changes.length === 1 ? 'Skill' : 'Skills' }} in Inbox selected for activation.</p>
          <div class="overflow-x-auto">
            <table class="sb-table">
              <caption class="sr-only">Selected Skills and activation eligibility</caption>
              <thead><tr><th scope="col">Select</th><th scope="col">Skill</th><th scope="col">Status</th><th scope="col">Activation</th></tr></thead>
              <tbody><tr v-for="row in activationRows" :key="row.name">
                <td><UCheckbox :aria-label="`Activate ${row.name}`" :model-value="activationSelection.includes(row.name)" :disabled="busy || !!row.reason" @update:model-value="activationSelection = $event === true ? [...activationSelection, row.name] : activationSelection.filter(name => name !== row.name)" /></td>
                <th scope="row" class="text-left break-words">{{ row.name }}</th>
                <td><LifecycleBadge :lifecycle="row.lifecycle" /></td>
                <td>{{ row.reason ? `Ignored: ${row.reason}` : activationSelection.includes(row.name) ? 'Will be activated' : 'Not selected' }}</td>
              </tr></tbody>
            </table>
          </div>
        </template>
        <div v-if="!activateOnly && eligibleNames.length" class="overflow-x-auto">
          <table class="matrix w-full text-sm">
            <caption class="sr-only">Skills and agent install folders</caption>
            <thead><tr><th scope="col" class="matrix-skill text-left p-3">Skill</th><th v-for="target in targets" :key="target.id" scope="col" class="matrix-cell p-3"><AgentTargetLabel :target="target.id" :path="target.destination" short /></th></tr></thead>
            <tbody>
              <tr v-if="pack || eligibleNames.length > 1"><th scope="row" class="text-left p-3">{{ pack ? `Pack: ${pack}` : `All ${eligibleNames.length} Skills` }}</th><td v-for="target in targets" :key="target.id" class="matrix-cell p-3"><UCheckbox class="justify-center" :aria-label="`${pack || `All ${eligibleNames.length} Skills`}: ${brandFor(target.id).label}`" :model-value="packCheck(column(target.id))" :disabled="busy || column(target.id).every(cell => !!cell.reason)" @update:model-value="toggleColumn(target.id, $event)" /></td></tr>
              <tr v-for="name in eligibleNames" :key="name">
                <th scope="row" class="p-3 text-left">{{ name }}</th>
                <td v-for="target in targets" :key="target.id" class="matrix-cell p-3">
                  <template v-if="cell(name, target.id)">
                    <span class="block" :title="cell(name, target.id)!.reason" :tabindex="cell(name, target.id)!.reason ? 0 : undefined"><UCheckbox class="justify-center" :aria-label="`${name}: ${brandFor(target.id).label}`" :model-value="cell(name, target.id)!.checked" :disabled="!!cell(name, target.id)!.reason || busy" @update:model-value="cell(name, target.id)!.checked = $event === true" /></span>
                    <NuxtLink v-if="cell(name, target.id)!.reason.startsWith('Changed')" :to="`/audit/${encodeURIComponent(name)}`" class="block text-xs underline" @click="open = false">Changed outside Pitbox; resolve it in Installations</NuxtLink>
                    <p v-else-if="cell(name, target.id)!.reason" class="text-xs text-muted">{{ cell(name, target.id)!.reason }}</p>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!changes.length" class="mt-2 text-sm text-muted">{{ eligibleNames.length ? 'No changes yet' : 'No Skills are available to install.' }}</p>
        <TargetChangeSummary v-for="target in changedTargets" :key="target.id" :target="target.id" :installs="summary(target.id, 'manageInstall')" :removals="summary(target.id, 'manageRemove')" />
      </template>
      <template v-if="reviewing && !receipts.length">
        <p v-if="chunked" class="sb-notice" data-testid="chunked-review">{{ changes.filter(change => change.kind !== 'activate').reduce((total, change) => total + ('names' in change ? change.names.length : 0), 0) }} Skill changes are reviewed in {{ parts }} plans of up to {{ MANAGE_CHUNK }} Skills. Confirm applies them one after another and shows one combined result.</p>
        <p v-if="plans.some(plan => 'targets' in plan.intent && plan.intent.targets.includes('agents'))" class="sb-notice"><AgentTargetText text="General agents is shared by Codex, Grok Build, OpenCode and Pi. Removing a Skill there removes it for all four readers." /></p>
        <section v-for="kind in (['activate', 'manageRemove', 'manageInstall'] as const).filter(kind => plans.some(plan => plan.intent.kind === kind))" :key="kind" class="my-4">
          <h3>{{ kind === 'activate' ? 'Activate' : kind === 'manageRemove' ? 'Removals' : 'Installations' }}</h3>
          <article v-for="(plan, index) in plans.filter(plan => plan.intent.kind === kind)" :key="index" class="my-3">
            <div v-if="plan.intent.kind === 'activate'" :class="scanColor(plan)"><strong>{{ plan.intent.name }}</strong><SkillScanBlock :name="plan.intent.name" :scan="plan.scan" /></div>
            <SkillScanBlock v-for="item in planScans(plan)" :key="item.name" :name="item.name" :scan="item.scan" />
            <p v-if="'targets' in plan.intent"><AgentTargetLabel v-for="target in plan.intent.targets" :key="target" :target="target" />: {{ plan.intent.names.join(', ') }}</p>
            <div v-for="(entry, i) in reviewRows(plan)" :key="i" class="my-2">
              <p><AgentTargetText :text="planSummary(entry)" /></p>
              <p v-if="field(entry, 'path') || field(entry, 'destination')" class="destination-line text-sm text-muted">Folder: <code class="block break-all">{{ field(entry, 'path') || field(entry, 'destination') }}</code></p>
              <details><summary>Reviewed plan and paths</summary><pre class="sb-code whitespace-pre-wrap">{{ JSON.stringify(entry, null, 2) }}</pre></details>
            </div>
            <p v-for="(warning, i) in actionWarnings(plan.warnings)" :key="i" class="sb-notice break-words"><AgentTargetText :text="String(field(warning, 'message') || JSON.stringify(warning))" /></p>
          </article>
        </section>
      </template>
        <section v-if="receipts.length" role="status">
          <UBadge v-if="verification === 'checking'" color="neutral" variant="subtle">Changes recorded. Checking installations…</UBadge>
          <UBadge v-else-if="verification === 'failed'" color="warning" variant="subtle">Changes recorded; installation verification is unavailable. Retry the check.</UBadge>
          <article v-for="(receipt, index) in receipts" :key="index" class="my-3">
            <h4 v-if="receipts.length > 1">{{ plans[index]?.intent.kind === 'activate' ? 'Activation result' : plans[index]?.intent.kind === 'manageRemove' ? 'Removal result' : 'Installation result' }}</h4>
            <BatchReceiptItems v-if="Array.isArray(receipt.data?.items)" :items="receipt.data.items" :activation="plans[index]?.intent.kind === 'activate'" />
            <p v-for="(result, i) in (Array.isArray(receipt.data?.items) ? [] : results(receipt))" :key="i"><AgentTargetText :text="String(field(result, 'name') || field(result, 'target') || 'Item')" />: <AgentTargetText :text="String(field(result, 'result') || 'Result recorded')" /></p>
            <ActionErrorDetails v-for="(item, i) in unlistedReceiptErrors(receipt)" :key="`error-${i}`" show-item :error="{
              skill: String(field(item, 'skill') || ''), source: String(field(item, 'source') || ''),
              message: String(field(item, 'message') || 'The action could not complete.'),
              hint: String(field(item, 'hint') || 'Review the current state before retrying.'),
              code: String(field(item, 'code') || 'request-failed')
            }" />
          </article>
          <p v-for="(warning, i) in actionWarnings(receipts.flatMap(receipt => receipt.warnings))" :key="i" class="sb-notice break-words"><AgentTargetText :text="String(field(warning, 'message') || JSON.stringify(warning))" /></p>
        </section>
    </template>
    <template #footer>
      <UBadge v-if="receiptSummary" role="status" :color="receiptSummary.color" class="mr-auto">{{ receiptSummary.text }}</UBadge>
      <UButton label="Close" color="neutral" variant="outline" :disabled="!canClose" @click="open = false" />
      <WorkspaceActionTooltip v-if="!reviewing" :blocked="!!workspaceError" write v-slot="{ busy: operationBusy }">
        <UButton label="Review changes" :loading="busy" :disabled="operationBusy || !!workspaceError || loading || !changes.length || busy" @click="review" />
      </WorkspaceActionTooltip>
      <UButton v-else-if="!receipts.length" label="Back" variant="outline" :disabled="busy" @click="reviewing = false" />
      <WorkspaceActionTooltip v-if="reviewing && !receipts.length" :blocked="!!workspaceError" write v-slot="{ busy: operationBusy }">
        <UButton label="Confirm" :loading="busy" :disabled="operationBusy || !!workspaceError || busy" @click="confirm" />
      </WorkspaceActionTooltip>
    </template>
  </component>
</template>
<style scoped>
.matrix { table-layout: fixed; min-width: 720px; }
.matrix-skill { width: 14rem; overflow-wrap: anywhere; }
.matrix-cell { text-align: center; vertical-align: top; }
.matrix-cell :deep([data-target-label]) { justify-content: center; }
</style>
