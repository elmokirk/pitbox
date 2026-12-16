import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { issueConfirmation } from '../../../scripts/lib/actor.mjs'
import { SESSION_HEADER } from '#shared/constants'
import { uiError } from './uiError'

// A decision on High findings from the UI (plan 0.1.1 D1, "a confirmation from the local UI for the plan it displayed").
// Three locks, each with its own test:
// 1. Session: a random secret that exists only in this server's memory. The launcher learns it over its private IPC
//    channel and opens the browser with it in the URL fragment; the page sends it back as a header. A process that did
//    not get that URL cannot apply a findings decision over HTTP, whatever Origin or Host it forges.
// 2. Displayed plan: only a plan_ref this server returned for the same CLI arguments in this process may be confirmed.
// 3. Fresh plan: right before the apply the server previews again and refuses when the plan moved.
// Only then it writes a one-time token (scripts/lib/actor.mjs) that the CLI child honours for exactly that --expect.
const SECRET = randomBytes(32).toString('hex')
const FINDINGS_FLAGS = ['--accept-findings', '--allow-findings']
const displayed = new Map<string, string>()
const DISPLAYED_LIMIT = 200

/** Hands the secret to the launcher that started this server; nothing is printed, logged or written. */
export function announceSession(send: ((message: unknown) => unknown) | undefined = process.send?.bind(process)) {
  send?.({ type: 'pitbox-ui-session', secret: SECRET })
}

export const decidesFindings = (args: string[]) => args.some(arg => FINDINGS_FLAGS.includes(arg))

/** True when the request carries this launch's secret (constant-time comparison). */
export function hasUiSession(event: H3Event) {
  const sent = Buffer.from(String(getRequestHeader(event, SESSION_HEADER) || ''))
  const own = Buffer.from(SECRET)
  return sent.length === own.length && timingSafeEqual(sent, own)
}

/** Refuses a findings decision whose request does not carry this launch's secret. */
export function assertUiSession(event: H3Event, args: string[]) {
  if (decidesFindings(args) && !hasUiSession(event)) throw uiError(403, 'ui-confirmation-unavailable',
    'This window cannot confirm High findings. Nothing changed. Only the window that pitbox ui opened can.',
    'Run pitbox ui (without --no-open) and confirm in the window it opens, '
      + 'or run the same command in a terminal and confirm the prompt.')
}

// --yes, --expect <ref> and --json do not change what is planned; every other argument and the stdin selection do.
function planKey(args: string[], stdinNames?: string[]) {
  const kept = args.filter((arg, index) => !['--yes', '--json', '--expect'].includes(arg) && args[index - 1] !== '--expect')
  return createHash('sha256').update(JSON.stringify([kept, stdinNames || null])).digest('hex')
}

/** Records a findings preview this server returned, so only that plan can be confirmed later. */
export function rememberDisplayed(args: string[], planRef: unknown, stdinNames?: string[]) {
  if (!decidesFindings(args) || args.includes('--yes') || typeof planRef !== 'string') return
  displayed.delete(planRef)
  displayed.set(planRef, planKey(args, stdinNames))
  if (displayed.size > DISPLAYED_LIMIT) displayed.delete(displayed.keys().next().value!)
}

type Preview = (args: string[]) => Promise<{ data?: Record<string, any> | null }>
type Token = { env: Record<string, string>; dispose: () => void }
const issue = (root: string, planRef: string) => issueConfirmation(root, { via: 'ui', planRef }) as Token

/**
 * The one-time confirmation for an apply (--yes --expect <plan_ref>), or undefined.
 * A findings decision needs a plan this server displayed for the same arguments and a fresh preview that still
 * yields it; the displayed entry is taken before the preview, so two concurrent confirmations cannot both pass.
 * Any other apply gets a `ui` token only when the request carried the session secret (`ui`); the CLI binds the
 * token to its own --expect. The caller passes `env` to the CLI child and calls `dispose` after the child exited.
 */
export async function uiConfirmation(root: string, args: string[], { ui = false, preview, stdinNames }:
  { ui?: boolean; preview: Preview; stdinNames?: string[] }): Promise<Token | undefined> {
  if (!args.includes('--yes')) return undefined
  const planRef = args.includes('--expect') ? args[args.lastIndexOf('--expect') + 1] ?? '' : ''
  if (!decidesFindings(args)) return ui && planRef ? issue(root, planRef) : undefined
  const key = displayed.get(planRef)
  displayed.delete(planRef)
  if (!planRef || key !== planKey(args, stdinNames)) throw uiError(409, 'plan-not-displayed',
    'Pitbox did not show this plan in this window. Nothing changed.', 'Review the action again, then confirm the plan you see.')
  let fresh
  try { fresh = await preview(args.filter((arg, index) => !['--yes', '--expect'].includes(arg) && args[index - 1] !== '--expect')) }
  catch (error) { displayed.set(planRef, key); throw error }
  if (fresh.data?.plan_ref !== planRef) throw uiError(409, 'plan-stale', 'The reviewed changes are out of date. Nothing changed.',
    'Review the changes again before applying them.')
  return issue(root, planRef)
}
