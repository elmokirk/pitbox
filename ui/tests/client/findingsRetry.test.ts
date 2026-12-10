import { afterEach, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { FINDINGS_MAX_ATTEMPTS, useFindingsRetry } from '../../app/composables/useFindingsRetry'

afterEach(() => { vi.useRealTimers() })

// Each still-pending answer asks once more; after the cap the review says "Refresh to retry" instead of an endless check.
it('asks again per pending answer and stops after the cap', async () => {
  vi.useFakeTimers()
  const data = ref<{ findings_pending?: boolean } | null>(null)
  const refresh = vi.fn(() => { data.value = { findings_pending: true } })
  const { stalled, reset } = useFindingsRetry(data, refresh, true)
  data.value = { findings_pending: true }
  await nextTick()
  for (let answer = 0; answer < 3; answer++) { await vi.runOnlyPendingTimersAsync(); await nextTick() }
  expect(refresh).toHaveBeenCalledTimes(3)
  for (let answer = 3; answer < FINDINGS_MAX_ATTEMPTS + 2; answer++) { await vi.runOnlyPendingTimersAsync(); await nextTick() }
  expect(refresh).toHaveBeenCalledTimes(FINDINGS_MAX_ATTEMPTS)
  expect(stalled.value).toBe(true)
  reset()
  data.value = { findings_pending: false }
  await nextTick()
  expect(stalled.value).toBe(false)
})
