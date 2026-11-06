import { computed, ref, type Ref } from 'vue'

/**
 * Re-runs the inbox page's existing lazy-fetch reads in place and reports
 * whether any of them currently failed, so the toolbar can offer "Retry inbox"
 * without a browser reload. A retried failure keeps the retry state armed
 * (useAsyncData writes the new error), a successful retry clears it.
 */
export function useInboxRetry(refreshes: Array<() => Promise<void>>, errors: Array<Ref<unknown>>) {
  const refreshing = ref(false)
  const updated = ref(false)
  const retryable = computed(() => errors.some(error => !!error.value))
  async function retry() {
    refreshing.value = true
    updated.value = false
    try { await Promise.all(refreshes.map(refresh => refresh())); updated.value = !retryable.value }
    finally { refreshing.value = false }
  }
  return { refreshing, retry, retryable, updated }
}
