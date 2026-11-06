import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
const api = vi.hoisted(() => ({ localOnly: vi.fn(), auditSnapshotInvalidated: () => false, runSkillctl: vi.fn(), PATHS: { harnessAudit: () => '' } }))
vi.mock('../../server/utils/pitbox', () => api)
let root: string
const snapshot = (generated = new Date().toISOString()) => ({ generated, started: generated, machine: 'private-machine', install_targets: [{ id: 'pi', label: 'Pi', destination: '/fixture/pi/skills', available: true, visible_to: ['pi'], config_dir: '/fixture/pi' }], skills: Array.from({ length: 200 }, (_, i) => ({ name: 'skill-' + i, registry: { lifecycle: 'active', targets: ['pi'], path: 'skills/active/demo' }, targets: { pi: { kind: 'copy', drift: { kind: 'content' } } } })) })
beforeAll(async () => { root = realpathSync.native(await mkdtemp(path.join(tmpdir(), 'pitbox-manage-'))); api.PATHS.harnessAudit = () => path.join(root, 'harness-audit.json') })
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })
afterAll(async () => { await rm(root, { recursive: true, force: true }) })
async function handler(query = {}) {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getQuery', () => query)
  vi.stubGlobal('createError', (details: any) => Object.assign(new Error(details.statusMessage), details))
  return (await import('../../server/api/manage-state.get')).default({} as any)
}
it('serves two selected Skills from a fresh 200-Skill snapshot without scanning any folders', async () => {
  await writeFile(api.PATHS.harnessAudit(), JSON.stringify(snapshot()))
  const start = performance.now()
  const result = await handler({ names: 'skill-0,skill-199' })
  process.stdout.write('Manage 2 of 200 Skills, fresh snapshot: ' + (performance.now() - start).toFixed(1) + ' ms\n')
  expect(result.skills.map((row: any) => row.name)).toEqual(['skill-0', 'skill-199'])
  expect(result.skills[0].registry.targets).toEqual(['pi'])
  expect(api.runSkillctl).not.toHaveBeenCalled()
  expect(JSON.stringify(result)).not.toMatch(/private-machine|config_dir|skills\/active/)
})
it.each(['stale', 'missing', 'corrupt', 'refresh'])('runs a current audit for %s snapshots', async mode => {
  if (mode === 'missing') await rm(api.PATHS.harnessAudit(), { force: true })
  else await writeFile(api.PATHS.harnessAudit(), mode === 'corrupt' ? '{broken' : JSON.stringify(snapshot(mode === 'stale' ? '2020-01-01' : undefined)))
  api.runSkillctl.mockResolvedValue({ data: snapshot() })
  const result = await handler({ names: 'skill-0,skill-199', ...(mode === 'refresh' ? { refresh: '1' } : {}) })
  expect(api.localOnly).toHaveBeenCalledBefore(api.runSkillctl)
  expect(api.runSkillctl).toHaveBeenCalledWith(['harness', 'audit', '--json'])
  expect(result.skills).toHaveLength(2)
})
it('rejects invalid selection and remote access before loading state', async () => {
  await expect(handler({ names: '../outside' })).rejects.toMatchObject({ statusCode: 400 })
  api.localOnly.mockImplementationOnce(() => { throw new Error('Forbidden') })
  await expect(handler()).rejects.toThrow('Forbidden')
  expect(api.runSkillctl).not.toHaveBeenCalled()
})
it('accepts large bounded snapshots and regenerates ones over the display limit', async () => {
  await writeFile(api.PATHS.harnessAudit(), JSON.stringify({ ...snapshot(), notes: 'x'.repeat(1024 * 1024) }))
  expect((await handler({ names: 'skill-0' })).skills).toHaveLength(1)
  expect(api.runSkillctl).not.toHaveBeenCalled()
  await writeFile(api.PATHS.harnessAudit(), JSON.stringify({ ...snapshot(), notes: 'x'.repeat(4 * 1024 * 1024) }))
  api.runSkillctl.mockResolvedValue({ data: snapshot() })
  expect((await handler({ names: 'skill-0' })).skills).toHaveLength(1)
  expect(api.runSkillctl).toHaveBeenCalledTimes(1)
})

it.each([undefined, 'invalid', '2999-01-01'])('regenerates snapshots with an untrusted audit start: %s', async started => {
  await writeFile(api.PATHS.harnessAudit(), JSON.stringify({ ...snapshot(), started }))
  api.runSkillctl.mockResolvedValue({ data: snapshot() })
  await handler({ names: 'skill-0' })
  expect(api.runSkillctl).toHaveBeenCalledTimes(1)
})
