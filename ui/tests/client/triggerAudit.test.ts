import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { localOnly, runSkillctl } = vi.hoisted(() => ({ localOnly: vi.fn(), runSkillctl: vi.fn() }))
vi.mock('../../server/utils/pitbox', () => ({ localOnly, runSkillctl }))

let handler: (event: unknown) => Promise<any>
const event = { node: { req: {} } }
const conflict = { a: 'sample-one', b: 'sample-two', score: 0.42, sharedTokens: ['sample'] }

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (fn: typeof handler) => fn)
  vi.stubGlobal('createError', ({ statusCode, statusMessage }: { statusCode: number; statusMessage: string }) => Object.assign(new Error(statusMessage), { statusCode }))
  handler = (await import('../../server/api/trigger-audit.get')).default
})
beforeEach(() => {
  vi.clearAllMocks()
  runSkillctl.mockResolvedValue({ data: { summary: { scanned: 120 }, conflicts: [conflict] } })
})

describe('trigger audit local read', () => {
  it('calls the fixed all-scope CLI and exposes only capped pair hints', async () => {
    const result = await handler(event)
    expect(localOnly).toHaveBeenCalledWith(event)
    expect(runSkillctl).toHaveBeenCalledWith(['trigger-audit', 'all', '--top', '50', '--json'])
    expect(result).toEqual({ scope: { lifecycle: 'all', scanned: 120, top: 50 }, conflicts: [conflict] })

    runSkillctl.mockResolvedValue({ data: { summary: { scanned: 120 }, conflicts: Array.from({ length: 70 }, () => conflict), suggestions: [{ private: 'unrelated' }] } })
    expect((await handler(event)).conflicts).toHaveLength(50)
  })

  it('fails closed on malformed score, tokens or summary instead of presenting a clean result', async () => {
    for (const data of [
      { summary: { scanned: 2 }, conflicts: [{ ...conflict, score: 'high' }] },
      { summary: { scanned: 2 }, conflicts: [{ ...conflict, sharedTokens: [12] }] },
      { summary: {}, conflicts: [] }
    ]) {
      runSkillctl.mockResolvedValue({ data })
      await expect(handler(event)).rejects.toMatchObject({ statusCode: 502 })
    }
  })

  it('does not run the CLI when the local-only guard rejects a request', async () => {
    localOnly.mockImplementationOnce(() => { throw new Error('Local access only') })
    await expect(handler(event)).rejects.toThrow('Local access only')
    expect(runSkillctl).not.toHaveBeenCalled()
  })
})
