import { localOnly, queryValue, runSkillctl } from '../../utils/pitbox'
export default defineEventHandler(async event => {
  localOnly(event)
  const name = queryValue(getQuery(event).name, 'pack name')
  const { data } = await runSkillctl(['pack', 'show', name, '--json'])
  if (!data?.pack || data.pack.name !== name || typeof data.revision !== 'string') throw createError({ statusCode: 502, statusMessage: 'Invalid pack detail' })
  return { pack: data.pack, revision: data.revision, ...(data.operation_running ? { operation_running: true, current_operation: data.current_operation } : {}) }
})
