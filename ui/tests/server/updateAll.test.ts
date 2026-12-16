import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const run = vi.hoisted(() => vi.fn())
vi.mock('../../server/utils/pitbox', async original => ({ ...await original<typeof import('../../server/utils/pitbox')>(), runSkillctl: run }))
import { actionArgs } from '../../server/utils/pitbox'
const ref = 'a'.repeat(64)
const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
let body: unknown
beforeEach(() => {
  run.mockReset()
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: '127.0.0.1:4370', origin: 'http://127.0.0.1:4370', 'content-type': 'application/json', 'content-length': '100' })[key as 'host'])
  vi.stubGlobal('readBody', async () => body)
})
afterEach(() => vi.unstubAllGlobals())
const envelope = (extra = {}) => ({ ok: true, plan: [{ target: 'demo', changed: true }], actions: [], warnings: [], errors: [], data: { plan_ref: ref, total: 2, checked: 1, repos: ['example/source'] }, ...extra })
it('builds only the exact updateAll intent and rejects every extra field', async () => {
  expect(await actionArgs({ kind: 'updateAll' })).toMatchObject({ args: ['update', '--all'], legacy: false })
  for (const key of ['force', 'allowFindings', 'noSync', 'args', 'names']) await expect(actionArgs({ kind: 'updateAll', [key]: true })).rejects.toMatchObject({ statusCode: 400 })
})
it('checks sources with the exact argv and five-minute deadline, retaining clone failures and scan findings', async () => {
  body = { intent: { kind: 'updateAll' } }
  const errors = [{ code: 'clone-failed', skill: 'unavailable', message: 'The upstream source is unavailable.', hint: 'Check access and retry.' }]
  const items = [{ skill: 'unavailable', status: 'failed', error: errors[0] }, { skill: 'demo', status: 'succeeded' }]
  run.mockResolvedValue(envelope({ ok: false, errors, data: { ...envelope().data, items } }))
  const preview = (await import('../../server/api/actions/preview.post')).default
  expect(await preview(event)).toMatchObject({ plan_ref: ref, blocked: false, items, update: { total: 2, checked: 1, errors } })
  expect(run).toHaveBeenCalledExactlyOnceWith(['update', '--all', '--check', '--json'], 300000, true)
})
it('rejects an unverifiable check but represents the CLI no-origin response without an apply reference', async () => {
  body = { intent: { kind: 'updateAll' } }
  const preview = (await import('../../server/api/actions/preview.post')).default
  run.mockResolvedValue(envelope({ data: {} }))
  await expect(preview(event)).rejects.toThrow('no verifiable plan')
  run.mockResolvedValue(envelope({ plan: [], data: { note: 'No GitHub-sourced Active or Off Skills to update.', total: 0, inbox_excluded: 2 } }))
  expect(await preview(event)).toMatchObject({ blocked: true, plan_ref: '', update: { total: 0, inbox_excluded: 2 } })
})
it('executes only with the reviewed plan_ref and exact safe argv', async () => {
  body = { intent: { kind: 'updateAll' }, plan_ref: ref }
  run.mockResolvedValue(envelope({ actions: [{ target: 'demo', result: 'updated' }] }))
  const execute = (await import('../../server/api/actions/execute.post')).default
  await execute(event)
  // No session secret in this request: the CLI logs the apply as non-interactive (ui: false).
  expect(run).toHaveBeenCalledExactlyOnceWith(['update', '--all', '--yes', '--expect', ref, '--json'], 300000,
    false, undefined, undefined, undefined, { ui: false })
  run.mockClear()
  for (const invalid of [{ intent: { kind: 'updateAll' } }, { intent: { kind: 'updateAll' }, plan_ref: 'bad' }, { intent: { kind: 'updateAll' }, plan_ref: ref, force: true }]) {
    body = invalid
    await expect(execute(event)).rejects.toMatchObject({ statusCode: 400 })
  }
  expect(run).not.toHaveBeenCalled()
})

it('retains command envelope warnings in the execute receipt', async () => {
  body = { intent: { kind: 'updateAll' }, plan_ref: ref }
  const warnings = [{ type: 'projection-refresh-failed', message: 'Run pitbox registry build --yes.' }]
  run.mockResolvedValue(envelope({ warnings }))
  const execute = (await import('../../server/api/actions/execute.post')).default
  expect(await execute(event)).toMatchObject({ warnings, errors: [] })
})
