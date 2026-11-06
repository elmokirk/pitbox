import { localOnly, runSkillctl } from '../utils/pitbox'

export default defineEventHandler(async event => {
  localOnly(event)
  const { data, warnings } = await runSkillctl(['duplicate-audit', '--json'])
  if (!data || !Array.isArray(data.exact) || !Array.isArray(data.shared_sources) || !Number.isSafeInteger(data.scanned)) throw createError({ statusCode: 502, statusMessage: 'Invalid duplicate audit response' })
  return { exact: data.exact, shared_sources: data.shared_sources, scanned: data.scanned, warnings }
})
