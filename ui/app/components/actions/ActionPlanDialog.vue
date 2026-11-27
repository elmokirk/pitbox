<script setup lang="ts">
import BatchReceiptItems from './BatchReceiptItems.vue'
import ActionErrorDetails from './ActionErrorDetails.vue'
import { actionWarnings } from '../../utils/view/actionWarnings'
import { unlistedReceiptErrors } from '#shared/actionError'
import AdoptionResultTable from '../skills/AdoptionResultTable.vue'
import PackMemberReview from '../packs/PackMemberReview.vue'
import { ref, watch, onMounted, onUnmounted, resolveComponent } from 'vue'
import LoadingSkeleton from '../LoadingSkeleton.vue'
import LoadingSpinner from '../LoadingSpinner.vue'
import InlineDialog from './InlineDialog'
import ManageAgentsDialog from '../skills/ManageAgentsDialog.vue'
import PackNextSteps from '../packs/PackNextSteps.vue'
import LifecycleBadge from '../LifecycleBadge.vue'
import { LIFECYCLE_LABELS } from '../../utils/view/lifecycle'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import AgentTargetText from '../brand/AgentTargetText.vue'
import { actionSummary } from '../../utils/view/actionSummary'
import { planSummary } from '../../utils/view/planSummary'
import SkillScanBlock from '../skills/SkillScanBlock.vue'
import { installedEditTargets } from '../../utils/skillEdit'
import { useCopy } from '../../composables/view/useCopy'
import { severityColor } from '../../utils/severity'
import type { SkillScan } from '#shared/types/pitbox'
import type { ActionIntent } from '#shared/types/pitbox'
import type { useActionPlan } from '../../composables/useActionPlan'
import ImportReview from '../inbox/ImportReview.vue'
import DiffViewer from '../diff/DiffViewer.vue'
import type { CopyDiff } from '#shared/types/pitbox'

const props = defineProps<{ action: ReturnType<typeof useActionPlan>; embedded?: boolean; footerInParent?: boolean }>()
const emit = defineEmits<{ back: []; busy: [value: boolean] }>()
const { copied, copyError, copy } = useCopy('Clipboard unavailable. Select and copy the recovery command.')
const managing = ref(false)
const nestedBusy = ref(false)
watch(() => nestedBusy.value || props.action.phase.value === 'executing', value => emit('busy', value))
const phase = computed(() => props.action.phase.value)
const plan = computed(() => props.action.plan.value)
const receipt = computed(() => props.action.receipt.value)
const savedEdit = computed(() => {
  const value = props.action.context?.value?.intent
  return phase.value === 'finished' && !receipt.value?.errors.length && value && ['edit', 'editDescription'].includes(value.kind) && 'name' in value
    ? { name: value.name, targets: installedEditTargets(receipt.value?.data?.installed_targets) } : null
})
function rolloutEdit() { if (savedEdit.value?.targets.length) void props.action.preview({ kind: 'sync', names: [savedEdit.value.name], targets: savedEdit.value.targets }) }
const previewItems = computed(() => props.action.rejectedItems?.value || plan.value?.items || [])
const batchItems = computed(() => Array.isArray(receipt.value?.data?.items) ? receipt.value.data.items : null)
const receiptWarnings = computed(() => actionWarnings(receipt.value?.warnings || []))
const receiptErrors = computed(() => receipt.value ? unlistedReceiptErrors(receipt.value) : [])
const error = computed(() => props.action.error.value)

