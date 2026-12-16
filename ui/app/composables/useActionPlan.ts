import { ACTION_INTENT_HEADER } from '#shared/constants'
import { computed } from 'vue'
import { useFeedback } from './useFeedback'
import { sessionHeaders } from '../utils/uiSession'
import { actionSummary } from '../utils/view/actionSummary'
import { actionError, actionConflicts, staleActionDetail, workspaceErrorDetail } from '#shared/actionError'
import type { ImportConflicts } from '#shared/importConflicts'
export { actionError } from '#shared/actionError'
import type { ActionIntent, ActionPhase, ActionPreview, ActionReceipt } from '#shared/types/pitbox'

import { useOperations } from './useOperations'

export function useActionPlan(onSuccess?: () => Promise<void> | void, workspaceError?: () => unknown) {
  const feedback = useFeedback()
  const { activity } = useOperations()
  const phase = shallowRef<ActionPhase>('idle')
  const plan = shallowRef<ActionPreview | null>(null)
  const receipt = shallowRef<ActionReceipt | null>(null)
  const error = shallowRef('')
  const stale = shallowRef<ReturnType<typeof staleActionDetail>>(null)
  const outcomeUnknown = shallowRef(false)
  const rejectedItems = shallowRef<unknown[] | null>(null)

  function captureRejectedItems(cause: unknown) {
    const items = (cause as { data?: { data?: { items?: unknown } } })?.data?.data?.items
    rejectedItems.value = Array.isArray(items) ? items : null
  }
  const conflicts = shallowRef<ImportConflicts | null>(null)
  // A failed apply that already changed something: its restore steps and that part was applied. It survives the fresh
  // preview that follows a stale plan, and goes with the next apply or a cancel.
  const applied = shallowRef<{ partial: boolean; restore: unknown[] } | null>(null)
  function captureApplied(cause: unknown) {
    const data = (cause as { data?: { data?: { partial?: unknown; restore?: unknown } } })?.data?.data
    const restore = Array.isArray(data?.restore) ? data.restore : []
    applied.value = data?.partial === true || restore.length ? { partial: data?.partial === true, restore } : null
  }
  const context = shallowRef<ActionPreview | null>(null)
  const currentIntent = shallowRef<ActionIntent | null>(null)
  const progress = shallowRef<'applying' | 'verifying' | 'done'>('applying')
  const workspaceFailure = shallowRef<ReturnType<typeof workspaceErrorDetail> | null>(null)
  const workspaceBlocked = computed(() => !!workspaceError?.())

  function blockIfWorkspaceUnavailable() {
    const cause = workspaceError?.()
    if (!cause) return false
    if (phase.value !== 'executing') {
      cancel()
      workspaceFailure.value = workspaceErrorDetail(cause)
      phase.value = 'failed'
    }
    return true
  }

  // Only the newest preview may write state; cancel() also bumps it so a late response cannot revive a closed dialog.
  let latestPreview = 0

  async function preview(intent: ActionIntent) {
    if (blockIfWorkspaceUnavailable()) return
    if (intent.kind === 'ingest') intent = { ...intent }
    const current = ++latestPreview
    currentIntent.value = intent
    plan.value = null
    context.value = null
    receipt.value = null
    error.value = ''
    workspaceFailure.value = null
    stale.value = null
    outcomeUnknown.value = false
    rejectedItems.value = null
    conflicts.value = null
    phase.value = 'previewing'
    try {
      const result = await $fetch<ActionPreview>('/api/actions/preview', { method: 'POST', ...(intent.kind === 'activateBatch' ? { headers: { [ACTION_INTENT_HEADER]: intent.kind } } : {}), body: { intent } })
      if (current !== latestPreview) return
      if ((!result.plan_ref && !(intent.kind === 'updateAll' && result.update?.total === 0 && result.blocked)) || !Array.isArray(result.plan)) throw new Error('No verifiable plan returned')
      plan.value = result
      context.value = result
      phase.value = 'ready'
      return true
    } catch (cause) {
      if (current !== latestPreview) return
      captureRejectedItems(cause)
      stale.value = staleActionDetail(cause)
      error.value = actionError(cause)
      conflicts.value = actionConflicts(cause) || null
      feedback.failure('Review action', cause)
      phase.value = 'failed'
    }
  }

  async function execute() {
    if (phase.value !== 'ready' || !plan.value || plan.value.blocked) return
    if (blockIfWorkspaceUnavailable()) return
    const confirmed = { ...plan.value, intent: currentIntent.value! }
    applied.value = null
    phase.value = 'executing'
    progress.value = 'applying'
    activity.value++
    try {
      const headers: Record<string, string> = { ...sessionHeaders() }
      if (confirmed.intent.kind === 'activateBatch') headers[ACTION_INTENT_HEADER] = confirmed.intent.kind
      let result = await $fetch<ActionReceipt>('/api/actions/execute', {
        method: 'POST',
        ...(Object.keys(headers).length ? { headers } : {}),
        body: { intent: confirmed.intent, plan_ref: confirmed.plan_ref }
      })
      while (confirmed.intent.kind === 'activateBatch' && result.data?.pending === true) {
        const id = result.data.run_id
        await new Promise(resolve => setTimeout(resolve, 500))
        result = await $fetch<ActionReceipt>('/api/actions/activation-status', { query: { id } })
      }
      if (confirmed.intent.kind === 'adoptSelected') {
        const data = result?.data
        const count = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0
        const notRun = Array.isArray(data?.items) ? data.items.filter(item => item?.status === 'skipped' && item?.error?.code === 'not-run').length : 0
        if (!Array.isArray(result?.actions) || !Array.isArray(result?.errors) || !Array.isArray(result?.warnings) || !data
          || data.selected !== confirmed.intent.sourceIds.length || !count(data.adopted) || !count(data.deferred)
          || data.adopted > confirmed.intent.sourceIds.length
          || !result.errors.length && data.adopted + (data.cancelled === true ? notRun : 0) !== data.selected
          || data.cancelled === true && !notRun
          || data.adopted !== result.actions.filter((row: any) => row?.type === 'adopt').length) throw new Error('The add operation returned incomplete results')
      }
      receipt.value = result
      plan.value = null
      progress.value = 'verifying'
      if (!actionSummary([result], confirmed.intent.kind)) {
        if (result.errors.length) feedback.failure('Apply changes', new Error(result.errors.map(item => (item as { message?: string }).message || 'Change incomplete').join('; ')))
        else feedback.success(confirmed.intent.kind === 'adoptSelected' ? 'Skills added' : 'Changes applied', confirmed.intent.kind === 'adoptSelected' ? `${result.data?.adopted || 0} Skills added to your workspace.` : '')
      }
      phase.value = 'finished'
      try { await onSuccess?.() }
      catch (cause) { feedback.failure('Refresh results', cause); error.value = `The results are ready. The Skills list could not refresh: ${actionError(cause)}. Refresh the Skills list to check your changes.` }
      finally { progress.value = 'done' }
    } catch (cause) {
      plan.value = null // a rejected or lost execution can never be retried with the old reference
      const message = actionError(cause)
      captureApplied(cause)
      if (confirmed.intent.kind === 'adoptSelected') {
        const status = (cause as { statusCode?: number; status?: number; response?: { status?: number } })
        const code = status?.statusCode || status?.status || status?.response?.status
        stale.value = staleActionDetail(cause)
        outcomeUnknown.value = workspaceErrorDetail(cause).code !== 'workspace-busy' && (!code || code >= 500)
        error.value = outcomeUnknown.value
          ? 'Outcome unknown. Pitbox could not confirm which Skills were added. Refresh the Skills list and check which Skills are in Inbox before starting a new review.'
          : message
        feedback.failure('Adoption needs attention', outcomeUnknown.value ? new Error(error.value) : cause)
        phase.value = 'failed'
        return
      }
      if (/plan changed|source changed|Skill changed meanwhile|revision changed|preview again|new preview|review again|\(plan-stale\)$/i.test(message)) {
        const refreshed = await preview(confirmed.intent)
        error.value = refreshed
          ? `${message} The preview has been refreshed.`
          : `${message} A new preview could not be loaded. ${error.value}`
        return
      }
      captureRejectedItems(cause)
      error.value = message
      conflicts.value = actionConflicts(cause) || null
      feedback.failure('Apply changes', cause)
      phase.value = 'failed'
    }
  }

  function reviseImport(intent: Extract<ActionIntent, { kind: 'ingest' }>) {
    if (phase.value === 'executing') return
    latestPreview++
    currentIntent.value = { ...intent }
    plan.value = null
    context.value = null
    receipt.value = null
    phase.value = 'editing'
  }

  function cancel() {
    if (phase.value === 'executing') return
    latestPreview++
    currentIntent.value = null
    plan.value = null
    context.value = null
    receipt.value = null
    error.value = ''
    workspaceFailure.value = null
    stale.value = null
    outcomeUnknown.value = false
    rejectedItems.value = null
    conflicts.value = null
    applied.value = null
    phase.value = 'idle'
  }
  return { phase, plan, receipt, error, stale, outcomeUnknown, rejectedItems, conflicts, applied, context, currentIntent, progress,
    workspaceFailure, workspaceBlocked, blockIfWorkspaceUnavailable, preview, execute, reviseImport, cancel }
}
