import { computed, hasInjectionContext, inject, provide, ref, watch, type InjectionKey } from 'vue'
import { operationFailureStatuses, type WorkspaceOperation } from '#shared/types/pitbox'

interface OperationState {
  current_operation: WorkspaceOperation | null
  last_operation: WorkspaceOperation | null
}
function createOperations() {
  return {
    state: ref<OperationState>({ current_operation: null, last_operation: null }),
    recovery: ref<WorkspaceOperation | null>(null),
    activity: ref(0)
  }
}
const operationsKey: InjectionKey<ReturnType<typeof createOperations>> = Symbol('workspace operations')

export function operationTimeRemaining(seconds: number | null) {
  if (seconds == null) return 'Estimating time left'
  return seconds < 60 ? 'About ' + Math.max(seconds, 1) + ' sec left' : 'About ' + Math.round(seconds / 60) + ' min left'
}

export function operationWriteReason(operation: WorkspaceOperation) {
  return `${operation.label} is running (${operation.done}/${operation.total}, ${operationTimeRemaining(operation.eta_seconds).toLowerCase()}). Available when it finishes; follow it in Operations.`
}

export function remainingOperationItems(operation: WorkspaceOperation) {
  return operation.remaining_items ?? (operation.planned_items || []).filter(name => !operation.done_items.includes(name))
}

export function recoveryOperationItems(operation: WorkspaceOperation) {
  const remaining = remainingOperationItems(operation)
  if (remaining.length || !operationFailureStatuses.has(operation.status)) return remaining
  return [...new Set((operation.errors || []).flatMap(error => error.skill ? [error.skill] : []))]
}

export function provideOperations() {
  provide(operationsKey, createOperations())
}

export function observeWorkspaceReads(...reads: Array<() => { operation_running?: boolean } | null | undefined>) {
  const { activity, current } = useOperations()
  watch(reads, (responses, previous) => {
    if (!current.value && responses.some((response, index) => response?.operation_running && response !== previous?.[index])) activity.value++
  }, { immediate: true })
}

export function useOperations() {
  const { state, recovery, activity } = hasInjectionContext()
    ? inject(operationsKey, createOperations, true)
    : createOperations()
  const current = computed(() => state.value.current_operation)

  async function refresh() {
    state.value = await $fetch<OperationState>('/api/operations', { timeout: 5000, retry: 0 })
  }

  return { state, current, refresh, recovery, activity }
}
