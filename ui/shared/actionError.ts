import { importConflicts } from './importConflicts'

export function actionConflicts(cause: unknown) {
  const error = cause as { data?: { data?: { conflicts?: unknown } } }
  return importConflicts(error?.data?.data?.conflicts)
}

export function actionError(cause: unknown) {
  const err = cause as { statusCode?: number; status?: number; statusMessage?: string; message?: string; data?: { statusCode?: number; statusMessage?: string; data?: { errors?: Array<{ message?: unknown }> } } }
  if (err?.statusCode === 409 || err?.status === 409 || err?.data?.statusCode === 409) {
    if ((err?.data?.statusMessage || err?.statusMessage) === 'Staged file already exists') return 'Staged file already exists. Open Staged files to review it, or rename your upload.'
    return 'Scope or revision changed. Refresh the view and request a new preview.'
  }
  const detail = err?.data?.data?.errors?.[0]?.message
  return typeof detail === 'string' ? detail : err?.data?.statusMessage || err?.statusMessage || err?.message || 'Request failed. Check the current state before trying again.'
}
