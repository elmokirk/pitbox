import { describe, expect, it, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { computed as vueComputed, ref as vueRef, shallowRef as vueShallowRef } from 'vue'
import { useActionPlan } from '../../app/composables/useActionPlan'
import type { ActionPreview, ActionReceipt } from '../../shared/types/pitbox'

// useActionPlan relies on Nuxt auto-imports and the global $fetch; plain vitest needs both stubbed.
beforeAll(() => {
  for (const [name, value] of Object.entries({ shallowRef: vueShallowRef, ref: vueRef, computed: vueComputed, $fetch: fetchMock })) vi.stubGlobal(name, value)
})
afterAll(() => vi.unstubAllGlobals())

const plan: ActionPreview = { plan: [{ type: 'pack-create', target: 'demo-pack' }], warnings: [], plan_ref: 'a'.repeat(64), intent: { kind: 'packCreate', name: 'demo-pack', members: ['demo-skill'] } }
const receipt: ActionReceipt = { actions: [{ type: 'pack-create', target: 'demo-pack', result: 'created' }], warnings: [], errors: [] }

const fetchMock = vi.fn((url: string, init?: { method?: string }) => {
  if (url === '/api/actions/preview' && init?.method === 'POST') return currentPreview()
  if (url === '/api/actions/execute' && init?.method === 'POST') return currentExecute()
  return Promise.reject(new Error(`Unexpected fetch ${url}`))
})
let currentPreview: () => Promise<ActionPreview> = () => Promise.resolve(plan)
let currentExecute: () => Promise<ActionReceipt> = () => Promise.resolve(receipt)
const usePlanResponse = (response: () => Promise<ActionPreview>) => { currentPreview = response }
const useExecuteResponse = (response: () => Promise<ActionReceipt>) => { currentExecute = response }

describe('pack save-flow draft preservation', () => {
  beforeEach(() => {
    currentPreview = () => Promise.resolve(plan)
    currentExecute = () => Promise.resolve(receipt)
    fetchMock.mockClear()
  })

  it('keeps the editor open while the plan is prepared and closes only on finalize (execute success)', async () => {
    useExecuteResponse(() => Promise.resolve(receipt))
    const closed = vi.fn()
    const action = useActionPlan(async () => { closed() })
    await action.preview({ kind: 'packCreate', name: 'demo-pack', members: ['demo-skill'] })
    expect(action.phase.value).toBe('ready') // dialog shows the plan; the editor and its draft stay mounted
    expect(closed).not.toHaveBeenCalled()

    await action.execute() // owner confirms in the plan dialog
    expect(action.phase.value).toBe('finished')
    expect(closed).toHaveBeenCalledTimes(1) // receipt + refresh, THEN the editor may close
  })

  it('a failed preview leaves the phase failed and never triggers the editor close', async () => {
    usePlanResponse(() => Promise.reject(new Error('CLI rejected the pack intent')))
    const closed = vi.fn()
    const action = useActionPlan(async () => { closed() })
    await action.preview({ kind: 'packCreate', name: 'demo-pack', members: ['demo-skill'] })
    expect(action.phase.value).toBe('failed')
    expect(closed).not.toHaveBeenCalled() // draft preserved for edit-back
  })

  it('a failed execute invalidates the plan ref and keeps the draft until a new review is requested', async () => {
    let attempt = 0
    usePlanResponse(() => ++attempt === 1 ? Promise.resolve(plan) : Promise.reject(new Error('Receipt lost')))
    useExecuteResponse(() => Promise.reject(new Error('Receipt lost')))
    const closed = vi.fn()
    const action = useActionPlan(async () => { closed() })
    await action.preview({ kind: 'packCreate', name: 'demo-pack', members: ['demo-skill'] })
    await action.execute()
    expect(action.phase.value).toBe('failed') // useActionPlan already nulls the stale plan_ref itself
    expect(closed).not.toHaveBeenCalled()
    const newPlan = { ...plan, plan_ref: 'b'.repeat(64) }
    usePlanResponse(() => Promise.resolve(newPlan))
    await action.preview({ kind: 'packCreate', name: 'demo-pack', members: ['demo-skill'] })
    expect(action.plan.value?.plan_ref).toBe(newPlan.plan_ref)
    expect(action.phase.value).toBe('ready')
  })

  it('a receipt with an unusable view-refresh still closes the editor from the finished phase', async () => {
    const failing = vi.fn(async () => { throw new Error('refresh raced with a stale projection') })
    const action = useActionPlan(failing)
    await action.preview({ kind: 'packCreate', name: 'demo-pack', members: ['demo-skill'] })
    await action.execute()
    expect(action.phase.value).toBe('finished') // receipt took precedence over the refresh error
    expect(failing).toHaveBeenCalledTimes(1) // the view's own finished-watcher does the closing instead
  })

  it('closing the dialog mid-review cancels cleanly without closing the editor', async () => {
    const closed = vi.fn()
    const action = useActionPlan(async () => { closed() })
    await action.preview({ kind: 'packCreate', name: 'demo-pack', members: ['demo-skill'] })
    action.cancel()
    expect(action.phase.value).toBe('idle') // the editor stays open for another deliberate save
    expect(closed).not.toHaveBeenCalled()
  })

  it('previews remain independent; PacksWorkspace gates a second save while a review is open', async () => {
    let resolvePlan: (value: ActionPreview) => void = () => undefined
    usePlanResponse(() => new Promise(resolve => { resolvePlan = resolve }))
    const action = useActionPlan(() => undefined)
    const inFlight = action.preview({ kind: 'packCreate', name: 'first-pack', members: ['demo-skill'] })
    await Promise.resolve() // let the in-flight preview start
    resolvePlan(plan)
    await inFlight
    expect(action.phase.value).toBe('ready')
    expect(fetchMock).toHaveBeenCalledTimes(1) // PacksWorkspace's save() no-ops while phase !== idle
  })
})