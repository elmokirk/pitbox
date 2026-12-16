import { redact } from '../../../scripts/lib/redact.mjs'

const errors = new WeakMap<object, { statusMessage: string; data: Record<string, unknown> }>()
const bodies = new WeakSet<object>()

// keepLocator names detail fields whose local paths the user needs as they are (a restore command).
export function uiError(statusCode: number, code: string, message: string, hint: string, details?: Record<string, unknown>,
  internalDetails?: Record<string, unknown>, keepLocator?: (field: string) => boolean) {
  const data = redact({ ...details, code, message, hint }, { hideUrls: true, keepLocator })
  const error = createError({ statusCode, statusMessage: data.message, data: internalDetails ? { ...data, ...internalDetails } : data })
  errors.set(error, { statusMessage: data.message, data })
  return error
}

export const trustedUiError = (error: object) => errors.get(error)

export function uiErrorBody<T extends object>(body: T): T {
  const data: T = redact(body, { hideUrls: true })
  bodies.add(data)
  return data
}

export const isTrustedUiErrorBody = (body: unknown) => !!body && typeof body === 'object' && bodies.has(body)
