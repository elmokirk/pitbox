import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const response = vi.hoisted(() => ({ payload: {} as any }))
vi.mock('node:child_process', async original => ({
  ...await original<typeof import('node:child_process')>(),
  spawn: () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() })
    queueMicrotask(() => { child.stdout.emit('data', Buffer.from(JSON.stringify(response.payload))); child.emit('close', 1) })
    return child
  }
}))
import { runSkillctl } from '../server/utils/pitbox'
beforeEach(() => {
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  response.payload = { schema_version: 1, command: 'update --all', ok: false, plan: [{ target: 'demo', changed: true }], actions: [], warnings: [], errors: [{ code: 'clone-failed', message: 'Source unavailable' }], data: { plan_ref: 'a'.repeat(64) } }
})
afterEach(() => vi.unstubAllGlobals())
it('retains failed checked-source envelopes only with a verifiable reference', async () => {
  const args = ['update', '--all', '--check', '--json']
  expect((await runSkillctl(args, 1000, true)).errors).toEqual(response.payload.errors)
  delete response.payload.data.plan_ref
  await expect(runSkillctl(args, 1000, true)).rejects.toMatchObject({ statusCode: 422 })
})
it('does not relax ordinary update failures or allow a blocked batch to apply', async () => {
  await expect(runSkillctl(['update', 'demo', '--check', '--json'], 1000, true)).rejects.toMatchObject({ statusCode: 422 })
  await expect(runSkillctl(['update', '--all', '--yes', '--json'], 1000, true)).rejects.toMatchObject({ statusCode: 422 })
})
it('retains a partial update receipt so completed Skills stay visible', async () => {
  response.payload.actions = [{ target: 'demo', result: 'updated' }]
  expect((await runSkillctl(['update', '--all', '--yes', '--expect', 'a'.repeat(64), '--json'], 1000)).actions).toEqual(response.payload.actions)
})
