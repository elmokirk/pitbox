import { localOnly, queryValue, runSkillctl } from '../utils/pitbox'

export default defineEventHandler(async event => {
  localOnly(event)
  const query = getQuery(event)
  const name = queryValue(query.name, 'skill name')
  // eslint-disable-next-line no-control-regex -- Control bytes are invalid at the file-query boundary.
  const file = queryValue(query.file, 'file path', value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !value.startsWith('--') && !/[\x00-\x1f\x7f]/.test(value))
  const { data } = await runSkillctl(['skill-file', name, '--file', file, '--json'], 15000)
  if (!data || data.name !== name || typeof data.path !== 'string' || !['markdown', 'text', 'image', 'unsupported'].includes(data.kind) || !Number.isSafeInteger(data.size)) throw createError({ statusCode: 502, statusMessage: 'Invalid skill file response' })
  return data
})
