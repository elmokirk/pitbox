import { actionError, workspaceErrorDetail } from '#shared/actionError'
import { useOperations } from './useOperations'

const reported = new WeakSet<object>()

export function useFeedback() {
  const toast = useToast()
  const { activity } = useOperations()
  return {
    failure(title: string, cause: unknown) {
      const description = actionError(cause)
      if (workspaceErrorDetail(cause).code === 'workspace-busy') activity.value++
      const data = cause && typeof cause === 'object' ? (cause as { data?: unknown }).data : null
      const identity = data && typeof data === 'object' ? data : cause && typeof cause === 'object' ? cause : null
      if (identity && reported.has(identity)) return description
      if (identity) reported.add(identity)
      toast.add({ title, description, color: 'error' })
      return description
    },
    success(title: string, description: string) { toast.add({ title, description, color: 'success' }) }
  }
}
