import { describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import { useInboxRetry } from '../../app/composables/useInboxRetry'

const lazyFetch = <T>(payload: T) => {
  const data = ref<T | null>(payload)
  const error = ref<unknown>(null)
  const pending = ref(false)
  let failNext = false
  return {
    data, error, pending,
    refresh: async () => {
      pending.value = true
      try {
        if (failNext) { error.value = new Error('CLI unavailable'); failNext = false }
        else { data.value = payload; error.value = null }
      } finally { pending.value = false }
    },
    failNext: () => { failNext = true }
  }
}

describe('inbox Retry behavior', () => {
  it('flips the label to Retry inbox as soon as any read fails and a successful retry clears it', async () => {
    const intake = lazyFetch({ raw: [] })
    const requests = lazyFetch({ pending: [] })
    const registry = lazyFetch({ skills: [] })
    const { refreshing, retry, retryable, updated } = useInboxRetry([intake.refresh, requests.refresh, registry.refresh], [intake.error, requests.error, registry.error])

    expect(retryable.value).toBe(false)
    await intake.refresh()
    expect(retryable.value).toBe(false) // healthy reads keep the neutral Refresh label

    intake.failNext()
    await intake.refresh() // intercepted failure recorded by useAsyncData, not thrown to the caller
    await nextTick()
    expect(retryable.value).toBe(true) // Retry inbox is now reachable

    refreshing.value = false
    await retry() // same reads, no browser reload
    expect(intake.error.value).toBeNull() // error cleared
    expect(retryable.value).toBe(false) // label falls back to Refresh inbox
    expect(refreshing.value).toBe(false) // busy state released
    expect(updated.value).toBe(true)
  })

  it('a retried read that fails again keeps the retry state armed instead of reporting success', async () => {
    const calls: Array<'ok' | 'stale'> = []
    const error = ref<unknown>(null)
    const refresh = vi.fn(async () => {
      calls.push('stale')
      error.value = calls.length === 1 ? new Error('CLI unavailable') : null
    })
    const { retry, retryable } = useInboxRetry([refresh], [error])
    await refresh()
    expect(retryable.value).toBe(true)
    await retry()
    expect(calls.filter(call => call === 'stale')).toHaveLength(2) // retried in place
    expect(retryable.value).toBe(false)
  })

  it('one stubborn failing read out of several keeps the retry state armed after a retry', async () => {
    const healthy = lazyFetch({ pending: [] })
    const error = ref<unknown>(new Error('CLI unavailable'))
    const refresh = vi.fn(async () => undefined)
    const healthySpy = vi.spyOn(healthy, 'refresh')
    const { refreshing, retry, retryable, updated } = useInboxRetry([healthy.refresh, refresh], [healthy.error, error])
    expect(retryable.value).toBe(true)
    await retry()
    expect(healthySpy).toHaveBeenCalledTimes(1) // both reads re-run
    expect(retryable.value).toBe(true) // 'Retry inbox' stays; the still-failing read was not cleared
    expect(updated.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })
})