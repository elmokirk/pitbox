import { localOnly } from '../../utils/pitbox'
import { adoptionCompare } from '../../utils/adoption'
export default defineEventHandler(async event => {
  localOnly(event)
  return await adoptionCompare(getQuery(event))
})
