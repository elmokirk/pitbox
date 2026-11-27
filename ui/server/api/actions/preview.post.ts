import { stagedInstallPreview } from '../../utils/stagedInstall'
import { installTargets } from '../../../../scripts/lib/harness-paths.mjs'
import { WORKSPACE } from '../../utils/pitbox'
import { PLAN_REF_RE } from '#shared/constants'
import { actionArgs, localOnly, orderedWorkspaceOperation, readIntentBody, runSkillctl, registry, skillScan, previousTargets } from '../../utils/pitbox'
import { requesterLabel } from '#shared/requestFeedback'
import { runAction } from '../../utils/editAction'
import { scanForView } from '../../utils/pitbox'
import { importConflicts } from '#shared/importConflicts'
import { adoptionPreview } from '../../utils/adoption'
export default defineEventHandler(async event => {
  localOnly(event, true, 2 * 1024 * 1024)
  const body = await readIntentBody(event, false)
  const { intent, args, legacy } = await actionArgs(body.intent)
  if (intent.kind === 'adoptSelected') {
    const result = await runSkillctl([...args, '--require-plan', '--json'], 120000, true)
    return { ...adoptionPreview(result, intent.acceptFindings), intent }
  }
  if (intent.kind === 'updateAll') {
    const result = await runSkillctl([...args, '--check', '--json'], 300000, true)
    const empty = result.ok && !result.plan.length && result.data?.note === 'no external GitHub skills found'
    const planRef = result.data?.plan_ref
    if (!empty && (typeof planRef !== 'string' || !PLAN_REF_RE.test(planRef))) throw createError({ statusCode: 502, statusMessage: 'CLI returned no verifiable plan' })
    const plan = result.plan.map(entry => { const row = entry as Record<string, unknown>; return { ...row, scan: scanForView(row.scan) } })
    const blocked = empty || result.errors.some(error => (error as { code?: string } | null)?.code === 'scan-high') ||
      plan.some(row => row.scan && 'summary' in row.scan && row.scan.summary.high > 0)
    return { intent, plan, warnings: result.warnings, items: result.data?.items, plan_ref: empty ? '' : planRef, blocked,
      update: { total: empty ? 0 : result.data?.total, checked: empty ? 0 : result.data?.checked, repos: result.data?.repos || [], errors: result.errors } }
  }
  if (intent.kind === 'manageInstall' && intent.activateFirst) return stagedInstallPreview(WORKSPACE, intent, installTargets())
  const run = () => runAction(body.intent, [...(legacy ? ['--require-plan'] : []), '--json'], 120000)
  const { result } = await (intent.kind === 'activateBatch' ? orderedWorkspaceOperation(run) : run())
  if (intent.kind === 'edit' || intent.kind === 'editDescription') result.plan = result.plan.map(entry => {
    const row = entry as Record<string, unknown>
    return { ...row, scan: scanForView(row.scan) }
  })
  const planRef = result.data?.plan_ref
  if (typeof planRef !== 'string' || !PLAN_REF_RE.test(planRef) || !Array.isArray(result.plan)) throw createError({ statusCode: 502, statusMessage: 'CLI returned no verifiable plan' })
  const skill = intent.kind === 'activate' ? (await registry()).skills.find(skill => skill.name === intent.name) : undefined
  const scan = intent.kind === 'activate' ? skill ? await skillScan(skill) : { error: 'Skill source unavailable' } : undefined
  const previous = intent.kind === 'activate' ? await previousTargets(intent.name) : undefined
  if (intent.kind === 'requestDecision') {
    // The CLI plan names only the request id; the confirm step must say what is decided and for whom.
    const { data } = await runSkillctl(['requests', 'show', intent.id, '--json'])
    const request = data?.request
    result.plan = result.plan.map(entry => ({ ...(entry as Record<string, unknown>), decision: intent.decision, skill: request?.skill, action: request?.action, requested_by: requesterLabel(request?.requested_by) }))
  }
  if (intent.kind === 'edit' || intent.kind === 'editDescription') return { plan: result.plan, warnings: result.warnings, plan_ref: planRef, intent, blocked: !result.ok }
  // This local view must show the actual destination and shared paths before approval.
  return { ...(intent.kind === 'ingest' ? { conflicts: importConflicts(result.data?.conflicts) } : {}), ...(intent.kind === 'adoptAll' ? { adoption: { adoptable: result.data?.adoptable || 0, skipped: result.data?.skipped || [], remaining: result.data?.remaining || 0 } } : {}), ...(previous ? { previous_targets: previous } : {}), ...(scan ? { scan } : {}), plan: result.plan, warnings: result.warnings, items: result.data?.items, plan_ref: planRef, intent, requested_mode: result.data?.requested_mode, invocation: result.data?.invocation }
})
