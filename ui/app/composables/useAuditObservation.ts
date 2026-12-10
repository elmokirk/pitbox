import type { Ref } from 'vue'
import type { AuditResponse } from '#shared/types/pitbox'
export type AuditLoadState = 'ready' | 'loading' | 'refreshing' | 'busy' | 'error' | 'stale' | 'unknown'

// Nuxt can clear data on a failed refresh. Keep the last observation visible,
// with its check state, in both the Skills table and the installation audit.
export function useAuditObservation(request: { data: Ref<AuditResponse | null | undefined>; pending: Ref<boolean>; error: Ref<unknown> }, refreshing: Ref<boolean>, refreshError: Ref<unknown>) {
  const lastAudit = shallowRef<AuditResponse | null>(null)
  watch(request.data, value => { if (value) lastAudit.value = value }, { immediate: true, flush: 'sync' })
  const audit = computed(() => request.data.value || lastAudit.value)
  const auditState = computed<AuditLoadState>(() => {
    if (request.pending.value || refreshing.value) return audit.value ? 'refreshing' : 'loading'
    if (request.error.value) {
      const cause = request.error.value as { data?: { data?: { errors?: Array<{ code?: string }> } } }
      return cause.data?.data?.errors?.some(error => error.code === 'workspace-busy') ? 'busy' : 'error'
    }
    if (refreshError.value) return 'error'
    return !audit.value ? 'unknown' : audit.value.stale ? 'stale' : 'ready'
  })
  return { audit, auditState }
}
