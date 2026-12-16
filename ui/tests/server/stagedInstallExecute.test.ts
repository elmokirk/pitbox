import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
const api = vi.hoisted(() => ({ actionArgs: vi.fn(), localOnly: vi.fn(), readIntentBody: vi.fn(), refreshAfterAction: vi.fn(), runSkillctl: vi.fn(), WORKSPACE: '/fixture' }))
const snapshot = vi.hoisted(() => vi.fn())
vi.mock('../../server/utils/pitbox', () => api)
vi.mock('../../server/utils/stagedInstall', () => ({ stagedInstallPreview: snapshot }))
vi.mock('../../../scripts/lib/harness-paths.mjs', () => ({ installTargets: () => [] }))
let run: typeof import('../../server/api/actions/execute.post').default
// A slow import must fail setup before any test can queue installer responses.
beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  run = (await import('../../server/api/actions/execute.post')).default
}, 5000)
afterAll(() => vi.unstubAllGlobals())
afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  // Clear unused once-responses as well as calls, then restore fixture defaults.
  vi.resetAllMocks()
  vi.stubGlobal('createError', (error: any) => new Error(error.statusMessage))
  vi.stubGlobal('getRequestHeader', () => undefined) // no session secret
  api.readIntentBody.mockResolvedValue({ planRef: 'approved' })
  api.actionArgs.mockResolvedValue({ intent: { kind: 'manageInstall', names: ['demo'], targets: ['pi'], activateFirst: true }, args: ['sync-all', '--skills', 'demo', '--target', 'pi'] })
  snapshot.mockReturnValue({ plan_ref: 'approved' })
})
it('checks source binding then uses the fresh native CLI reference for the installation', async () => {
  api.runSkillctl.mockResolvedValueOnce({ errors: [], plan: [], data: { plan_ref: 'native' } }).mockResolvedValueOnce({ actions: [], warnings: [], errors: [] })
  await run({} as any)
  expect(api.runSkillctl.mock.calls[1]![0]).toContain('native')
  expect(api.runSkillctl.mock.calls[1]![0]).toContain('--yes')
  expect(snapshot).toHaveBeenCalledTimes(2)
})
it('does not run an installer for a changed source or destination', async () => {
  snapshot.mockReturnValue({ plan_ref: 'changed' })
  await expect(run({} as any)).rejects.toThrow('changed')
  expect(api.runSkillctl).not.toHaveBeenCalled()
})
it('does not apply a newly conflicting plan or source changed during native preview', async () => {
  api.runSkillctl.mockResolvedValueOnce({ errors: [], plan: [{ assessments: [{ action: 'skip' }] }], data: { plan_ref: 'native' } })
  await expect(run({} as any)).rejects.toThrow('fresh review')
  expect(api.runSkillctl).toHaveBeenCalledTimes(1)
  api.runSkillctl.mockClear()
  api.runSkillctl.mockResolvedValueOnce({ errors: [], plan: [], data: { plan_ref: 'native' } })
  snapshot.mockReturnValueOnce({ plan_ref: 'approved' }).mockReturnValueOnce({ plan_ref: 'changed' })
  await expect(run({} as any)).rejects.toThrow('source changed')
  expect(api.runSkillctl).toHaveBeenCalledTimes(1)
})
