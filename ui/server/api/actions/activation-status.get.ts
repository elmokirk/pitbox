import { activationReceiptResult } from '../../../../scripts/lib/batch-receipt.mjs'
import { localOnly, WORKSPACE } from '../../utils/pitbox'
import { uiError } from '../../utils/uiError'

export default defineEventHandler(event => {
  localOnly(event)
  const { id } = getQuery(event)
  try { return activationReceiptResult(WORKSPACE, id) }
  catch (cause) {
    const code = (cause as { code?: string }).code
    const status = code === 'invalid-arguments' ? 400 : code === 'not-found' ? 404 : 422
    throw uiError(status, code === 'invalid-arguments' || code === 'not-found' ? code : 'unexpected-envelope',
      'Pitbox could not read this activation receipt.', 'Check the receipt ID or refresh Inbox to see the current Skill states.')
  }
})
