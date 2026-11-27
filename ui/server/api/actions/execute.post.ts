import { stagedInstallPreview } from '../../utils/stagedInstall'
import { installTargets } from '../../../../scripts/lib/harness-paths.mjs'
import { WORKSPACE } from '../../utils/pitbox'
import { actionArgs, localOnly, orderedWorkspaceOperation, readIntentBody, refreshAfterAction, runSkillctl } from '../../utils/pitbox'
import { decisionNextStep, requesterLabel, requestFollowUp } from '#shared/requestFeedback'
import { runAction } from '../../utils/editAction'
export default defineEventHandler(async event => {
  localOnly(event, true, 2 * 1024 * 1024)
  const body = await readIntentBody(event, true)
  const { intent, args, legacy } = await actionArgs(body.intent)
  if (intent.kind === 'updateAll') {
    const result = await runSkillctl([...args, '--yes', '--expect', body.planRef, '--json'], 300000)
    refreshAfterAction(intent.kind)
    return { actions: result.actions, warnings: result.warnings, errors: result.errors, data: result.data }
  }
  if (intent.kind === 'manageInstall' && intent.activateFirst) {
    const approved = stagedInstallPreview(WORKSPACE, intent, installTargets())
    if (approved.plan_ref !== body.planRef) throw createError({ statusCode: 409, statusMessage: 'Installation plan changed; review again' })
    const fresh = await runSkillctl([...args, '--json'], 120000)
    if (fresh.errors.length || !fresh.data?.plan_ref || fresh.plan.some((entry: any) => entry.assessments?.some((row: any) => row.action === 'skip'))) throw createError({ statusCode: 409, statusMessage: 'Installation needs a fresh review' })
    if (stagedInstallPreview(WORKSPACE, intent, installTargets()).plan_ref !== body.planRef) throw createError({ statusCode: 409, statusMessage: 'Installation source changed; review again' })
    const result = await runSkillctl([...args, '--expect', fresh.data.plan_ref, '--yes', '--json'], 240000)
    refreshAfterAction(intent.kind)
    return { actions: result.actions, warnings: result.warnings, errors: result.errors, data: result.data }
  }
  const run = () => runAction(intent, [...(legacy ? ['--require-plan'] : []), '--expect', body.planRef, '--yes', '--json'], 240000)
  const { result } = await (intent.kind === 'activateBatch' ? orderedWorkspaceOperation(run) : run())
  // A verified CLI receipt must not wait for unrelated registry and audit rescans.
  refreshAfterAction(intent.kind)
  if (intent.kind === 'requestDecision' && result.data?.request) result.actions = result.actions.map(entry => ({ ...(entry as Record<string, unknown>), reason: `Requested by ${requesterLabel(result.data?.request?.requested_by)}. ${decisionNextStep(result.data?.request?.status, result.data?.request?.action)}` }))
  return { actions: result.actions, warnings: result.warnings, errors: result.errors, data: { ...result.data, ...(intent.kind === 'requestDecision' && result.data?.request ? { follow_up: requestFollowUp(result.data.request) } : {}) } }
})
