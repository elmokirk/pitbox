import { computed } from 'vue'
import type { Ref } from 'vue'
import type { RequestsResponse } from '#shared/types/pitbox'
import { requestFollowUp } from '#shared/requestFeedback'

export function useDecidedRequests(requests: Ref<RequestsResponse | null | undefined>) {
  const approved = computed(() => (requests.value?.decided || []).filter(request => request.completed !== true && requestFollowUp(request)))
  const today = computed(() => (requests.value?.decided || []).filter(request =>
    (request.completed === true || !requestFollowUp(request)) && new Date(request.decided_at || '').toDateString() === new Date().toDateString()))
  return { approved, today }
}
