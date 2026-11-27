import { promises as fs, constants } from 'node:fs'
import path from 'node:path'
import { MAX_UPLOAD, STAGED_NAME_RE } from '#shared/constants'
import { localOnly, stagingDir } from '../../utils/pitbox'
import { uiError } from '../../utils/uiError'

const ZIP_TYPES = ['application/zip', 'application/octet-stream', 'application/x-zip-compressed']

export default defineEventHandler(async event => {
  localOnly(event, true) // also enforces the Content-Length limit
  const parts = await readMultipartFormData(event)
  const part = parts?.[0]
  if (!part || parts?.length !== 1 || part.name !== 'file' || !part.filename || part.data.length > MAX_UPLOAD) throw createError({ statusCode: 400, statusMessage: 'Upload one file' })
  const filename = part.filename
  if (!STAGED_NAME_RE.test(filename) || part.type && !ZIP_TYPES.includes(part.type)) throw createError({ statusCode: 400, statusMessage: 'Expected ZIP or .skill file' })
  const target = path.join(await stagingDir(true), filename)
  let handle
  try { handle = await fs.open(target, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW || 0), 0o600) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    throw uiError(409, 'duplicate-upload', 'Duplicate upload. This file is already uploaded.',
      'Open Uploaded files to review it, or rename your upload.', undefined,
      { source: filename, message: filename + ' is already uploaded.' })
  }
  try { await handle.writeFile(part.data) }
  catch (error) { await fs.unlink(target).catch(() => {}); throw error }
  finally { await handle.close() }
  return { staged: [filename] }
})