const intent = computed(() => plan.value?.intent || props.action.currentIntent?.value || props.action.context?.value?.intent)
const summary = computed(() => receipt.value ? actionSummary([receipt.value], intent.value?.kind) : null)
const deleting = computed(() => intent.value?.kind === 'packDelete')
const batchActivation = computed(() => intent.value?.kind === 'activateBatch')
const activationSteps = computed(() => plan.value?.plan.filter(entry => field(entry, 'type') === 'activate') || [])
const confirmation = computed(() => {
  const reviewed = plan.value?.intent
  if (reviewed?.kind === 'deactivate') {
    const count = reviewed.names.length
    return `Turn off ${count} ${count === 1 ? 'Skill' : 'Skills'}`
  }
  if (reviewed?.kind === 'activateBatch') {
    const count = activationSteps.value.length
    return 'Activate ' + count + (count === 1 ? ' Skill' : ' Skills')
  }
  return deleting.value ? 'Confirm deletion' : 'Confirm changes'
})
const keptInstalled = computed(() => {
  const value = props.action.context?.value?.intent
  return phase.value === 'finished' && !receipt.value?.errors.length && value?.kind === 'keepInstalled' && receipt.value?.actions.some(row => field(row, 'type') === 'update' && field(row, 'result') === 'updated') ? value.name : null
})
const savedPack = computed(() => {
  const value = props.action.context?.value?.intent
  return phase.value === 'finished' && !receipt.value?.errors.length && value && ['packCreate', 'packUpdate'].includes(value.kind) && 'name' in value && 'members' in value ? { name: value.name, members: value.members || [] } : null
})
const elapsed = ref(0)
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => watch(phase, value => {
  clearInterval(timer)
  if (value === 'previewing' || value === 'executing') {
    elapsed.value = 0
    const started = Date.now()
    timer = setInterval(() => { elapsed.value = Math.floor((Date.now() - started) / 1000) }, 1000)
  }
}, { immediate: true }))
onUnmounted(() => clearInterval(timer))
const status = computed<{ text: string; color: 'warning' | 'error' | 'info' | 'success' | 'neutral'; icon: string }>(() => {
  if (intent.value?.kind === 'adoptSelected' && error.value.startsWith('Outcome unknown')) return { text: 'Outcome unknown', color: 'warning', icon: 'i-lucide-circle-alert' }
  if (plan.value?.blocked && intent.value?.kind === 'adoptSelected') return { text: 'Scan blocked', color: 'error', icon: 'i-lucide-circle-alert' }
  if (phase.value === 'failed' || error.value || receipt.value?.errors.length) return { text: 'Action needs attention', color: 'error', icon: 'i-lucide-circle-alert' }
  if (phase.value === 'previewing') return { text: intent.value?.kind === 'ingest' ? 'Downloading, unpacking and scanning the source' : 'Preparing the review', color: 'info', icon: 'i-lucide-loader-circle' }
  if (phase.value === 'editing') return { text: 'Choose import options', color: 'neutral', icon: 'i-lucide-pencil' }
  if (phase.value === 'ready') return { text: 'Review ready', color: 'success', icon: 'i-lucide-circle-check' }
  if (phase.value === 'executing') return { text: 'Applying changes', color: 'info', icon: 'i-lucide-loader-circle' }
  if (props.action.progress?.value === 'verifying') return { text: 'Verifying the result', color: 'info', icon: 'i-lucide-loader-circle' }
  return { text: 'Done', color: 'success', icon: 'i-lucide-circle-check' }
})

const titles: Record<ActionIntent['kind'], string> = {
  edit: 'Review file edit',
  editDescription: 'Review Description edit',
  manageInstall: 'Review installations',
  manageRemove: 'Review removals',
  adoptAll: 'Bring installed Skills into your workspace',
  adoptSelected: 'Review selected installed Skills',
  updateAll: 'Review upstream updates',
  sync: 'Review installation',
  replaceDivergent: 'Review replacement and backup',
  unsync: 'Review tool removal',
  deactivate: 'Turn off Skills in all agents',
  activate: 'Review activation',
  activateBatch: 'Activate Skills',
  editLabels: 'Review tags',
  ingest: 'Review imported source',
  adopt: 'Review adoption',
  keepInstalled: 'Review installed version',
  requestDecision: 'Review request decision',
  packCreate: 'Review new pack',
  packUpdate: 'Review pack changes',
  packDelete: 'Review pack deletion'
}
const title = computed(() => intent.value?.kind === 'adoptSelected' && phase.value === 'failed'
  ? error.value.startsWith('Outcome unknown') ? 'Adoption outcome unknown' : 'Adoption needs attention'
  : phase.value === 'finished' ? 'Action results' : plan.value ? titles[plan.value.intent.kind] : intent.value?.kind === 'ingest' ? titles.ingest : 'Preparing your review')
