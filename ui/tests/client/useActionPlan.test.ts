import { beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { useActionPlan } from '../../app/composables/useActionPlan'

const intent = { kind: 'activate', name: 'demo' } as const
const planFor = (ref: string) => ({ plan: [], warnings: [], plan_ref: ref, intent })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('useActionPlan preview sequencing', () => {
  beforeEach(() => { vi.stubGlobal('shallowRef', shallowRef) })

  it('does not revive a cancelled dialog when the preview resolves late', async () => {
    const pending = deferred<ReturnType<typeof planFor>>()
    vi.stubGlobal('$fetch', () => pending.promise)
    const actions = useActionPlan()
    const started = actions.preview(intent)
    actions.cancel()
    pending.resolve(planFor('a'.repeat(64)))
    await started
    expect(actions.phase.value).toBe('idle')
    expect(actions.plan.value).toBeNull()
  })

  it('does not report a late failure after cancel', async () => {
    const pending = deferred<never>()
    vi.stubGlobal('$fetch', () => pending.promise)
    const actions = useActionPlan()
    const started = actions.preview(intent)
    actions.cancel()
    pending.reject(new Error('late'))
    await started
    expect(actions.phase.value).toBe('idle')
    expect(actions.error.value).toBe('')
  })

  it('keeps only the newest of overlapping previews', async () => {
    const first = deferred<ReturnType<typeof planFor>>()
    const second = deferred<ReturnType<typeof planFor>>()
    const queue = [first, second]
    vi.stubGlobal('$fetch', () => queue.shift()!.promise)
    const actions = useActionPlan()
    const a = actions.preview(intent)
    const b = actions.preview(intent)
    second.resolve(planFor('b'.repeat(64)))
    await b
    first.resolve(planFor('a'.repeat(64)))
    await a
    expect(actions.plan.value?.plan_ref).toBe('b'.repeat(64))
    expect(actions.phase.value).toBe('ready')
  })
})

it('requires a fresh review if the workspace becomes unavailable before confirmation', async () => {
  vi.stubGlobal('shallowRef', shallowRef)
  const diagnostic = { code: 'workspace-busy', message: 'The workspace is busy.', hint: 'Wait for the operation to finish.' }
  const failure = shallowRef<unknown>(null)
  const fetch = vi.fn().mockResolvedValue(planFor('a'.repeat(64)))
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan(undefined, () => failure.value)

  expect(await action.preview(intent)).toBe(true)
  failure.value = { data: { errors: [diagnostic] } }
  await action.execute()
  expect(action.workspaceFailure.value).toEqual(diagnostic)
  failure.value = null
  await action.execute()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(await action.preview(intent)).toBe(true)
  expect(action.workspaceFailure.value).toBeNull()
})

it('keeps activation scan context through execution and clears it on cancel', async () => {
  vi.stubGlobal('shallowRef', shallowRef)
  const preview = { ...planFor('a'.repeat(64)), scan: { summary: { high: 1, medium: 0, low: 0 }, findings: [] } }
  vi.stubGlobal('$fetch', vi.fn().mockResolvedValueOnce(preview).mockResolvedValueOnce({ actions: [], warnings: [], errors: [] }))
  const action = useActionPlan()
  await action.preview(intent)
  await action.execute()
  expect(action.context.value?.scan).toEqual(preview.scan)
  action.cancel()
  expect(action.context.value).toBeNull()
})

it('refreshes a stale preview and requires the user to review it again', async () => {
  vi.stubGlobal('shallowRef', shallowRef)
  const fetch = vi.fn().mockResolvedValueOnce(planFor('a'.repeat(64)))
    .mockRejectedValueOnce({ data: { statusCode: 409, data: { errors: [
      { skill: 'demo', code: 'plan-stale', message: 'The reviewed Skill changed.', hint: 'Review it again.' }
    ] } } })
    .mockResolvedValueOnce(planFor('b'.repeat(64)))
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan()
  await action.preview(intent)
  await action.execute()
  expect(action.phase.value).toBe('ready')
  expect(action.plan.value?.plan_ref).toBe('b'.repeat(64))
  expect(action.error.value).toBe('demo: This Skill changed after you reviewed it. Review it again. (plan-stale) The preview has been refreshed.')
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('retains rejected selection items until the user requests a fresh preview', async () => {
  vi.stubGlobal('shallowRef', shallowRef)
  const items = [{ source: 'Selected Skill', status: 'failed', error: { code: 'invalid-name', message: 'Invalid Skill name.', hint: 'Choose a Skill from the catalog.' } }]
  vi.stubGlobal('$fetch', vi.fn().mockRejectedValueOnce({ data: { data: { items } } }).mockResolvedValueOnce(planFor('a'.repeat(64))))
  const actions = useActionPlan()
  await actions.preview(intent)
  expect(actions.phase.value).toBe('failed')
  expect(actions.rejectedItems.value).toEqual(items)
  await actions.preview(intent)
  expect(actions.rejectedItems.value).toBeNull()
  expect(actions.phase.value).toBe('ready')
})

it('identifies activation batches so an oversized request can show the Inbox recovery action', async () => {
  vi.stubGlobal('shallowRef', shallowRef)
  const batch = { kind: 'activateBatch', inbox: 'all' } as const
  const fetch = vi.fn().mockResolvedValueOnce({ ...planFor('a'.repeat(64)), intent: batch })
    .mockResolvedValueOnce({ actions: [], warnings: [], errors: [] })
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan()
  await action.preview(batch)
  await action.execute()
  for (const [url, options] of fetch.mock.calls) {
    expect(url).toMatch(/^\/api\/actions\/(preview|execute)$/)
    expect(options.headers).toEqual({ 'x-pitbox-action': 'activateBatch' })
  }
  expect(fetch).toHaveBeenCalledTimes(2)
})
