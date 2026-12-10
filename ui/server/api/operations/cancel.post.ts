import { requestOperationCancel } from '../../../../scripts/lib/operations.mjs'
import { uiError } from '../../utils/uiError'
import { localOnly, WORKSPACE } from '../../utils/pitbox'

export default defineEventHandler(async event => {
  localOnly(event, true, 256)
  const { id } = await readBody(event) || {}
  if (!requestOperationCancel(WORKSPACE, id)) {
    throw uiError(409, 'operation-not-running', 'This operation is no longer running.', 'Open Operations to see its result.')
  }
  return { requested: true }
})
