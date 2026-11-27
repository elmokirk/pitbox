import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtemp, mkdir, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp, createError, defineEventHandler, getRequestHeader, readMultipartFormData, toNodeListener } from 'h3'
import { $fetch } from 'ofetch'
import { actionError } from '../../shared/actionError'

let root: string, origin: string, server: Server
const previousRoot = process.env.PITBOX_ROOT
const original = new Uint8Array(Buffer.from('PK\x03\x04synthetic archive bytes'))
function form(name = 'demo.zip', bytes: BlobPart = original, type = 'application/zip') {
  const body = new FormData()
  body.append('file', new File([bytes], name, { type }), name)
  return body
}
const upload = (body: FormData, headers: Record<string, string> = {}) => $fetch<{ staged: string[] }>(`${origin}/api/ingest/upload`, {
  method: 'POST', body, headers: { origin, 'sec-fetch-site': 'same-origin', ...headers }, retry: 0
})

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'pitbox-upload-'))
  await mkdir(path.join(root, 'registry'))
  await mkdir(path.join(root, 'ingest/raw'), { recursive: true })
  await writeFile(path.join(root, 'registry/skills.yaml'), 'product: pitbox\nskills: []\n')
  process.env.PITBOX_ROOT = root
  for (const [name, value] of Object.entries({ createError, defineEventHandler, getRequestHeader, readMultipartFormData })) vi.stubGlobal(name, value)
  const handler = (await import('../../server/api/ingest/upload.post')).default
  server = createServer(toNodeListener(createApp().use('/api/ingest/upload', handler)))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as { port: number }
  origin = `http://127.0.0.1:${address.port}`
})
beforeEach(async () => {
  const staging = path.join(root, 'ingest/raw')
  for (const name of await readdir(staging)) await unlink(path.join(staging, name))
  await writeFile(path.join(staging, 'demo.zip'), original)
})
afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  if (previousRoot === undefined) delete process.env.PITBOX_ROOT
  else process.env.PITBOX_ROOT = previousRoot
  vi.unstubAllGlobals()
  if (root) await rm(root, { recursive: true, force: true })
})

describe('real FormData through the production upload route and guard', () => {
  it('lets fetch generate multipart headers and stages the exact bytes for a new filename', async () => {
    expect(await upload(form('new.zip'))).toEqual({ staged: ['new.zip'] })
    expect(new Uint8Array(await readFile(path.join(root, 'ingest/raw/new.zip')))).toEqual(original)
  })

  it('refuses an existing filename without overwriting it and explains the actual conflict', async () => {
    let failure: unknown
    try { await upload(form('demo.zip', 'different content')) } catch (error) { failure = error }
    expect(failure).toMatchObject({ statusCode: 409, data: { data: { code: 'duplicate-upload', source: 'demo.zip', message: 'demo.zip is already uploaded.', hint: 'Open Uploaded files to review it, or rename your upload.' } } })
    expect(new Uint8Array(await readFile(path.join(root, 'ingest/raw/demo.zip')))).toEqual(original)
    expect(actionError(failure)).toBe('demo.zip is already uploaded. Open Uploaded files to review it, or rename your upload. (duplicate-upload)')
  })

  it('accepts a different filename after the conflict without changing the existing file', async () => {
    expect(await upload(form('renamed.skill'))).toEqual({ staged: ['renamed.skill'] })
    expect(new Uint8Array(await readFile(path.join(root, 'ingest/raw/demo.zip')))).toEqual(original)
  })

  it.each([
    ['foreign Origin', { origin: 'http://foreign.example' }],
    ['cross-site request', { 'sec-fetch-site': 'cross-site' }]
  ])('keeps the %s refusal before staging', async (_label, headers) => {
    await expect(upload(form('blocked.zip'), headers)).rejects.toMatchObject({ statusCode: 403 })
    expect(await readdir(path.join(root, 'ingest/raw'))).not.toContain('blocked.zip')
  })

  it('rejects extra multipart fields and unsupported file types without staging them', async () => {
    const extra = form('extra.zip')
    extra.append('scope', 'untrusted')
    await expect(upload(extra)).rejects.toMatchObject({ statusCode: 400 })
    await expect(upload(form('wrong.zip', 'bytes', 'text/plain'))).rejects.toMatchObject({ statusCode: 400 })
    expect(await readdir(path.join(root, 'ingest/raw'))).toEqual(['demo.zip'])
  })
})
