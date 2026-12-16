import { SESSION_FRAGMENT_RE, SESSION_HEADER } from '#shared/constants'

// The launch secret arrives once in the URL fragment (never sent to a server, never in a log). It stays in this tab's
// session storage so a reload keeps it, and leaves the address bar at once.
const KEY = 'pitbox-session'

export function captureSession(location: Pick<Location, 'hash' | 'pathname' | 'search'>,
  history: Pick<History, 'replaceState' | 'state'>, storage: Storage) {
  const match = SESSION_FRAGMENT_RE.exec(location.hash)
  if (!match) return
  storage.setItem(KEY, match[1]!)
  history.replaceState(history.state, '', location.pathname + location.search)
}

/** The header an apply carries; only a findings decision needs it, and without it the server refuses that decision. */
export function sessionHeaders(storage: Storage | undefined = globalThis.sessionStorage): Record<string, string> {
  const secret = storage?.getItem(KEY)
  return secret ? { [SESSION_HEADER]: secret } : {}
}
