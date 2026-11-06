import { actionError } from '#shared/actionError'

const reported = new WeakSet<object>()

/** Keep inline errors at the call site and give the same message to the toaster. */
export function useFeedback() {
  const toast = useToast()
  return {
    failure(title: string, cause: unknown) {
      const description = actionError(cause)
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
