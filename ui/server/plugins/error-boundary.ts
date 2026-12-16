import { getQuery, send, setResponseHeaders, setResponseStatus, type H3Error } from 'h3'
import { redact } from '../../../scripts/lib/redact.mjs'
import { isTrustedUiErrorBody, trustedUiError } from '../utils/uiError'

const fallback = {
  code: 'request-failed',
  message: 'Pitbox could not complete the request.',
  hint: 'Retry the request. If it still fails, run pitbox doctor.'
}

const locators: Record<string, RegExp> = {
  'actions/preview': /^(?:intent\.path|plan\[\]\.(?:path|source_path|backup_dir|destination|destinations\[\]))$/,
  // The way back after a change: the exact restore command must stay usable (paths show only in a tooltip).
  'actions/execute':
    /^(?:actions\[\]\.(?:path|source_path|destination|destinations\[\])|data\.(?:items\[\]\.)?restore\[\]\.(?:origin|backup|command))$/,
  'adoption/catalog': /^units\[\]\.sources\[\]\.path$/,
  'adoption/compare': /^(?:workspace|compared)\.path$/,
  'diff': /^(?:workspace|compared)\.path$/,
  'harness-audit': /^(?:skills\[\]\.(?:realpaths\[\]|copies\[\]\.path)|(?:install_targets|storage_groups)\[\]\.destination)$/,
  'manage-state': /^install_targets\[\]\.destination$/
}

function errorBody(status: number, error?: H3Error) {
  const details = error && trustedUiError(error)
  const statusMessage = details?.statusMessage ?? fallback.message
  return { error: true, statusCode: status, statusMessage, message: statusMessage, data: details?.data ?? fallback }
}

export default defineNitroPlugin(({ h3App, hooks }) => {
  hooks.hook('beforeResponse', (event, response) => {
    const [route = ''] = event.path.split('?', 1)
    if (!route.startsWith('/api/')) return
    const status = event.node.res.statusCode
    if (status >= 400) {
      if (!isTrustedUiErrorBody(response.body)) response.body = errorBody(status)
      return
    }
    const name = route.slice('/api/'.length)
    const original = response.body
    try {
      const body = redact(original, { keepLocator: (field: string) => locators[name]?.test(field) ?? false })
      if (original && typeof original === 'object' && body && typeof body === 'object') {
        if (name === 'search' && 'query' in original && typeof original.query === 'string' && original.query === getQuery(event).q) {
          Object.assign(body, { query: original.query })
        }
        if (name === 'skill-file' && 'kind' in original && original.kind === 'image' && 'imageBase64' in original
          && typeof original.imageBase64 === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(original.imageBase64)) {
          Object.assign(body, { imageBase64: original.imageBase64 })
        }
      }
      response.body = body
    } catch {
      setResponseStatus(event, 500, fallback.message)
      response.body = errorBody(500)
    }
  })
  h3App.options.onError = (error, event) => {
    const status = error.statusCode || 500
    const body = errorBody(status, error)
    setResponseStatus(event, status, body.statusMessage)
    setResponseHeaders(event, {
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff'
    })
    return send(event, JSON.stringify(body))
  }
})
