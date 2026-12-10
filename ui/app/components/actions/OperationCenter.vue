<script setup lang="ts">
import { operationWriteReason, recoveryOperationItems, remainingOperationItems, useOperations } from '../../composables/useOperations'
import { operationFailureStatuses, type WorkspaceOperation } from '#shared/types/pitbox'
import StatusBadge from '../StatusBadge.vue'
import ActionErrorDetails from './ActionErrorDetails.vue'
import { useCopy } from '../../composables/view/useCopy'
import OperationProgress from './OperationProgress.vue'
import AgentTargetLabel from '../brand/AgentTargetLabel.vue'
import AgentTargetText from '../brand/AgentTargetText.vue'

const { state, current, refresh, activity, recovery } = useOperations()
const reasonId = useId()
const toast = useToast()
const open = ref(false)
const selected = ref<WorkspaceOperation | null>(null)
const seen = ref('')
const latest = computed(() => current.value || state.value.last_operation)
const visible = computed(() => current.value || (latest.value?.id !== seen.value ? latest.value : null))
const shown = computed(() => selected.value || latest.value)
const failures = ref(0)
const connectionLost = computed(() => failures.value >= 3)
const { copy, copied, copyError, reset } = useCopy('Clipboard unavailable. Select the command to copy it.')
const commandVisible = ref(false)
const recoveryLabels: Record<string, string> = {
  'update --all': 'Check for updates again', activate: 'Review remaining activations',
  'sync-all': 'Review remaining installations', 'adopt --all': 'Review remaining imports',
  'deactivate-selected': 'Review remaining removals'
}
const recoverable = computed(() => {
  const operation = shown.value
  return operation && (operationFailureStatuses.has(operation.status) || ['interrupted', 'cancelled'].includes(operation.status))
})
function itemRows(names: string[]) {
  return names.map(skill => ({ skill, target: undefined }))
}
const resultGroups = computed(() => {
  const operation = shown.value
  if (!operation) return []
  const pending = operation.kind === 'update --all' ? undefined : operation.remaining_installations
  const completed = pending
    ? operation.completed_installations || []
    : itemRows(operation.done_items.filter(skill => operation.kind !== 'sync-all' || !remainingOperationItems(operation).includes(skill)))
  return [
    { label: 'Completed items', rows: completed },
    { label: 'Skipped', rows: recoverable.value ? itemRows(operation.skipped_items || []) : [] },
    { label: 'Not run', rows: recoverable.value ? pending ?? itemRows(remainingOperationItems(operation)) : [] }
  ].filter(group => group.rows.length)
})
const visibleItems = 20
const recoveryLabel = computed(() => {
  const operation = shown.value
  if (!operation || !recoverable.value) return null
  const label = recoveryLabels[operation.kind]
  if (!label?.includes('remaining') || operation.kind === 'adopt --all' || remainingOperationItems(operation).length) return label
  if (recoveryOperationItems(operation).length) return label.replace('remaining', 'incomplete')
  return operation.kind === 'activate' ? 'Open Inbox' : 'Open Skills'
})
async function reopen(operation: WorkspaceOperation) {
  open.value = false
  if (operation.kind === 'adopt --all') await navigateTo('/skills/import')
  else {
    await navigateTo(operation.kind === 'activate' ? '/?review=1' : '/')
    recovery.value = operation
  }
}
async function copyCommand(command: string) {
  commandVisible.value = !await copy(command)
}
const cancelling = ref<string | null>(null)
const requested = ref<string | null>(null)
const error = ref('')
const statuses = {
  running: { label: 'Running', color: 'info' },
  succeeded: { label: 'Completed', color: 'success' },
  partial: { label: 'Partially completed', color: 'warning' },
  failed: { label: 'Could not complete', color: 'error' },
  interrupted: { label: 'Interrupted', color: 'warning' },
  cancelled: { label: 'Cancelled', color: 'warning' }
} as const
const titles: Record<string, string> = {
  'update --all': 'Update results', activate: 'Activation results', 'sync-all': 'Installation results',
  'adopt --all': 'Import results', 'deactivate-selected': 'Removal results'
}
function resultTitle(operation: WorkspaceOperation) {
  return titles[operation.kind] || 'Operation results'
}
function show(operation: WorkspaceOperation | null = null) {
  selected.value = operation
  error.value = ''
  reset()
  commandVisible.value = false
  open.value = true
}