const open = computed({
  get: () => phase.value !== 'idle',
  set: (value) => { if (!value) props.action.cancel() }
})
const activationScan = computed(() => { const scan = props.action.context?.value?.scan; return scan && 'summary' in scan ? scan.summary : null })
const activated = computed(() => (receipt.value?.actions || []).some(row => field(row, 'type') === 'activate' && field(row, 'result') === 'active'))
const restore = computed(() => {
  const context = props.action.context?.value
  return activated.value && context?.intent?.kind === 'activate' && context.previous_targets?.length ? { name: context.intent.name, targets: context.previous_targets } : null
})
function restoreAgents() {
  if (restore.value) void props.action.preview({ kind: 'sync', names: [restore.value.name], targets: [...restore.value.targets] })
}
const resultRows = computed(() => {
  const rows = Array.isArray(receipt.value?.data?.skill_results) ? receipt.value.data.skill_results : receipt.value?.actions || []
  return rows.map(result => {
    const status = String(field(result, 'result') || 'Result')
    const lifecycle = status === 'off' ? 'active' : Object.hasOwn(LIFECYCLE_LABELS, status) ? status : undefined
    return { result, status, lifecycle, enabled: status !== 'off' && field(result, 'enabled') !== false }
  })
})
function field(value: unknown, key: string) { return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined }
function warningMessage(value: unknown) { return typeof value === 'string' ? value : String(field(value, 'message') || JSON.stringify(value)) }
function warningCommand(value: unknown) {
  const command = field(value, 'command')
  if (typeof command === 'string') return command
  // Older CLI warnings carry the recovery instruction in the message.
  return warningMessage(value).includes('pitbox registry build --yes') ? 'pitbox registry build --yes' : ''
}
const planRows = computed(() => {
  const flatten = (entries: unknown[]): unknown[] => entries.flatMap(entry => [entry, ...flatten((field(entry, 'steps') || field(entry, 'assessments') || []) as unknown[])])
  return flatten(plan.value?.plan || [])
})
const reviewScans = computed(() => {
  const scans: Array<{ name: string; scan: SkillScan }> = []
  if (plan.value?.scan) scans.push({ name: plan.value.intent.kind === 'activate' ? plan.value.intent.name : 'Source', scan: plan.value.scan })
  const collect = (entry: unknown) => {
    const scan = field(entry, 'scan') as SkillScan | undefined
    if (scan && ('summary' in scan || 'error' in scan)) scans.push({ name: String(field(entry, 'name') || field(entry, 'target') || 'Source'), scan })
    const members = field(entry, 'members')
    if (Array.isArray(members)) members.forEach(collect)
  }
  planRows.value.forEach(collect)
  return scans
})
function label(value: unknown) { return String(field(value, 'label') || field(value, 'name') || field(value, 'target') || field(value, 'type') || 'Item') }
function list(value: unknown) { return Array.isArray(value) ? value.join(', ') : String(value ?? '') }
function members(entry: unknown) {
  const pack = field(entry, 'pack')
  const value = field(pack, 'members') || field(entry, 'skills') || field(entry, 'members')
  return Array.isArray(value) ? value : []
}
</script>
<template>
  <component v-if="open" :is="embedded ? InlineDialog : resolveComponent('UModal')" v-model:open="open" :title="title" :description="phase === 'finished' ? undefined : 'Only the reviewed changes are authorized. Shared destinations and conflicts are shown below.'" :dismissible="phase !== 'executing' && !nestedBusy" :close="phase === 'executing' || nestedBusy ? { disabled: true } : true" :ui="{ overlay: 'z-[60]', content: 'sm:max-w-5xl z-[60]' }">
    <template #body>
      <ManageAgentsDialog v-if="managing && savedPack" v-model:open="managing" :names="savedPack.members" :pack="savedPack.name" :embedded="true" @busy="nestedBusy = $event" />
      <div v-else>
      <BatchReceiptItems :items="previewItems" />
      <UAlert v-if="error && !previewItems.length" color="error" variant="subtle" title="Action needs attention" :description="error" />
      <ImportReview v-if="intent?.kind === 'ingest' && phase !== 'finished'" :intent="intent" :conflicts="action.conflicts?.value || plan?.conflicts" :busy="phase === 'executing' || phase === 'previewing'" :reviewable="!plan" @change="action.reviseImport($event)" @preview="action.preview($event)" />
      <AdoptionResultTable v-if="receipt && intent?.kind === 'adoptSelected'" :receipt="receipt" />
      <LoadingSkeleton v-if="phase === 'previewing' && !plan" label="Preparing the review" :rows="5" />
      <div v-if="plan" class="review-list">
        <AdoptionResultTable v-if="intent?.kind === 'adoptSelected'" :plan="plan" />
        <div v-if="plan.adoption && intent?.kind !== 'adoptSelected'" class="sb-notice">
          <p>{{ plan.adoption.adoptable }} Skills will be added to Inbox. Installed files stay untouched.</p>
          <p v-for="item in plan.adoption.skipped" :key="item.name">{{ item.name }}: {{ item.reason === 'already-governed' ? 'Already in your workspace' : item.reason === 'divergent-copies' ? 'Installed copies differ; choose one in Installations' : item.reason }}</p>
          <p v-if="plan.adoption.remaining">{{ plan.adoption.remaining }} more Skills remain for a later batch.</p>
        </div>
        <SkillScanBlock v-for="(item, index) in reviewScans" :key="index" :scan="item.scan" :name="item.name" />
        <details v-if="plan.requested_mode || plan.invocation?.length" class="text-sm text-muted"><summary>Installation details</summary><p v-if="plan.requested_mode">Requested mode: {{ plan.requested_mode }}</p><p v-if="plan.invocation?.length">Will run: <code class="block text-xs break-all">{{ plan.invocation.join(' ') }}</code></p></details>
        <article v-for="(entry, i) in (intent?.kind === 'adoptSelected' ? [] : batchActivation ? activationSteps : planRows)" :key="i" class="review-item">
          <template v-if="plan.intent.kind === 'edit' || plan.intent.kind === 'editDescription'">
            <div v-if="field(entry, 'from_version') || field(entry, 'to_version') || field(entry, 'lifecycle')" class="flex flex-wrap items-center gap-2">
              <p v-if="field(entry, 'from_version') && field(entry, 'to_version')">Version {{ field(entry, 'from_version') }} to {{ field(entry, 'to_version') }}</p>
              <LifecycleBadge v-if="field(entry, 'lifecycle')" :lifecycle="String(field(entry, 'lifecycle'))" />
            </div>
            <DiffViewer v-if="field(entry, 'diff')" :diff="field(entry, 'diff') as CopyDiff" old-label="Current files" new-label="Proposed files" />
          </template>
          <strong><AgentTargetText :text="planSummary(entry)" /></strong>
          <PackMemberReview v-if="members(entry).length" :names="members(entry)" />
          <p v-if="intent?.kind !== 'activateBatch' && (field(entry, 'destination') || field(entry, 'path'))" class="destination-line text-sm text-muted mt-2">Destination <code class="block text-xs break-all">{{ field(entry, 'destination') || field(entry, 'path') }}</code></p>
          <p v-if="field(entry, 'backup_dir')" class="destination-line text-sm text-muted mt-2">Backup folder <code class="block break-all">{{ field(entry, 'backup_dir') }}</code></p>
          <p v-if="field(entry, 'shared_with')" class="text-xs text-muted mt-1">Shared by <AgentTargetText :text="list(field(entry, 'shared_with'))" /></p>
          <p v-if="field(entry, 'reason') || field(entry, 'skip_reason')" class="text-sm text-error mt-2"><AgentTargetText :text="String(field(entry, 'reason') || field(entry, 'skip_reason'))" /></p>
          <details v-if="intent?.kind !== 'activateBatch'" class="mt-3 text-xs text-muted"><summary>Details</summary><pre class="sb-code mt-2">{{ JSON.stringify(entry, null, 2) }}</pre></details>
        </article>
        <div v-if="plan.warnings.length" class="sb-notice"><strong>Review warnings</strong><p v-for="(warning, i) in actionWarnings(plan.warnings)" :key="i" class="mt-1 text-sm"><AgentTargetText :text="String(field(warning, 'message') || JSON.stringify(warning))" /></p></div>
      </div>
      <template v-if="receipt">
        <div v-if="savedEdit?.targets.length" class="sb-notice"><p>Update it in the agents where it is installed?</p><p class="flex flex-wrap gap-2"><AgentTargetLabel v-for="target in savedEdit.targets" :key="target" :target="target" /></p><div class="sb-action-row"><UButton label="Yes, review agent updates" @click="rolloutEdit" /></div></div>
        <p v-if="keptInstalled" role="status">Workspace updated and scanned. The other installed copies are now older. <NuxtLink :to="'/skills/' + keptInstalled + '?manage=1'">Manage in agents</NuxtLink></p>
        <p v-if="activated && activationScan" role="status">Activated with {{ activationScan.high }} high finding{{ activationScan.high === 1 ? '' : 's' }} <template v-for="(count, level) in activationScan" :key="level"><UBadge v-if="count" :color="severityColor(level)">{{ count }} {{ level }}</UBadge></template></p>
        <p role="status" class="text-sm text-muted">{{ (batchItems || resultRows).length }} {{ (batchItems || resultRows).length === 1 ? 'result' : 'results' }} · {{ `${receipt.errors.length} ${receipt.errors.length === 1 ? 'error' : 'errors'}` }} · {{ receiptWarnings.length }} {{ receiptWarnings.length === 1 ? 'warning' : 'warnings' }}</p>
        <BatchReceiptItems v-if="batchItems" :items="batchItems" :activation="intent?.kind === 'activate'" />
        <article v-for="({ result, status, lifecycle, enabled }, i) in (batchItems || intent?.kind === 'adoptSelected' ? [] : resultRows)" :key="i" class="review-item">
          <div class="flex items-center justify-between gap-3">
            <strong class="break-all"><AgentTargetText :text="label(result)" /></strong>
            <LifecycleBadge v-if="lifecycle" :lifecycle="lifecycle" :enabled="enabled" />
            <UBadge v-else color="neutral">{{ status }}</UBadge>
          </div>
          <p v-if="field(result, 'reason') || field(result, 'error')" class="mt-2 text-sm text-error">{{ field(result, 'reason') || field(result, 'error') }}</p>
          <details class="mt-3 text-xs text-muted"><summary>Complete result</summary><pre class="sb-code mt-2">{{ JSON.stringify(result, null, 2) }}</pre></details>
        </article>
        <ActionErrorDetails v-for="(item, i) in receiptErrors" :key="`error-${i}`" show-item :error="{
          skill: String(field(item, 'skill') || ''), source: String(field(item, 'source') || ''),
          message: String(field(item, 'message') || 'The action could not complete.'),
          hint: String(field(item, 'hint') || 'Review the current state before retrying.'),
          code: String(field(item, 'code') || 'request-failed')
        }" />
        <div v-for="(item, i) in receiptWarnings" :key="`warning-${i}`" class="sb-notice">
          <UBadge color="warning">Warning</UBadge>
          <p class="mt-2 text-sm break-words"><AgentTargetText :text="warningMessage(item)" /></p>
          <div v-if="warningCommand(item)" class="sb-action-row">
            <code class="sb-code break-all">{{ warningCommand(item) }}</code>
            <UButton color="neutral" variant="outline" size="sm" :label="copied === String(i) ? 'Copied' : 'Copy recovery command'" icon="i-lucide-clipboard-copy" @click="copy(warningCommand(item), String(i))" />
          </div>
        </div>
        <p v-if="copyError" role="alert" class="mt-3">{{ copyError }}</p>
        <div v-if="restore" class="sb-notice mt-3"><p>Previously reviewed agents: <AgentTargetLabel v-for="target in restore.targets" :key="target" :target="target" />. Review installation to restore this Skill there.</p><div class="sb-action-row"><UButton label="Restore previous agents" @click="restoreAgents" /></div></div>
        <p v-if="intent?.kind === 'activateBatch' && activated" class="text-sm text-muted">To install activated Skills, choose them in Skills and open <strong>Manage in agents</strong>.</p>
        <p v-if="action.progress?.value === 'verifying'" role="status" class="text-sm text-muted">Refreshing your Skills list…</p>
        <PackNextSteps v-if="savedPack" @install="managing = true" :name="savedPack.name" :members="savedPack.members" />
      </template>
      </div>
    </template>
    <template v-if="!footerInParent" #footer>
      <template v-if="!managing">
      <UButton v-if="embedded && phase !== 'executing' && phase !== 'finished'" label="Back" variant="outline" @click="action.cancel(); emit('back')" />
      <div class="sb-action-row w-full">
        <UBadge v-if="summary" role="status" :color="summary.color" class="mr-auto">{{ summary.text }}</UBadge>
        <UBadge v-else-if="intent?.kind === 'adoptSelected'" :color="status.color" :icon="status.icon" class="mr-auto">{{ status.text }} · {{ elapsed }}s</UBadge>
        <p v-else role="status" class="flex items-center gap-2 mr-auto text-sm" :class="{ 'text-info': status.color === 'info', 'text-success': status.color === 'success', 'text-error': status.color === 'error' }"><LoadingSpinner v-if="status.color === 'info'" /><UIcon v-else :name="status.icon" class="size-4" />{{ status.text }} <span class="text-muted">{{ elapsed }}s</span></p>
        <UTooltip :text="phase === 'executing' ? 'Wait until Pitbox finished applying the change' : 'Close review'">
          <span><UButton color="neutral" variant="outline" :disabled="phase === 'executing'" :label="phase === 'finished' || ['ingest', 'adoptSelected', 'adoptAll'].includes(intent?.kind || '') ? 'Close' : 'Cancel'" @click="action.cancel()" /></span>
        </UTooltip>
        <UButton v-if="phase === 'ready'" :disabled="plan?.blocked || (batchActivation && !activationSteps.length)" :label="confirmation" :color="deleting ? 'error' : 'primary'" @click="action.execute()" />
      </div>
      </template>
    </template>
  </component>
</template>
<style scoped>
.review-item { padding: 14px 0; border-bottom: 1px solid var(--sb-line); font-size: 14px; }
.review-item strong { font-weight: 600; overflow-wrap: anywhere; }
.review-list { display: grid; gap: 12px; }
summary { cursor: pointer; }
</style>
