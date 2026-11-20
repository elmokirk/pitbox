import { localOnly } from '../../utils/pitbox'
import { adoptionCatalog } from '../../utils/adoption'
export default defineEventHandler(async event => {
  localOnly(event)
  if (Object.keys(getQuery(event)).length) throw createError({ statusCode: 400, statusMessage: 'The adoption catalog accepts no query parameters' })
  const controller = new AbortController()
  const abort = () => controller.abort()
  event.node.res?.once('close', abort)
  event.node.req.once?.('aborted', abort)
  try { return await adoptionCatalog(controller.signal) }
  finally {
    event.node.res?.removeListener('close', abort)
    event.node.req.removeListener?.('aborted', abort)
  }
})
