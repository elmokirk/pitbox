import { ACTION_SIZE_HINT } from '#shared/constants'
import { stagedInstallPreview } from '../../utils/stagedInstall'
import { installTargets } from '../../../../scripts/lib/harness-paths.mjs'
import { WORKSPACE } from '../../utils/pitbox'
import { actionArgs, localOnly, orderedWorkspaceOperation, readIntentBody, refreshAfterAction, runSkillctl } from '../../utils/pitbox'
import { decisionNextStep, requesterLabel } from '#shared/requestFeedback'
import { runAction } from '../../utils/editAction'
import { assertUiSession, hasUiSession } from '../../utils/uiConfirmation'
export default defineEventHandler(async event => {
  localOnly(event, true, 2 * 1024 * 1024, ACTION_SIZE_HINT)
  const body = await readIntentBody(event, true)
  const { intent, args, legacy } = await actionArgs(body.intent)
  assertUiSession(event, args)
  // A person confirmed this plan in the window pitbox ui opened: the CLI logs the apply as via ui.
  const ui = { ui: hasUiSession(event) }
  if (intent.kind === 'activateBatch') {
    let ready!: (id: string) => void
    let timer: ReturnType<typeof setTimeout> | undefined
    const pending = new Promise<{ data: { pending: true; run_id: string } }>(resolve => {
      ready = id => { timer = setTimeout(() => resolve({ data: { pending: true, run_id: id } }), 1000) }
    })
    const completed = orderedWorkspaceOperation(async () => {
      const { actions, warnings, errors, data } = await runSkillctl([...args, '--expect', body.planRef, '--yes', '--json'], 240000,
        false, undefined, ready, 'names' in intent ? intent.names : undefined, ui)
      refreshAfterAction(intent.kind)
      return { actions, warnings, errors, data }
    }).finally(() => clearTimeout(timer))
    const result = await Promise.race([completed, pending])
    if (result.data?.pending) setResponseStatus(event, 202)
    return result
  }
  if (intent.kind === 'updateAll') {
    const result = await runSkillctl([...args, '--yes', '--expect', body.planRef, '--json'], 300000,
      false, undefined, undefined, undefined, ui)
    refreshAfterAction(intent.kind)
    return { actions: result.actions, warnings: result.warnings, errors: result.errors, data: result.data }
  }
  if (intent.kind === 'manageInstall' && intent.activateFirst) {
    const approved = stagedInstallPreview(WORKSPACE, intent, installTargets())
    if (approved.plan_ref !== body.planRef) throw createError({ statusCode: 409, statusMessage: 'Installation plan changed; review again' })
    const fresh = await runSkillctl([...args, '--json'], 120000)
    if (fresh.errors.length || !fresh.data?.plan_ref || fresh.plan.some((entry: any) => entry.assessments?.some((row: any) => row.action === 'skip'))) throw createError({ statusCode: 409, statusMessage: 'Installation needs a fresh review' })
    if (stagedInstallPreview(WORKSPACE, intent, installTargets()).plan_ref !== body.planRef) throw createError({ statusCode: 409, statusMessage: 'Installation source changed; review again' })
    const result = await runSkillctl([...args, '--expect', fresh.data.plan_ref, '--yes', '--json'], 240000,
      false, undefined, undefined, undefined, ui)
    refreshAfterAction(intent.kind)
    return { actions: result.actions, warnings: result.warnings, errors: result.errors, data: result.data }
  }
  const suffix = [...(legacy ? ['--require-plan'] : []), '--expect', body.planRef, '--yes', '--json']
  const { result } = await runAction(intent, suffix, 240000, ui)
  // A verified CLI receipt must not wait for unrelated registry and audit rescans.
  refreshAfterAction(intent.kind)
  const request = intent.kind === 'requestDecision' ? result.data?.request : undefined
  if (request) {
    const items = Array.isArray(result.data?.items) ? result.data.items : undefined
    const installed = Array.isArray(request.installed) && items ? { done: request.installed.length, total: items.length } : undefined
    const next = decisionNextStep(request.status, request.action, request.completed, installed)
    const reason = `Requested by ${requesterLabel(request.requested_by)}. ${next}`
    result.actions = result.actions.map(entry => ({ ...(entry as Record<string, unknown>), reason }))
  }
  return { actions: result.actions, warnings: result.warnings, errors: result.errors, data: result.data }
})
