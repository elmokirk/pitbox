import { isSkillName } from '#shared/constants'
import { audit, localOnly } from '../utils/pitbox'
export default defineEventHandler(async event => {
  localOnly(event)
  const query = getQuery(event)
  if (query.name !== undefined && !isSkillName(query.name)) throw createError({ statusCode: 400, statusMessage: 'Invalid Skill name' })
  return audit(query.refresh === '1', query.name as string | undefined)
})
