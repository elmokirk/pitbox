import { localOnly } from '../../utils/pitbox'
import { adoptionCatalog } from '../../utils/adoption'
export default defineEventHandler(async event => {
  localOnly(event)
  if (Object.keys(getQuery(event)).length) throw createError({ statusCode: 400, statusMessage: 'The adoption catalog accepts no query parameters' })
  return await adoptionCatalog()
})
