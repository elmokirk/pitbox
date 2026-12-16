<script setup lang="ts">
import BatchReceiptItems from './BatchReceiptItems.vue'
import ActionErrorDetails from './ActionErrorDetails.vue'
import WorkspaceActionTooltip from './WorkspaceActionTooltip.vue'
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
import { actionSummary, resultTitles } from '../../utils/view/actionSummary'
import { planSummary } from '../../utils/view/planSummary'
import SkillScanBlock from '../skills/SkillScanBlock.vue'
import { installedEditTargets } from '../../utils/skillEdit'
import { useCopy } from '../../composables/view/useCopy'
import { severityColor } from '../../utils/severity'
import { findingReason, highRiskSummary } from '../../utils/adoptionResults'
import { restoreDetail, restoreLabel, restoreSteps, restoreTarget } from '../../utils/restoreSteps'
import type { SkillScan } from '#shared/types/pitbox'
import type { ActionIntent } from '#shared/types/pitbox'
import type { useActionPlan } from '../../composables/useActionPlan'
import ImportReview from '../inbox/ImportReview.vue'
import DiffViewer from '../diff/DiffViewer.vue'
import type { CopyDiff } from '#shared/types/pitbox'

import OperationProgress from './OperationProgress.vue'
import { useOperations } from '../../composables/useOperations'

const { current } = useOperations()
const props = defineProps<{ action: ReturnType<typeof useActionPlan>; embedded?: boolean; footerInParent?: boolean }>()
const emit = defineEmits<{ back: []; busy: [value: boolean] }>()
const { copied, copyError, copy } = useCopy('Clipboard unavailable. Select and copy the recovery command.')
const managing = ref(false)
watch(() => props.action.phase.value, value => { if (value !== 'finished') managing.value = false })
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
const backups = computed(() => restoreSteps(receipt.value ? receipt.value.data : { restore: props.action.applied?.value?.restore }))
const receiptWarnings = computed(() => actionWarnings(receipt.value?.warnings || []))
const receiptErrors = computed(() => receipt.value ? unlistedReceiptErrors(receipt.value) : [])
const error = computed(() => props.action.error.value)
const workspaceFailure = computed(() => props.action.workspaceFailure?.value)
const workspaceBlocked = computed(() => !!props.action.workspaceBlocked?.value)

const intent = computed(() => plan.value?.intent || props.action.currentIntent?.value || props.action.context?.value?.intent)
const summary = computed(() => receipt.value ? actionSummary([receipt.value], intent.value?.kind) : null)
const deleting = computed(() => intent.value?.kind === 'packDelete' || intent.value?.kind === 'remove')
const batchActivation = computed(() => intent.value?.kind === 'activateBatch')
const activationReview = computed(() => batchActivation.value || intent.value?.kind === 'activate')
const activationSteps = computed(() => plan.value?.plan.filter(entry => field(entry, 'type') === 'activate') || [])
// A selected bundle member cannot activate alone; offer its bundle root in the same review.
const bundleDeclined = ref(false)
watch(plan, () => { bundleDeclined.value = false })
const bundleOffers = computed(() => {
  if (!activationReview.value || phase.value !== 'ready' || bundleDeclined.value) return []
  const planned = new Set(activationSteps.value.map(step => String(field(step, 'target'))))
  const offers = new Map<string, { root: string; size: number; members: string[] }>()
  for (const item of previewItems.value) {
    const problem = field(item, 'error')
    const root = field(problem, 'bundle_root')
    if (field(problem, 'code') !== 'bundle-member' || typeof root !== 'string' || planned.has(root)) continue
    const offer = offers.get(root) || { root, size: Number(field(problem, 'bundle_size')) || 0, members: [] }
    offer.members.push(String(field(item, 'skill')))
    offers.set(root, offer)
  }
  return [...offers.values()]
})
function reviewBundles() {
  const value = intent.value
  const members = new Set(bundleOffers.value.flatMap(offer => offer.members))
  const selected = value?.kind === 'activateBatch' && 'names' in value ? value.names : value?.kind === 'activate' ? [value.name] : activationSteps.value.map(step => String(field(step, 'target')))
  void props.action.preview({ kind: 'activateBatch', names: [...new Set([...selected.filter(name => !members.has(name)), ...bundleOffers.value.map(offer => offer.root)])] })
}
function declineBundles() {
  if (activationSteps.value.length) bundleDeclined.value = true
  else open.value = false
}
// Skills skipped for unaccepted High findings: offer one reviewed acceptance in the same dialog.
const riskDeclined = ref(false)
watch(plan, () => { riskDeclined.value = false })
const acceptingRisks = computed(() => intent.value?.kind === 'activateBatch' && 'acceptFindings' in intent.value && intent.value.acceptFindings === true)
const riskOffers = computed(() => !activationReview.value || phase.value !== 'ready' || riskDeclined.value || acceptingRisks.value ? [] :
  previewItems.value.filter(item => field(field(item, 'error'), 'code') === 'scan-high').map(item => String(field(item, 'skill'))))
