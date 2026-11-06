import { localOnly, queryValue, runSkillctl, scanForView } from '../../utils/pitbox'
export default defineEventHandler(async event => {
  localOnly(event)
  const id = queryValue(getQuery(event).id, 'request ID', v => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,127}$/.test(v))
  const { data } = await runSkillctl(['requests', 'show', id, '--json'])
  if (!data?.request || data.request.id !== id) throw createError({ statusCode: 502, statusMessage: 'Invalid request detail' })
  const proposal = data.request.kind === 'propose_skill' || data.request.action === 'propose'
  const changes = proposal ? await runSkillctl(['requests', 'show', id, '--diff', '--json']) : null
  let scan
  if (data.request.status === 'pending') {
    try {
      const preview = await runSkillctl(['requests', 'approve', id, '--require-plan', '--json'], 60000, true)
      scan = scanForView((preview.plan.find((entry: any) => entry.scan) as any)?.scan)
    } catch { scan = { error: 'Approval scan unavailable or blocked. Review the approval plan before confirming.' } }
  }
  return { request: data.request, diff: changes?.data?.diff, scan }
})
