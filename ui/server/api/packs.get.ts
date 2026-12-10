import { localOnly, runSkillctl } from '../utils/pitbox'
export default defineEventHandler(async event => {
  localOnly(event)
  const { data } = await runSkillctl(['pack', 'list', '--json'])
  if (!data || !Array.isArray(data.packs) || typeof data.revision !== 'string') throw createError({ statusCode: 502, statusMessage: 'Invalid pack list' })
  return { packs: data.packs, revision: data.revision, ...(data.operation_running ? { operation_running: true, current_operation: data.current_operation } : {}) }
})
