import { localOnly } from '../../utils/pitbox'
import { adoptionCompare } from '../../utils/adoption'
export default defineEventHandler(async event => {
  localOnly(event)
  const controller = new AbortController()
  const abort = () => controller.abort()
  event.node.res?.once('close', abort)
  event.node.req.once?.('aborted', abort)
  try { return await adoptionCompare(getQuery(event), controller.signal) }
  finally {
    event.node.res?.removeListener('close', abort)
    event.node.req.removeListener?.('aborted', abort)
  }
})
