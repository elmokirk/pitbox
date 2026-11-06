import { beforeEach, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { useActionPlan } from '../../app/composables/useActionPlan'

const add = vi.fn()
beforeEach(() => { vi.stubGlobal('useToast', () => ({ add })); vi.stubGlobal('shallowRef', shallowRef); add.mockClear() })

it('toasts preview and execution failures with the server message', async () => {
  vi.stubGlobal('$fetch', vi.fn().mockRejectedValue({ data: { statusMessage: 'Source unavailable' } }))
  const action = useActionPlan()
  await action.preview({ kind: 'ingest', source: 'https://github.com/example/repo' })
  expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ color: 'error', description: 'Source unavailable' }))
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValueOnce({ plan_ref: 'a'.repeat(64), plan: [], intent: { kind: 'packDelete', name: 'demo' } }).mockRejectedValueOnce(new Error('Pack changed')))
  await action.preview({ kind: 'packDelete', name: 'demo' })
  await action.execute()
  expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ color: 'error', description: 'Pack changed' }))
})

it('toasts a successful confirmed write and never calls a partial receipt a success', async () => {
  const intent = { kind: 'packCreate', name: 'demo', members: ['alpha'] } as const
  const action = useActionPlan()
  for (const errors of [[], [{ message: 'One target failed' }]]) {
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValueOnce({ plan_ref: 'a'.repeat(64), plan: [], intent }).mockResolvedValueOnce({ actions: [], warnings: [], errors }))
    await action.preview({ ...intent, members: ['alpha'] })
    await action.execute()
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ color: errors.length ? 'error' : 'success' }))
  }
})
