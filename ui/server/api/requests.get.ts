import { localOnly, runSkillctl, WORKSPACE } from '../utils/pitbox'
import { requestDecisions } from '../utils/requestDecisions'
export default defineEventHandler(async event => {
  localOnly(event)
  const { data } = await runSkillctl(['requests', 'list', '--json'])
  if (!data || !Array.isArray(data.pending)) throw createError({ statusCode: 502, statusMessage: 'Invalid request list' })
  return { pending: data.pending, decided: Array.isArray(data.decided) ? data.decided : requestDecisions(WORKSPACE) }
})
