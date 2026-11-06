import { afterEach, expect, it, vi } from 'vitest'
const cli = vi.hoisted(() => vi.fn())
vi.mock('../server/utils/pitbox', () => ({ localOnly: vi.fn(), readIntentBody: async () => ({ intent: { kind: 'requestDecision', id: 'req-demo', decision: 'approve' }, planRef: 'a'.repeat(64) }), actionArgs: async (intent: unknown) => ({ intent, args: ['requests', 'approve', 'req-demo'], legacy: true }), refreshAfterAction: vi.fn(), runSkillctl: cli }))
afterEach(() => vi.unstubAllGlobals())
it('keeps requester visible in confirmation and explains the next step in the receipt', async () => {
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  cli.mockImplementation(async (args: string[]) => args[1] === 'show' ? { data: { request: { id: 'req-demo', skill: 'demo', action: 'sync', requested_by: 'claude-code' } } } : { plan: [{ type: 'decision', detail: 'approve sync demo' }], actions: [{ type: 'decision', result: 'approved' }], warnings: [], errors: [], data: { plan_ref: 'a'.repeat(64), request: { id: 'req-demo', skill: 'demo', status: 'approved', requested_by: 'claude-code' } } })
  const preview = (await import('../server/api/actions/preview.post')).default
  expect((await preview({} as any)).plan[0]).toMatchObject({ decision: 'approve', skill: 'demo', action: 'sync', requested_by: 'Claude Code' })
  const execute = (await import('../server/api/actions/execute.post')).default
  const receipt = await execute({} as any)
  expect(JSON.stringify(receipt.actions)).toContain('Review and run the approved action manually')
  expect(receipt.warnings).toEqual([])
})
