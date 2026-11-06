import { localOnly, queryValue, runSkillctl } from '../utils/pitbox'

export default defineEventHandler(async event => {
  localOnly(event)
  const name = queryValue(getQuery(event).name, 'skill name')
  const { data, warnings } = await runSkillctl(['skill-files', name, '--json'], 15000)
  if (!data || data.name !== name || !Array.isArray(data.files) || typeof data.truncated !== 'boolean') throw createError({ statusCode: 502, statusMessage: 'Invalid skill files response' })
  return { ...data, warnings }
})
