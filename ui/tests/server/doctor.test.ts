import { afterEach, expect, it, vi } from 'vitest'
const api = vi.hoisted(() => ({ localOnly: vi.fn(), runSkillctl: vi.fn() }))
vi.mock('../../server/utils/pitbox', () => api)
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

it('returns read-only doctor checks, counts and generation time after local access validation', async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  const checks = ['pass', 'info', 'warn', 'fail'].map(status => ({ id: status, status, message: `${status} check`, hint: 'Next step', private: 'omitted' }))
  api.runSkillctl.mockResolvedValue({ ok: false, data: { checks } })
  const handler = (await import('../../server/api/doctor.get')).default
  const result = await handler({} as any)
  expect(api.localOnly).toHaveBeenCalledBefore(api.runSkillctl)
  expect(api.runSkillctl).toHaveBeenCalledWith(['doctor', '--verbose', '--json'], 30000)
  expect(result).toEqual({ checks: checks.map(({ private: _, ...check }) => check), counts: { pass: 1, info: 1, warn: 1, fail: 1 }, generated: expect.any(String) })
  expect(Number.isNaN(Date.parse(result.generated))).toBe(false)
})

it('does not run doctor when local access is rejected', async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  api.localOnly.mockImplementationOnce(() => { throw new Error('Forbidden') })
  const handler = (await import('../../server/api/doctor.get')).default
  await expect(handler({} as any)).rejects.toThrow('Forbidden')
  expect(api.runSkillctl).not.toHaveBeenCalled()
})

it('exposes exact commands from doctor hints while leaving prose hints alone', async () => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  const hints = ['Run pitbox validate for details.', 'Repair registry/skills.yaml, then run pitbox registry build --yes.', 'Use a released package, or run npm run build in ui/.', 'Review the log, then use pitbox ops clear --yes if no longer needed.', 'Only in your private repository: git add -f registry/packs.yaml', 'Check folder permissions.']
  api.runSkillctl.mockResolvedValue({ data: { checks: hints.map((hint, index) => ({ id: String(index), status: 'warn', message: 'Check', hint })) } })
  const handler = (await import('../../server/api/doctor.get')).default
  const result = await handler({} as any)
  expect(result.checks.map((check: any) => check.command)).toEqual(['pitbox validate', 'pitbox registry build --yes', 'npm run build', 'pitbox ops clear --yes', 'git add -f registry/packs.yaml', undefined])
})
