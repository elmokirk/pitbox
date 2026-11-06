import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, stat, utimes, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

let root: string
const previousRoot = process.env.PITBOX_ROOT
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'projection-freshness-'))
  await mkdir(path.join(root, 'registry'))
  await writeFile(path.join(root, 'registry/skills.yaml'), `product: pitbox
skills: []
`)
  process.env.PITBOX_ROOT = root
  vi.resetModules()
  vi.stubGlobal('createError', ({ statusMessage }: { statusMessage: string }) => new Error(statusMessage))
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getRequestHeader', (_event: unknown, key: string) => key === 'host' ? 'localhost:4370' : undefined)
  vi.stubGlobal('getQuery', () => ({}))
})
afterEach(async () => {
  if (previousRoot === undefined) delete process.env.PITBOX_ROOT
  else process.env.PITBOX_ROOT = previousRoot
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

it.each(['mtime', 'size'] as const)('serves external projection changes through /api/registry without refresh (%s)', async change => {
  const file = path.join(root, 'registry/install-status.json')
  const generated = new Date(Date.now() - 600_000).toISOString()
  const projection = (name: string) => JSON.stringify({ generated, skills: [{ name, author: 'Example', description: 'Example skill' }] })
  await writeFile(file, projection('alpha'))
  const timestamp = new Date(Date.now() - 1000)
  await utimes(file, timestamp, timestamp)
  const read = (await import('../../server/api/registry.get')).default
  const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
  expect(await read(event)).toMatchObject({ stale: true, skills: [{ name: 'alpha' }] })
  const before = await stat(file)
  const name = change === 'mtime' ? 'bravo' : 'longer-name'
  await writeFile(file, projection(name))
  await utimes(file, before.atime, change === 'mtime' ? new Date(before.mtimeMs + 5000) : before.mtime)
  const after = await stat(file)
  if (change === 'mtime') expect(after.size).toBe(before.size)
  else expect(after.mtimeMs).toBe(before.mtimeMs)
  expect(await read(event)).toMatchObject({ stale: true, skills: [{ name }] })
  expect(await read(event)).toMatchObject({ skills: [{ name }] })
})

it('reloads an externally changed audit projection without a CLI refresh', async () => {
  const file = path.join(root, 'registry/harness-audit.json')
  const projection = (name: string) => JSON.stringify({ generated: new Date().toISOString(), skills: [{ name, targets: {}, realpaths: [] }] })
  await writeFile(file, projection('alpha'))
  const { audit } = await import('../../server/utils/pitbox')
  expect((await audit()).skills[0].name).toBe('alpha')
  await writeFile(file, projection('external-skill'))
  expect((await audit()).skills[0].name).toBe('external-skill')
})
