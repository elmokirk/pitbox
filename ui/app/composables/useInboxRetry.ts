import { computed, ref, type Ref } from 'vue'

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
