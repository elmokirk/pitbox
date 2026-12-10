import { readOperations } from '../../../scripts/lib/operations.mjs'
import { localOnly, WORKSPACE } from '../utils/pitbox'

export default defineEventHandler(event => {
  localOnly(event)
  return readOperations(WORKSPACE)
})
