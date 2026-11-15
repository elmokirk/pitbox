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
import { activationChanges, matrixCell, packCheck, togglePack, manageChanges, previewChanges, executeChanges, type ManageState, type MatrixCell } from '../../utils/manageAgents'
import { useFeedback } from '../../composables/useFeedback'
import { planSummary } from '../../utils/view/planSummary'

const props = defineProps<{ names: string[]; pack?: string; activateOnly?: boolean; embedded?: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ done: []; busy: [value: boolean] }>()
const feedback = useFeedback()
const state = ref<ManageState | null>(null)
const cells = ref<MatrixCell[]>([])
const loading = ref(false)
const error = ref('')
const reviewing = ref(false)
const busy = ref(false)
const verification = ref<'idle' | 'checking' | 'verified' | 'failed'>('idle')
const registryQuery = useLazyFetch<RegistryResponse>('/api/registry', { key: 'registry', immediate: false })
const auditQuery = useLazyFetch<AuditResponse>('/api/harness-audit', { key: 'harness-audit', immediate: false })
watch(busy, value => emit('busy', value))
const plans = ref<ActionPreview[]>([])
const receipts = ref<ActionReceipt[]>([])
const targets = computed(() => independentInstallTargets(state.value?.install_targets || [], state.value?.skills))
const activationSelection = ref<string[]>([])
const activationRows = computed(() => [...new Set(props.names)].map(name => {
  const lifecycle = state.value?.skills.find(skill => skill.name === name)?.registry?.lifecycle
  const reason = lifecycle === 'in-progress' ? '' : lifecycle === 'active' ? 'already active' : lifecycle ? 'Skill is not staged' : 'Skill is unavailable'
  return { name, lifecycle, reason }
}))
const changes = computed(() => {
  const installs = props.activateOnly ? [] : manageChanges(cells.value)
  const selected = props.activateOnly ? activationSelection.value : cells.value.filter(cell => cell.staged && cell.checked && !cell.initial && !cell.reason).map(cell => cell.name)
  return [...activationChanges(state.value?.skills || [], selected), ...installs]
})
const changedTargets = computed(() => targets.value.filter(target => summary(target.id, 'manageInstall') || summary(target.id, 'manageRemove')))
let generation = 0
async function load(refresh = false) {
  const current = ++generation
  loading.value = true
  error.value = ''
  state.value = null
  cells.value = []
  activationSelection.value = []
  try {
    const data = await $fetch<ManageState>('/api/manage-state', { query: { names: props.names.join(','), ...(refresh ? { refresh: '1' } : {}) } })
    if (current !== generation || !open.value) return
    state.value = data
    activationSelection.value = activationRows.value.filter(row => !row.reason).map(row => row.name)
    cells.value = props.names.flatMap(name => targets.value.map(target => matrixCell(data.skills.find(skill => skill.name === name) || { name }, target)))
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
  busy.value = true
  error.value = ''
  try {
    plans.value = await previewChanges(changes.value, intent => $fetch<ActionPreview>('/api/actions/preview', { method: 'POST', body: { intent } }))
    reviewing.value = true
  } catch (cause) { error.value = feedback.failure('Review agent changes', cause) }
  finally { busy.value = false }
}
async function confirm() {
  if (busy.value || receipts.value.length) return
  busy.value = true
  receipts.value = await executeChanges(plans.value, plan => $fetch<ActionReceipt>('/api/actions/execute', { method: 'POST', body: { intent: plan.intent, plan_ref: plan.plan_ref } }))
  if (receipts.value.some(receipt => receipt.errors.length)) feedback.failure('Manage in agents', new Error('Changes stopped after a failure. Remaining changes did not run.'))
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
    if (!receipts.value.some(receipt => receipt.errors.length)) feedback.success('Installations verified', 'Changes applied and the installation check completed.')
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
// sync-all batches carry a scan per Skill; show each once, readable, before confirmation.
function planScans(plan: ActionPreview) {
  const scans = plan.plan.flatMap(entry => Array.isArray(field(entry, 'scans')) ? field(entry, 'scans') as Array<{ name: string; scan?: SkillScan }> : [])
  return [...new Map(scans.filter(item => item.scan).map(item => [item.name, item])).values()]
}
function reviewRows(plan: ActionPreview) { return plan.plan.flatMap(entry => Array.isArray(field(entry, 'steps')) ? field(entry, 'steps') as unknown[] : [entry]) }
function results(receipt: ActionReceipt): unknown[] { return Array.isArray(receipt.data?.skill_results) ? receipt.data.skill_results : receipt.actions }
</script>
<template>
  <component v-if="open" :is="embedded ? InlineDialog : resolveComponent('UModal')" v-model:open="open" :title="receipts.length ? 'Action results' : reviewing ? 'Review agent changes' : activateOnly ? 'Activate selected' : 'Choose harnesses'" description="Choose where each Skill is installed. Review exact paths before confirming." :dismissible="!busy" :close="busy ? { disabled: true } : true" :ui="{ content: 'sm:max-w-6xl z-[50]', overlay: 'z-[50]' }">
    <template #body>
      <div class="sb-action-row"><UButton label="Refresh installed copies" color="neutral" variant="outline" :disabled="loading || busy || reviewing && !receipts.length" @click="receipts.length ? verify() : load(true)" /></div>
      <UAlert v-if="error" color="error" title="Agent changes need attention" :description="error" />
      <LoadingSkeleton v-if="loading" label="Loading installed copies" shape="table" :rows="2" :columns="7" />
      <template v-else-if="!reviewing && state">
        <template v-if="activateOnly">
          <p class="mb-3">{{ changes.length }} staged {{ changes.length === 1 ? 'Skill' : 'Skills' }} selected for activation.</p>
          <div class="overflow-x-auto">
            <table class="sb-table">
              <caption class="sr-only">Selected Skills and activation eligibility</caption>
              <thead><tr><th scope="col">Select</th><th scope="col">Skill</th><th scope="col">Lifecycle</th><th scope="col">Activation</th></tr></thead>
              <tbody><tr v-for="row in activationRows" :key="row.name">
                <td><UCheckbox :aria-label="`Activate ${row.name}`" :model-value="activationSelection.includes(row.name)" :disabled="busy || !!row.reason" @update:model-value="activationSelection = $event === true ? [...activationSelection, row.name] : activationSelection.filter(name => name !== row.name)" /></td>
                <th scope="row" class="text-left break-words">{{ row.name }}</th>
                <td><LifecycleBadge :lifecycle="row.lifecycle" /></td>
                <td>{{ row.reason ? `Ignored: ${row.reason}` : activationSelection.includes(row.name) ? 'Will be activated' : 'Not selected' }}</td>
              </tr></tbody>
            </table>
          </div>
        </template>
        <div v-if="!activateOnly" class="overflow-x-auto">
          <table class="matrix w-full text-sm">
            <caption class="sr-only">Skills and agent install folders</caption>
            <thead><tr><th scope="col" class="matrix-skill text-left p-3">Skill</th><th v-for="target in targets" :key="target.id" scope="col" class="matrix-cell p-3"><AgentTargetLabel :target="target.id" :path="target.destination" short /></th></tr></thead>
            <tbody>
              <tr v-if="pack"><th scope="row" class="text-left p-3">Pack: {{ pack }}</th><td v-for="target in targets" :key="target.id" class="matrix-cell p-3"><UCheckbox class="justify-center" :aria-label="`${pack}: ${brandFor(target.id).label}`" :model-value="packCheck(column(target.id))" :disabled="busy || column(target.id).every(cell => !!cell.reason)" @update:model-value="toggleColumn(target.id, $event)" /></td></tr>
              <tr v-for="name in names" :key="name">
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
        <p v-if="!changes.length" class="mt-2 text-sm text-muted">No changes yet</p>
        <TargetChangeSummary v-for="target in changedTargets" :key="target.id" :target="target.id" :installs="summary(target.id, 'manageInstall')" :removals="summary(target.id, 'manageRemove')" />
      </template>
      <template v-if="reviewing && !receipts.length">
        <p v-if="plans.some(plan => 'targets' in plan.intent && plan.intent.targets.includes('agents'))" class="sb-notice"><AgentTargetText text="General agents is shared by Codex, Cursor, GitHub Copilot, OpenCode and Pi. Removing a Skill there removes it for all five readers." /></p>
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
            <p v-for="(warning, i) in plan.warnings" :key="i" class="sb-notice"><AgentTargetText :text="String(field(warning, 'message') || JSON.stringify(warning))" /></p>
          </article>
        </section>
      </template>
        <section v-if="receipts.length" role="status">
          <h3>Results</h3>
          <UBadge v-if="verification === 'checking'" color="neutral" variant="subtle">Changes recorded. Checking installations…</UBadge>
          <UBadge v-else-if="verification === 'verified'" color="success" variant="subtle">Installations verified</UBadge>
          <UBadge v-else-if="verification === 'failed'" color="warning" variant="subtle">Changes recorded; installation verification is unavailable. Retry the check.</UBadge>
          <p v-if="receipts.some(receipt => receipt.errors.length)" class="text-error">Changes stopped after a failure. Remaining changes, including subsequent installations, did not run. Refresh and review again.</p>
          <article v-for="(receipt, index) in receipts" :key="index" class="my-3">
            <h4>{{ plans[index]?.intent.kind === 'activate' ? 'Activation result' : plans[index]?.intent.kind === 'manageRemove' ? 'Removal result' : 'Installation result' }}</h4>
            <p v-for="(result, i) in results(receipt)" :key="i"><AgentTargetText :text="String(field(result, 'name') || field(result, 'target') || 'Item')" />: <AgentTargetText :text="String(field(result, 'result') || 'Result recorded')" /></p>
            <p v-for="(item, i) in receipt.errors" :key="`error-${i}`" class="text-error"><AgentTargetText :text="String(field(item, 'message') || JSON.stringify(item))" /></p>
            <p v-for="(warning, i) in receipt.warnings" :key="`warning-${i}`" class="sb-notice"><AgentTargetText :text="String(field(warning, 'message') || JSON.stringify(warning))" /></p>
            <details><summary>Complete receipt</summary><pre class="sb-code whitespace-pre-wrap">{{ JSON.stringify(receipt, null, 2) }}</pre></details>
          </article>
        </section>
    </template>
    <template #footer>
      <UButton label="Close" color="neutral" variant="outline" :disabled="busy" @click="open = false" />
      <UButton v-if="!reviewing" label="Review changes" :loading="busy" :disabled="loading || !changes.length || busy" @click="review" />
      <UButton v-else-if="!receipts.length" label="Back" variant="outline" :disabled="busy" @click="reviewing = false" />
      <UButton v-if="reviewing && !receipts.length" label="Confirm" :loading="busy" :disabled="busy" @click="confirm" />
    </template>
  </component>
</template>
<style scoped>
/* Header and checkbox share one centred axis per target; fixed layout gives every target column the same width. */
.matrix { table-layout: fixed; min-width: 720px; }
.matrix-skill { width: 14rem; overflow-wrap: anywhere; }
.matrix-cell { text-align: center; vertical-align: top; }
.matrix-cell :deep([data-target-label]) { justify-content: center; }
</style>
