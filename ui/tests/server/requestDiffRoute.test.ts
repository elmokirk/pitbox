import { afterEach, expect, it, vi } from 'vitest'
const cli = vi.hoisted(() => vi.fn())
vi.mock('../../server/utils/pitbox', () => ({ localOnly: vi.fn(), queryValue: (v: unknown) => v, runSkillctl: cli, scanForView: (v: unknown) => v }))
afterEach(() => vi.unstubAllGlobals())
it('loads diff only for proposals and preserves blocked preview scan findings', async () => {
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn); vi.stubGlobal('getQuery', () => ({ id: 'prop-demo' }))
  const scan = { summary: { high: 1, medium: 0, low: 0 }, findings: [{ severity: 'high', rule: 'shell-pipe', file: 'SKILL.md', line: 1, message: 'Review command' }] }
  cli.mockImplementation(async (args: string[]) => args.includes('--diff') ? { data: { diff: { files: [] } } } : args[1] === 'show' ? { data: { request: { id: 'prop-demo', action: 'propose', skill: 'demo', status: 'pending' } } } : { ok: false, plan: [{ scan }] })
  const handler = (await import('../../server/api/requests/detail.get')).default
  const result = await handler({} as any)
  expect(result).toMatchObject({ diff: { files: [] }, scan })
  expect(cli.mock.calls.some(([args]) => args.includes('--diff'))).toBe(true)
})
