import { getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue'

export const FINDINGS_MAX_ATTEMPTS = 8

/**
 * The server scans Inbox findings in the background; ask again until the counts are complete.
 * Each response is a new object, so a still-pending answer schedules the next ask; backoff and a cap stop
 * a Skill whose scan keeps failing from rescanning forever. After the cap `stalled` asks the user to refresh.
 */
export function useFindingsRetry(data: Ref<{ findings_pending?: boolean } | null | undefined>, refresh: () => unknown, client = import.meta.client) {
  const stalled = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let attempts = 0
  watch(data, value => {
    clearTimeout(timer)
    if (!value?.findings_pending) { attempts = 0; stalled.value = false; return }
    if (!client) return
    if (attempts >= FINDINGS_MAX_ATTEMPTS) { stalled.value = true; return }
    timer = setTimeout(() => void refresh(), 1500 * 2 ** Math.min(attempts++, 3))
  }, { immediate: true })
  if (getCurrentScope()) onScopeDispose(() => clearTimeout(timer))
  /** A manual refresh starts a fresh round of asks. */
  const reset = () => { attempts = 0; stalled.value = false }
  return { stalled, reset }
}