let timer: ReturnType<typeof setTimeout> | undefined
let stopped = false
let pending = false
let initialized = false
function schedule(delay: number) {
  clearTimeout(timer)
  if (!stopped && !document.hidden) timer = setTimeout(poll, delay)
}
async function poll() {
  if (pending || stopped || document.hidden) return
  pending = true
  try {
    const previous = state.value.last_operation?.id
    await refresh()
    failures.value = 0
    const result = state.value.last_operation
    if (!stopped && initialized && result && previous !== result.id) {
      toast.add({
        title: resultTitle(result),
        description: statuses[result.status].label,
        color: statuses[result.status].color,
        actions: [{ label: 'View results', closeOnClick: true, onClick: () => show(result) }]
      })
    }
    initialized = true
  } catch {
    failures.value++
  } finally {
    pending = false
    // ponytail: Poll at most once per second per visible tab while a batch runs.
    // If multi-tab load matters, elect a leader with BroadcastChannel.
    const delay = failures.value
      ? Math.min(29000, 1000 * 2 ** Math.min(failures.value - 1, 5)) + Math.random() * 1000
      : current.value ? 1000 : 10000
    schedule(delay)
  }
}
function visibilityChanged() { schedule(0) }
watch(activity, () => schedule(400))
watch([open, shown], ([isOpen, operation]) => {
  if (!isOpen || !operation || operation.status === 'running') return
  if (operation.id === state.value.last_operation?.id) {
    seen.value = operation.id
    sessionStorage.setItem('pitbox-seen-operation', operation.id)
  }
  selected.value = operation
})
onMounted(() => {
  seen.value = sessionStorage.getItem('pitbox-seen-operation') || ''
  document.addEventListener('visibilitychange', visibilityChanged)
  void poll()
})
onUnmounted(() => {
  stopped = true
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', visibilityChanged)
})

async function cancel(id: string) {
  cancelling.value = id
  error.value = ''
  try {
    await $fetch('/api/operations/cancel', { method: 'POST', body: { id } })
    requested.value = id
  } catch {
    error.value = 'Pitbox could not request cancellation. Check the current operation and retry if it is still running.'
  } finally {
    cancelling.value = null
  }
}
</script>

<template>
  <UButton v-if="visible" color="neutral" variant="outline" icon="i-lucide-activity" :aria-describedby="current ? reasonId : undefined" @click="show()">
    Operations
    <StatusBadge :color="statuses[visible.status].color">{{ statuses[visible.status].label }}</StatusBadge>
    <span v-if="current">{{ current.done }}/{{ current.total }}</span>
  </UButton>
  <template v-if="current">
    <span role="status" class="basis-full text-sm text-muted">{{ current.label }}. Results may change.</span>
    <span :id="reasonId" class="sr-only">{{ operationWriteReason(current) }}</span>
  </template>
  <span v-if="connectionLost" role="status" class="text-sm text-warning">Connection lost, retrying</span>
  <UModal v-model:open="open" :title="shown && shown.status !== 'running' ? resultTitle(shown) : 'Operations'">
    <template v-if="shown" #body>
      <div class="space-y-3">
        <StatusBadge :color="statuses[shown.status].color">{{ statuses[shown.status].label }}</StatusBadge>
        <OperationProgress :operation="shown" />
        <template v-if="shown.status === 'running'">
          <UProgress :model-value="shown.done" :max="Math.max(shown.total, 1)" aria-label="Operation progress" />
          <p v-if="shown.current_item">Current item <AgentTargetText :text="shown.current_item" /></p>
          <p id="operation-cancel-hint" class="text-sm text-muted">Finishes the current item and keeps completed ones.</p>
          <p v-if="shown.cancel_requested || requested === shown.id" role="status">Stopping after the current item.</p>
        </template>
        <p v-if="shown.kind === 'update --all' && shown.status !== 'running' && shown.completed_installations">Installed copies refreshed: {{ shown.completed_installations.length }}</p>
        <details v-for="group in resultGroups" :key="group.label">
          <summary>{{ group.label }} ({{ group.rows.length }})</summary>
          <ul class="list-disc space-y-1 pl-5">
            <li v-for="entry in group.rows.slice(0, visibleItems)" :key="entry.skill + ':' + (entry.target || '')">
              <AgentTargetText :text="entry.skill" />
              <AgentTargetLabel v-if="entry.target" :target="entry.target" class="ml-2" />
            </li>
          </ul>
          <p v-if="group.rows.length > visibleItems">
            {{ group.rows.length - visibleItems }} more<span v-if="shown.recovery_command">. Use <strong>Copy command</strong> to review the full list.</span>
          </p>
        </details>
        <ul v-if="shown.errors?.length" class="space-y-2" aria-label="Items needing attention">
          <li v-for="(problem, index) in shown.errors" :key="index"><ActionErrorDetails :error="problem" show-item /></li>
        </ul>
        <p v-if="shown.kind === 'sync-all' && recoveryLabel === 'Open Skills'">
          This result has no pending installations or named Skills to reopen. Select the affected Skills for a fresh review.
        </p>
        <p v-if="shown.recovery_hint">{{ shown.recovery_hint }}</p>
        <code v-if="commandVisible" class="sb-code block break-words">{{ shown.recovery_command }}</code>
        <p v-if="copyError" role="alert">{{ copyError }}</p>
        <p v-if="error && shown.status === 'running'" role="alert">{{ error }}</p>
      </div>
    </template>
    <template #footer>
      <div class="sb-action-row">
        <UButton label="Close" color="neutral" variant="outline" @click="open = false" />
        <UButton v-if="shown && recoveryLabel" :label="recoveryLabel" @click="reopen(shown)" />
        <UButton v-if="shown?.recovery_command" :label="copied ? 'Copied' : 'Copy command'" color="neutral" variant="outline"
          @click="copyCommand(shown.recovery_command)" />
        <UButton v-if="shown?.status === 'running'" label="Cancel operation" color="warning" aria-describedby="operation-cancel-hint"
          :loading="cancelling === shown.id" :disabled="shown.cancel_requested || requested === shown.id"
          @click="cancel(shown.id)" />
      </div>
    </template>
  </UModal>
</template>
