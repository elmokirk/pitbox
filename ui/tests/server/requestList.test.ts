import { afterAll, beforeAll, afterEach, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const api = vi.hoisted(() => ({ WORKSPACE: '', localOnly: vi.fn(), runSkillctl: vi.fn() }))
vi.mock('../../server/utils/pitbox', () => api)
beforeAll(async () => {
  api.WORKSPACE = realpathSync.native(await mkdtemp(path.join(tmpdir(), 'pitbox-inbox-list-')))
  await mkdir(path.join(api.WORKSPACE, 'registry/_requests'), { recursive: true })
  const request = { id: 'req-approved', skill: 'demo', action: 'sync', status: 'approved', targets: ['pi'], decided_at: '2020-01-01T00:00:00Z', files: [{ content: 'private draft' }] }
  await writeFile(path.join(api.WORKSPACE, 'registry/_requests/req-approved.json'), JSON.stringify(request))
})
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })
afterAll(async () => { await rm(api.WORKSPACE, { recursive: true, force: true }) })

it('returns persisted approved summaries on every re-fetch without exposing draft files', async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  api.runSkillctl.mockResolvedValue({ data: { pending: [] } })
  const handler = (await import('../../server/api/requests.get')).default
  for (let reload = 0; reload < 2; reload++) {
    const result = await handler({} as any)
    expect(result.decided).toEqual([expect.objectContaining({ id: 'req-approved', status: 'approved', targets: ['pi'], decided_at: '2020-01-01T00:00:00Z' })])
    expect(JSON.stringify(result)).not.toContain('private draft')
    expect(result.pending).toEqual([])
  }
  expect(api.localOnly).toHaveBeenCalledBefore(api.runSkillctl)
})
it('rejects remote access before reading the queue', async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  api.localOnly.mockImplementationOnce(() => { throw new Error('Forbidden') })
  const handler = (await import('../../server/api/requests.get')).default
  await expect(handler({} as any)).rejects.toThrow('Forbidden')
  expect(api.runSkillctl).not.toHaveBeenCalled()
})

it('ignores corrupt, oversized and mismatched decision records', async () => {
  const dir = path.join(api.WORKSPACE, 'registry/_requests')
  await writeFile(path.join(dir, 'req-corrupt.json'), '{broken')
  await writeFile(path.join(dir, 'req-large.json'), 'x'.repeat(1024 * 1024 + 1))
  await writeFile(path.join(dir, 'req-mismatch.json'), JSON.stringify({ id: 'req-elsewhere', skill: 'demo', action: 'sync', status: 'approved' }))
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  api.runSkillctl.mockResolvedValue({ data: { pending: [] } })
  const handler = (await import('../../server/api/requests.get')).default
  expect((await handler({} as any)).decided.map(request => request.id)).toEqual(['req-approved'])
})

it('uses CLI-derived completed decisions without losing summaries', async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  api.runSkillctl.mockResolvedValue({ data: { pending: [], decided: [{ id: 'req-done', skill: 'demo', action: 'sync', status: 'approved', completed: true }] } })
  const result = await (await import('../../server/api/requests.get')).default({} as any)
  expect(result.decided).toEqual([expect.objectContaining({ id: 'req-done', completed: true })])
})
