import { afterEach, expect, it, vi } from 'vitest'
const api = vi.hoisted(() => ({ localOnly: vi.fn(), auditForManage: vi.fn(), auditSnapshotInvalidated: vi.fn(() => false) }))
vi.mock('../../server/utils/pitbox', () => api)
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks() })
async function handler(query = {}) {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getQuery', () => query)
  vi.stubGlobal('createError', (details: any) => Object.assign(new Error(details.statusMessage), details))
  return (await import('../../server/api/manage-state.get')).default({} as any)
}
// Disk freshness, size limits and coalescing are tested through the real shared
// loader in snapshotCoordination; this route only selects and narrows its data.
it.each([false, true])('selects two of 200 Skills using the shared loader (refresh=%s)', async refresh => {
  api.auditForManage.mockResolvedValue({ machine: 'private-machine', install_targets: [{ id: 'pi', label: 'Pi', destination: '/fixture/pi/skills', available: true, visible_to: ['pi'], config_dir: '/fixture/pi' }], skills: Array.from({ length: 200 }, (_, i) => ({ name: 'skill-' + i, registry: { lifecycle: 'active', targets: ['pi'], path: 'skills/active/demo' }, targets: { pi: { kind: 'copy' } } })) })
  const result = await handler({ names: 'skill-0,skill-199', ...(refresh ? { refresh: '1' } : {}) })
  expect(api.localOnly).toHaveBeenCalledBefore(api.auditForManage)
  expect(api.auditForManage).toHaveBeenCalledExactlyOnceWith(refresh)
  expect(result.skills.map((row: any) => row.name)).toEqual(['skill-0', 'skill-199'])
  expect(result.skills[0].registry.targets).toEqual(['pi'])
  expect(JSON.stringify(result)).not.toMatch(/private-machine|config_dir|skills\/active/)
})
it('rejects invalid selection and remote access before loading state', async () => {
  await expect(handler({ names: '../outside' })).rejects.toMatchObject({ statusCode: 400 })
  api.localOnly.mockImplementationOnce(() => { throw new Error('Forbidden') })
  await expect(handler()).rejects.toThrow('Forbidden')
  expect(api.auditForManage).not.toHaveBeenCalled()
})
it('rejects an observation invalidated between loading and building the response', async () => {
  api.auditForManage.mockResolvedValue({ started: new Date().toISOString(), install_targets: [], skills: [] })
  api.auditSnapshotInvalidated.mockReturnValueOnce(true)
  await expect(handler()).rejects.toMatchObject({ statusCode: 503 })
})

it('excludes Off members and bundles blocked by them only when managing a Pack', async () => {
  api.auditForManage.mockResolvedValue({
    install_targets: [],
    skills: [
      { name: 'ready', registry: { lifecycle: 'active' } },
      { name: 'turned-off', registry: { lifecycle: 'active', enabled: false } },
      { name: 'bundle', registry: { lifecycle: 'active', blocked_by_off: 'turned-off' } },
    ],
  })
  const names = 'ready,turned-off,bundle'
  const pack = await handler({ names, pack: '1' })
  expect(pack.skills.map(row => row.name)).toEqual(['ready'])
  expect(pack.warnings).toEqual([
    { code: 'off-skill', skill: 'turned-off', message: 'turned-off is excluded because it is Off.', hint: 'Open turned-off and choose Turn on, then review the Pack again.' },
    { code: 'off-skill', skill: 'bundle', message: 'bundle is excluded because turned-off is Off.', hint: 'Open turned-off and choose Turn on, then review the Pack again.' },
  ])
  expect((await handler({ names })).skills.map(row => row.name)).toEqual(['ready', 'turned-off', 'bundle'])
  expect(await handler({ names: 'turned-off', pack: '1' })).toMatchObject({ skills: [], warnings: [expect.objectContaining({ skill: 'turned-off' })] })
})
