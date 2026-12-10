import type { ActionReceipt } from './types/pitbox'
import { importConflicts } from './importConflicts'

export const batchStatus = { succeeded: 'succeeded', skipped: 'skipped', failed: 'failed' } as const
export type BatchStatus = keyof typeof batchStatus

type ErrorDetail = { code?: unknown; message?: unknown; hint?: unknown; skill?: unknown; source?: unknown }
type ErrorData = ErrorDetail & { errors?: ErrorDetail[]; items?: Array<ErrorDetail & { error?: ErrorDetail }> }

export function actionConflicts(cause: unknown) {
  const error = cause as { data?: { data?: { conflicts?: unknown } } }
  return importConflicts(error?.data?.data?.conflicts)
}

type ActionFailure = { statusCode?: number; status?: number; statusMessage?: string; message?: string; data?: ErrorData & { statusCode?: number; statusMessage?: string; data?: ErrorData } }
const failureData = (err: ActionFailure) => err?.data?.data ?? err?.data
const conflictStatus = (err: ActionFailure) => err?.statusCode === 409 || err?.status === 409 || err?.data?.statusCode === 409

export function workspaceErrorDetail(cause: unknown) {
  const data = failureData(cause as ActionFailure)
  const detail = data?.errors?.[0] ?? data
  if (typeof detail?.code === 'string' && typeof detail.message === 'string' && typeof detail.hint === 'string') {
    return { code: detail.code, message: detail.message, hint: detail.hint }
  }
  return {
    code: 'request-failed', message: 'Pitbox could not load the workspace data for this view.',
    hint: 'Retry the request. If it still fails, run pitbox doctor.'
  }
}

export function staleActionDetail(cause: unknown) {
  const err = cause as ActionFailure
  if (!conflictStatus(err)) return null
  const data = failureData(err)
  const item = data?.items?.find(entry => entry.error?.code === 'plan-stale')
  const stale = data?.errors?.find(entry => entry.code === 'plan-stale') ?? item?.error ?? data
  if (stale?.code !== 'plan-stale') return null
  const name = stale.skill || item?.skill || stale.source || item?.source
  return { code: 'plan-stale', ...(typeof name === 'string' ? { skill: name } : {}),
    message: typeof stale.message === 'string' ? stale.message : 'The reviewed changes are out of date.',
    hint: typeof stale.hint === 'string' ? stale.hint : 'Review the changes again before applying them.' }
}

export function actionError(cause: unknown) {
  const err = cause as ActionFailure
  const data = failureData(err)
  const detail = data?.errors?.[0] ?? data
  const stale = staleActionDetail(cause)
  if (stale) return stale.skill
    ? `${stale.skill}: This Skill changed after you reviewed it. Review it again. (plan-stale)`
    : 'The reviewed changes are out of date. Review them again. (plan-stale)'
  if (conflictStatus(err)) {
    if (!detail?.code || detail.code === 'request-failed') return 'The reviewed changes are out of date. Refresh the view and request a new preview.'
  }
  if (typeof detail?.message === 'string') {
    return [detail.message, detail.hint, typeof detail.code === 'string' && `(${detail.code})`]
      .filter(part => typeof part === 'string' && part.length > 0).join(' ')
  }
  return err?.data?.statusMessage || err?.statusMessage || err?.message || 'Request failed. Check the current state before trying again.'
}

export function unlistedReceiptErrors(receipt: ActionReceipt) {
  const items: Array<{ target?: unknown; error?: ErrorDetail & { skill?: unknown; source?: unknown } } | null> =
    Array.isArray(receipt.data?.items) ? receipt.data.items : []
  return receipt.errors.filter(entry => {
    const diagnostic = entry as (ErrorDetail & { skill?: unknown; source?: unknown }) | null
    if (!diagnostic?.code) return true
    return !items.some(item => {
      const detail = item?.error
      if (!detail || detail.code !== diagnostic.code) return false
      if (diagnostic.skill && detail.skill !== diagnostic.skill) return false
      if (diagnostic.source) return diagnostic.source === detail.source || diagnostic.source === item?.target
      return diagnostic.message === detail.message
    })
  })
}

export function uniqueWarnings(warnings: unknown[]) {
  const seen = new Set<string>()
  return warnings.filter(warning => {
    const detail = warning as { code?: string; message?: string; hint?: string; skill?: string; source?: string } | null
    const key = typeof warning === 'string' ? warning : JSON.stringify([detail?.code, detail?.message, detail?.hint, detail?.skill, detail?.source])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
