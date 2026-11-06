import { useFeedback } from './useFeedback'
import { actionError } from '#shared/actionError'
export { actionError } from '#shared/actionError'
import type { ActionIntent, ActionPhase, ActionPreview, ActionReceipt } from '#shared/types/pitbox'

export function useActionPlan(onSuccess?: () => Promise<void> | void) {
  const feedback = useFeedback()
  const phase = shallowRef<ActionPhase>('idle')
  const plan = shallowRef<ActionPreview | null>(null)
  const receipt = shallowRef<ActionReceipt | null>(null)
  const error = shallowRef('')
  const context = shallowRef<ActionPreview | null>(null)
  const currentIntent = shallowRef<ActionIntent | null>(null)
  const progress = shallowRef<'applying' | 'verifying' | 'done'>('applying')

  // Only the newest preview may write state; cancel() also bumps it so a late response cannot revive a closed dialog.
  let latestPreview = 0

  async function preview(intent: ActionIntent) {
    const current = ++latestPreview
    currentIntent.value = intent
    plan.value = null
    context.value = null
    receipt.value = null
    error.value = ''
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
      receipt.value = await $fetch<ActionReceipt>('/api/actions/execute', {
        method: 'POST', body: { intent: confirmed.intent, plan_ref: confirmed.plan_ref }
      })
      plan.value = null
      progress.value = 'verifying'
      if (receipt.value.errors.length) feedback.failure('Apply changes', new Error(receipt.value.errors.map(item => (item as { message?: string }).message || 'Change incomplete').join('; ')))
      else feedback.success('Changes applied', 'The confirmed change returned a receipt.')
      phase.value = 'finished'
      try { await onSuccess?.() }
      catch (cause) { feedback.failure('Refresh results', cause); error.value = `Action returned a receipt, but the view could not refresh: ${actionError(cause)}. Refresh to inspect current state.` }
      finally { progress.value = 'done' }
    } catch (cause) {
      plan.value = null // a rejected or lost execution can never be retried with the old reference
      const message = actionError(cause)
      if (/plan changed|source changed|Skill changed meanwhile|revision changed|preview again|review again/i.test(message)) {
        const refreshed = await preview(confirmed.intent)
        error.value = refreshed
          ? 'The Skill changed after your preview. The preview was refreshed; review it before applying again.'
          : `The Skill changed after your preview. A new preview could not be loaded: ${error.value}`
        return
      }
      error.value = message
      feedback.failure('Apply changes', cause)
      phase.value = 'failed'
    }
  }

  function cancel() {
    if (phase.value === 'executing') return
    latestPreview++
    currentIntent.value = null
    plan.value = null
    context.value = null
    receipt.value = null
    error.value = ''
    phase.value = 'idle'
  }
  return { phase, plan, receipt, error, context, currentIntent, progress, preview, execute, cancel }
}