const acceptedRisks = computed(() => acceptingRisks.value ? activationSteps.value.filter(step => field(step, 'accept_findings') === true).map(step => {
  const findings = (field(field(step, 'scan'), 'findings') || []) as Array<{ rule: string; file: string; line: number }>
  return { name: String(field(step, 'target')), findings }
}) : [])
function reviewRisks() {
  const value = intent.value
  const selected = value?.kind === 'activateBatch' && 'names' in value ? value.names : value?.kind === 'activate' ? [value.name] : activationSteps.value.map(step => String(field(step, 'target')))
  void props.action.preview({ kind: 'activateBatch', names: [...new Set([...selected, ...riskOffers.value])], acceptFindings: true })
}
function declineRisks() {
  if (activationSteps.value.length) riskDeclined.value = true
  else open.value = false
}
const nothingToActivate = computed(() => activationReview.value && phase.value === 'ready' && !activationSteps.value.length)
const confirmation = computed(() => {
  const reviewed = plan.value?.intent
  if (reviewed?.kind === 'deactivate') {
    const count = reviewed.names.length
    return `Turn off ${count} ${count === 1 ? 'Skill' : 'Skills'}`
  }
  if (reviewed?.kind === 'remove') {
    const count = reviewed.names.length
    return `Remove ${count} ${count === 1 ? 'Skill' : 'Skills'} from the workspace`
  }
  if (reviewed?.kind === 'activateBatch') {
    const count = activationSteps.value.length
    return (acceptedRisks.value.length ? 'Accept risks and activate ' : 'Activate ') + count + (count === 1 ? ' Skill' : ' Skills')
  }
  if (reviewed?.kind === 'requestDecision') return reviewed.decision === 'approve' ? 'Approve and apply' : 'Deny request'
  if (reviewed?.kind === 'packPublish') return reviewed.visibility === 'public' ? 'Publish as PUBLIC' : 'Publish privately'
  if (reviewed?.kind === 'packExport') return 'Export'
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
// Publishing shows where the Pack went; visibility is stated before the owner confirms.
const publishing = computed(() => plan.value?.intent.kind === 'packPublish' ? plan.value.intent : null)
const publishedUrl = computed(() => intent.value?.kind === 'packPublish' && !receipt.value?.errors.length && typeof receipt.value?.data?.url === 'string' && /^https:\/\//.test(receipt.value.data.url) ? receipt.value.data.url : '')
const exported = computed(() => intent.value?.kind === 'packExport' && phase.value === 'finished' && !receipt.value?.errors.length)
function savedPackAction(next: ActionIntent) { if (!props.action.blockIfWorkspaceUnavailable?.()) void props.action.preview(next) }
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
  if (nothingToActivate.value) return { text: bundleOffers.value.length ? 'Choose the bundle to continue' : riskOffers.value.length ? 'Review the risks to continue' : 'Nothing to activate', color: 'warning', icon: 'i-lucide-circle-alert' }
  if (phase.value === 'ready' && acceptedRisks.value.length) return { text: 'Accept the listed risks to continue', color: 'warning', icon: 'i-lucide-shield-alert' }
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
  remove: 'Remove Skills from the workspace',
  activate: 'Review activation',
  activateBatch: 'Activate Skills',
  editLabels: 'Review tags',
  ingest: 'Review imported source',
  adopt: 'Review adoption',
  keepInstalled: 'Review installed version',
  requestDecision: 'Review request decision',
  packCreate: 'Review new pack',
  packUpdate: 'Review pack changes',
  packDelete: 'Review pack deletion',
  packExport: 'Review Pack export',
  packPublish: 'Review Pack publishing'
}
const title = computed(() => workspaceFailure.value ? 'Repair the workspace first' : intent.value?.kind === 'adoptSelected' && phase.value === 'failed'
  ? error.value.startsWith('Outcome unknown') ? 'Adoption outcome unknown' : 'Adoption needs attention'
  : phase.value === 'finished' ? intent.value ? resultTitles[intent.value.kind] : 'Change results'
    : plan.value ? titles[plan.value.intent.kind] : intent.value?.kind === 'ingest' ? titles.ingest : 'Preparing your review')
const operationKind = computed(() => {
  const value = intent.value
  if (value?.kind === 'activateBatch') return 'activate'
  if (value?.kind === 'adoptAll') return 'adopt --all'
  if (value?.kind === 'manageInstall' || (value?.kind === 'sync' && (value.names.length > 1 || value.targets.length > 1))) return 'sync-all'
  if (value?.kind === 'manageRemove' || (value?.kind === 'deactivate' && value.names.length > 1)) return 'deactivate-selected'
})
const canDismiss = computed(() => !nestedBusy.value && (phase.value !== 'executing' || (!props.embedded && !!operationKind.value)))
const dismissed = ref(false)
watch(phase, value => { if (value !== 'executing') dismissed.value = false })
const open = computed({
  get: () => phase.value !== 'idle' && !dismissed.value,
  set: (value) => {
    if (value) return
    if (phase.value === 'executing' && canDismiss.value) dismissed.value = true
    else props.action.cancel()
  }
})
const activationScan = computed(() => { const scan = props.action.context?.value?.scan; return scan && 'summary' in scan ? scan.summary : null })
const activated = computed(() => (receipt.value?.actions || []).some(row => field(row, 'type') === 'activate' && field(row, 'result') === 'active'))
// Install handoff: exactly the Skills this receipt reports as activated, never the whole selection.
const activatedNames = computed(() => {
  if (!activationReview.value || phase.value !== 'finished' || !receipt.value) return []
  const names = batchItems.value
    ? batchItems.value.filter(item => field(item, 'status') === 'succeeded' && !field(item, 'target')).map(item => field(item, 'skill'))
    : receipt.value.actions.filter(row => field(row, 'type') === 'activate' && field(row, 'result') === 'active').map(row => field(row, 'target'))
  return [...new Set(names.filter((name): name is string => typeof name === 'string' && !!name))]
})
// Import handoff: the Skills this receipt staged wait in the Inbox review.
const importedCount = computed(() => intent.value?.kind === 'ingest' && phase.value === 'finished' ? (receipt.value?.actions || []).filter(row => field(row, 'type') === 'stage').length : 0)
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
  <component v-if="open" :is="embedded ? InlineDialog : resolveComponent('UModal')" v-model:open="open" :title="footerInParent ? undefined : title" :description="phase === 'finished' ? undefined : 'Only the reviewed changes are authorized. Shared destinations and conflicts are shown below.'" :dismissible="canDismiss" :close="!canDismiss ? { disabled: true } : true" :ui="{ overlay: 'z-[60]', content: 'sm:max-w-5xl z-[60]' }">
    <template #body>
      <ManageAgentsDialog v-if="managing && savedPack" v-model:open="managing" :names="savedPack.members" :pack="savedPack.name" :embedded="true" @busy="nestedBusy = $event" />
      <ManageAgentsDialog v-else-if="managing && activatedNames.length" v-model:open="managing" :names="activatedNames" :embedded="true" @busy="nestedBusy = $event" />
      <div v-else>
      <p v-if="plan?.activation">{{ plan.activation.eligible }} eligible, {{ plan.activation.blocked }} blocked.</p>
      <OperationProgress v-if="phase === 'executing' && current && current.kind === operationKind" :operation="current" />
      <div v-if="bundleOffers.length" class="sb-notice mb-4" data-testid="bundle-offer">
        <p v-for="offer in bundleOffers" :key="offer.root"><strong>{{ offer.members.join(', ') }}</strong> {{ offer.members.length === 1 ? 'is' : 'are' }} part of the bundle <strong>{{ offer.root }}</strong>. A bundle activates as a whole{{ offer.size ? ` (${offer.size} Skills)` : '' }}.</p>
        <p class="mt-2">Activate the whole {{ bundleOffers.length === 1 ? 'bundle' : 'bundles' }} instead? You review {{ bundleOffers.length === 1 ? 'it' : 'them' }} before anything changes.</p>
        <div class="sb-action-row mt-3">
          <UButton :label="bundleOffers.length === 1 ? 'Yes, review the bundle' : 'Yes, review the bundles'" @click="reviewBundles" />
          <UButton color="neutral" variant="outline" label="No" @click="declineBundles" />
        </div>
      </div>
      <div v-if="riskOffers.length" class="sb-notice mb-4" data-testid="risk-offer">
        <p><strong>{{ riskOffers.join(', ') }}</strong> {{ riskOffers.length === 1 ? 'has' : 'have' }} High findings without your approval.</p>
        <p class="mt-2">Review the findings and decide whether to accept the risk? Nothing changes until you confirm.</p>
        <div class="sb-action-row mt-3">
          <WorkspaceActionTooltip :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton :label="riskOffers.length === 1 ? 'Review the risks' : `Review the risks of ${riskOffers.length} Skills`" icon="i-lucide-shield-alert" :disabled="operationBusy || workspaceBlocked" @click="reviewRisks" /></WorkspaceActionTooltip>
          <UButton color="neutral" variant="outline" label="No" @click="declineRisks" />
        </div>
      </div>
      <div v-if="acceptedRisks.length && phase === 'ready'" class="sb-notice risk-accept mb-4" data-testid="risk-accept" role="alert">
        <p><strong>Are you sure you want to accept these risks?</strong> Pitbox records your approval for exactly these files. Any later change needs a new review. The record shows that the approval came through this app; it cannot show who clicked.</p>
        <section v-for="risk in acceptedRisks" :key="risk.name" class="mt-3" :aria-label="`${risk.name}: High findings`">
          <p><NuxtLink :to="`/skills/${encodeURIComponent(risk.name)}`" target="_blank" class="font-semibold underline">{{ risk.name }}</NuxtLink> · {{ highRiskSummary(risk.findings) }}</p>
          <ul class="mt-1 text-sm">
            <li v-for="finding in risk.findings" :key="`${finding.file}:${finding.line}:${finding.rule}`"><UBadge color="error" size="sm">high</UBadge> {{ findingReason(finding) }} · <code>{{ finding.file }}{{ finding.line > 0 ? `:${finding.line}` : '' }}</code></li>
          </ul>
        </section>
      </div>
      <BatchReceiptItems :items="previewItems" />
      <ActionErrorDetails v-if="workspaceFailure" show-item :error="{ ...workspaceFailure, source: 'Workspace' }" />
      <UAlert v-else-if="error && !previewItems.length" color="error" variant="subtle" title="Action needs attention" :description="error" />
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
        <div v-if="publishing" class="sb-notice" :class="{ 'risk-accept': publishing.visibility === 'public' }" data-testid="publish-visibility">
          <p><UBadge :color="publishing.visibility === 'public' ? 'warning' : 'neutral'">{{ publishing.visibility === 'public' ? 'PUBLIC' : 'Private' }}</UBadge> {{ publishing.visibility === 'public' ? 'Anyone on the internet can read this repository.' : 'Only you and the people you invite on GitHub can read this repository.' }}</p>
        </div>
        <SkillScanBlock v-for="(item, index) in (acceptedRisks.length ? [] : reviewScans)" :key="index" :scan="item.scan" :name="item.name" />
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
        <div v-if="savedEdit?.targets.length" class="sb-notice"><p>Update it in the agents where it is installed?</p><p class="flex flex-wrap gap-2"><AgentTargetLabel v-for="target in savedEdit.targets" :key="target" :target="target" /></p><div class="sb-action-row"><WorkspaceActionTooltip :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton label="Yes, review agent updates" :disabled="operationBusy || workspaceBlocked" @click="rolloutEdit" /></WorkspaceActionTooltip></div></div>
        <p v-if="keptInstalled" role="status">Workspace updated and scanned. The other installed copies are now older. <NuxtLink :to="'/skills/' + keptInstalled + '?manage=1'">Manage in agents</NuxtLink></p>
        <p v-if="activated && activationScan" role="status">Activated with {{ activationScan.high }} high finding{{ activationScan.high === 1 ? '' : 's' }} <template v-for="(count, level) in activationScan" :key="level"><UBadge v-if="count" :color="severityColor(level)">{{ count }} {{ level }}</UBadge></template></p>
        <p v-if="intent?.kind === 'updateAll' && batchItems">Installed copies refreshed: {{ batchItems.filter(item => item?.target && item.status === 'succeeded').length }}</p>
        <p v-if="!summary" role="status" class="text-sm text-muted">{{ (batchItems || resultRows).length }} {{ (batchItems || resultRows).length === 1 ? 'result' : 'results' }} · {{ `${receipt.errors.length} ${receipt.errors.length === 1 ? 'error' : 'errors'}` }} · {{ receiptWarnings.length }} {{ receiptWarnings.length === 1 ? 'warning' : 'warnings' }}</p>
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
        <div v-if="restore" class="sb-notice mt-3"><p>Previously reviewed agents: <AgentTargetLabel v-for="target in restore.targets" :key="target" :target="target" />. Review installation to restore this Skill there.</p><div class="sb-action-row"><WorkspaceActionTooltip :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton label="Restore previous agents" :disabled="operationBusy || workspaceBlocked" @click="restoreAgents" /></WorkspaceActionTooltip></div></div>
        <div v-if="activatedNames.length" class="sb-notice mt-3" data-testid="install-handoff">
          <p>{{ activatedNames.length }} {{ activatedNames.length === 1 ? 'Skill is' : 'Skills are' }} active. Install {{ activatedNames.length === 1 ? 'it' : 'them' }} in your agents now? You choose the agents and review the plan first.</p>
          <div class="sb-action-row"><WorkspaceActionTooltip :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton label="Install in agents" icon="i-lucide-layout-grid" :disabled="operationBusy || workspaceBlocked" @click="!action.blockIfWorkspaceUnavailable?.() && (managing = true)" /></WorkspaceActionTooltip></div>
        </div>
        <div v-if="importedCount" class="sb-notice mt-3" data-testid="review-handoff">
          <p>{{ importedCount }} new {{ importedCount === 1 ? 'Skill waits' : 'Skills wait' }} in the Inbox. Review {{ importedCount === 1 ? 'it' : 'them' }} before activation.</p>
          <div class="sb-action-row"><UButton :label="`Review ${importedCount} new ${importedCount === 1 ? 'Skill' : 'Skills'}`" icon="i-lucide-inbox" to="/?review=1" @click="open = false" /></div>
        </div>
        <p v-if="publishedUrl" role="status" data-testid="publish-url">Published to <a :href="publishedUrl" target="_blank" rel="noopener noreferrer" class="underline">{{ publishedUrl }}</a></p>
        <p v-if="exported" role="status">Exported to the Pitbox export folder. Publish it to share it with your team.</p>
        <p v-if="action.progress?.value === 'verifying'" role="status" class="text-sm text-muted">Refreshing your Skills list…</p>
        <PackNextSteps v-if="savedPack" @install="!action.blockIfWorkspaceUnavailable?.() && (managing = true)" @export="repo => savedPackAction({ kind: 'packExport', name: savedPack!.name, repo })" @publish="(repo, visibility) => savedPackAction({ kind: 'packPublish', name: savedPack!.name, repo, visibility })" :name="savedPack.name" :members="savedPack.members" :workspace-blocked="workspaceBlocked" />
      </template>
      <div v-if="action.applied?.value?.partial" class="sb-notice mt-3" role="alert" data-testid="partly-applied">
        <p><strong>Part of this change was applied.</strong> The steps that finished stay applied; the rest did not run.</p>
      </div>
      <div v-if="backups.length" class="sb-notice mt-3" data-testid="restore-steps">
        <p><strong>Saved before the change.</strong>
          {{ backups.length === 1 ? 'Put it back' : 'Put each back' }} with its restore command in a terminal.</p>
        <ul class="restore-list mt-2">
          <li v-for="(step, i) in backups" :key="step.command" class="sb-action-row">
            <UTooltip :text="restoreDetail(step)">
              <span class="text-sm"><AgentTargetLabel v-if="restoreTarget(step)" :target="restoreTarget(step)!" short />
                <span v-else class="underline decoration-dotted">{{ restoreLabel(step) }}</span></span>
            </UTooltip>
            <UTooltip :text="step.command">
              <UButton color="neutral" variant="outline" size="sm" icon="i-lucide-clipboard-copy"
                :label="copied === `restore-${i}` ? 'Copied' : 'Copy restore command'" @click="copy(step.command, `restore-${i}`)" />
            </UTooltip>
          </li>
        </ul>
      </div>
      </div>
    </template>
    <template v-if="!footerInParent" #footer>
      <template v-if="!managing">
      <UButton v-if="embedded && phase !== 'executing' && phase !== 'finished'" label="Back" variant="outline" @click="action.cancel(); emit('back')" />
      <div class="sb-action-row w-full">
        <UBadge v-if="summary" role="status" :color="summary.color" class="mr-auto">{{ summary.text }}</UBadge>
        <UBadge v-else-if="intent?.kind === 'adoptSelected'" :color="status.color" :icon="status.icon" class="mr-auto">{{ status.text }} · {{ elapsed }}s</UBadge>
        <p v-else role="status" class="flex items-center gap-2 mr-auto text-sm" :class="{ 'text-info': status.color === 'info', 'text-success': status.color === 'success', 'text-error': status.color === 'error', 'text-warning': status.color === 'warning' }"><LoadingSpinner v-if="status.color === 'info'" /><UIcon v-else :name="status.icon" class="size-4" />{{ status.text }} <span class="text-muted">{{ elapsed }}s</span></p>
        <UTooltip :text="!canDismiss ? 'Wait until Pitbox finished applying the change' : 'Close review'">
          <span><UButton color="neutral" variant="outline" :disabled="!canDismiss" :label="['finished', 'executing'].includes(phase) || ['ingest', 'adoptSelected', 'adoptAll'].includes(intent?.kind || '') ? 'Close' : 'Cancel'" @click="open = false" /></span>
        </UTooltip>
        <WorkspaceActionTooltip v-if="phase === 'ready' && !nothingToActivate" :blocked="workspaceBlocked" write v-slot="{ busy: operationBusy }"><UButton :disabled="operationBusy || workspaceBlocked || plan?.blocked || (batchActivation && !activationSteps.length)" :label="confirmation" :color="deleting ? 'error' : acceptedRisks.length || publishing?.visibility === 'public' ? 'warning' : 'primary'" @click="action.execute()" /></WorkspaceActionTooltip>
      </div>
      </template>
    </template>
  </component>
</template>
<style scoped>
.review-item { padding: 14px 0; border-bottom: 1px solid var(--sb-line); font-size: 14px; }
.review-item strong { font-weight: 600; overflow-wrap: anywhere; }
.review-list { display: grid; gap: 12px; }
.risk-accept { border-color: var(--sb-danger); }
.restore-list { display: grid; gap: 8px; padding: 0; list-style: none; }
.risk-accept ul { display: grid; gap: 6px; padding: 0; list-style: none; }
summary { cursor: pointer; }
</style>
