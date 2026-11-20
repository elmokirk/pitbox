import { useFeedback } from './useFeedback'
import { actionError, actionConflicts } from '#shared/actionError'
import type { ImportConflicts } from '#shared/importConflicts'
export { actionError } from '#shared/actionError'
import type { ActionIntent, ActionPhase, ActionPreview, ActionReceipt } from '#shared/types/pitbox'

export function useActionPlan(onSuccess?: () => Promise<void> | void) {
  const feedback = useFeedback()
  const phase = shallowRef<ActionPhase>('idle')
  const plan = shallowRef<ActionPreview | null>(null)
  const receipt = shallowRef<ActionReceipt | null>(null)
  const error = shallowRef('')
  const conflicts = shallowRef<ImportConflicts | null>(null)
  const context = shallowRef<ActionPreview | null>(null)
  const currentIntent = shallowRef<ActionIntent | null>(null)
  const progress = shallowRef<'applying' | 'verifying' | 'done'>('applying')

  // Only the newest preview may write state; cancel() also bumps it so a late response cannot revive a closed dialog.
  let latestPreview = 0

  async function preview(intent: ActionIntent) {
    if (intent.kind === 'ingest') intent = { ...intent }
    const current = ++latestPreview
    currentIntent.value = intent
    plan.value = null
    context.value = null
    receipt.value = null
    error.value = ''
    conflicts.value = null
    phase.value = 'previewing'
    try {
      const result = await $fetch<ActionPreview>('/api/actions/preview', { method: 'POST', body: { intent } })
      if (current !== latestPreview) return
      if ((!result.plan_ref && !(intent.kind === 'updateAll' && result.update?.total === 0 && result.blocked)) || !Array.isArray(result.plan)) throw new Error('No verifiable plan returned')
      plan.value = result
      context.value = result
      phase.value = 'ready'
      return true
    } catch (cause) {
      if (current !== latestPreview) return
      error.value = actionError(cause)
      conflicts.value = actionConflicts(cause) || null
      feedback.failure('Review action', cause)
      phase.value = 'failed'
    }
  }

  async function execute() {
    if (phase.value !== 'ready' || !plan.value || plan.value.blocked) return
    const confirmed = plan.value
    phase.value = 'executing'
    progress.value = 'applying'
    try {
      const result = await $fetch<ActionReceipt>('/api/actions/execute', {
        method: 'POST', body: { intent: confirmed.intent, plan_ref: confirmed.plan_ref }
      })
      if (confirmed.intent.kind === 'adoptSelected') {
        const data = result?.data
        const count = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0
        if (!Array.isArray(result?.actions) || !Array.isArray(result?.errors) || !Array.isArray(result?.warnings) || !data
          || data.selected !== confirmed.intent.sourceIds.length || !count(data.adopted) || !count(data.deferred)
          || data.adopted > confirmed.intent.sourceIds.length || !result.errors.length && data.adopted !== data.selected
          || data.adopted !== result.actions.filter((row: any) => row?.type === 'adopt').length) throw new Error('Incomplete adoption receipt')
      }
      receipt.value = result
      plan.value = null
      progress.value = 'verifying'
      if (receipt.value.errors.length) feedback.failure('Apply changes', new Error(receipt.value.errors.map(item => (item as { message?: string }).message || 'Change incomplete').join('; ')))
      else feedback.success(confirmed.intent.kind === 'adoptSelected' ? 'Skills added' : 'Changes applied', confirmed.intent.kind === 'adoptSelected' ? `${result.data?.adopted || 0} Skills added to your workspace.` : 'The confirmed change returned a receipt.')
      phase.value = 'finished'
      try { await onSuccess?.() }
      catch (cause) { feedback.failure('Refresh results', cause); error.value = `Action returned a receipt, but the view could not refresh: ${actionError(cause)}. Refresh to inspect current state.` }
      finally { progress.value = 'done' }
    } catch (cause) {
      plan.value = null // a rejected or lost execution can never be retried with the old reference
      const message = actionError(cause)
      if (confirmed.intent.kind === 'adoptSelected') {
        const status = (cause as { statusCode?: number; status?: number; response?: { status?: number } })
        const code = status?.statusCode || status?.status || status?.response?.status
        error.value = !code || code >= 500
          ? 'Outcome unknown: no adoption receipt was received. Refresh inventory and inspect the current state before starting a new review. Do not retry automatically.'
          : message
        feedback.failure('Adoption needs attention', new Error(error.value))
        phase.value = 'failed'
        return
      }
      if (/plan changed|source changed|Skill changed meanwhile|revision changed|preview again|review again/i.test(message)) {
        const refreshed = await preview(confirmed.intent)
        error.value = refreshed
          ? 'The Skill changed after your preview. The preview was refreshed; review it before applying again.'
          : `The Skill changed after your preview. A new preview could not be loaded: ${error.value}`
        return
      }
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
    conflicts.value = null
    phase.value = 'idle'
  }
  return { phase, plan, receipt, error, conflicts, context, currentIntent, progress, preview, execute, reviseImport, cancel }
}
