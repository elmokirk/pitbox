import { localOnly, readCopyDiff } from '../utils/pitbox'
export default defineEventHandler(async event => {
  localOnly(event)
  return await readCopyDiff(getQuery(event))
})
