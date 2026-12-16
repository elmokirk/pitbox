import { buildInstallStatus } from '../../../scripts/lib/install-status.mjs'
import { compareWorker } from './compare-worker'
import { acquireLane } from './cli-lanes'
import { spawn } from 'node:child_process'
import { assertExternalWorkspace } from '../../../scripts/lib/workspace-boundary.mjs'
import { promises as fs } from 'node:fs'
import { createHash } from 'node:crypto'
import { uiError } from './uiError'
import { rejectedSkillItem, selectionDiagnostic } from '../../../scripts/lib/batch-receipt.mjs'
import { actionLockHint, skillSwapPending } from '../../../scripts/lib/concurrency.mjs'
import { busyHints, currentOperationDetails, readOperationState } from '../../../scripts/lib/operations.mjs'
import { redact } from '../../../scripts/lib/redact.mjs'
import { withheldFindingNote } from '../../../scripts/lib/scan-report.mjs'
import path from 'node:path'
import { resolveWorkspace } from '../../../scripts/lib/workspace-root.mjs'
import { fileURLToPath } from 'node:url'
import { readFileSync, realpathSync } from 'node:fs'
import type { H3Event } from 'h3'
import type { ActionIntent, RegistrySkill, SkillScan, TagUsage, SkillLoadFailures } from '#shared/types/pitbox'
import { normalizeLabels, tagVocabulary } from '../../../scripts/lib/labels.mjs'
import { ACTION_INTENT_HEADER, isSkillName, MAX_UPLOAD, PLAN_REF_RE, STAGED_NAME_RE } from '#shared/constants'
import { auditSnapshotIncompatible, canonicalTargetId, installTargets, isInstallTargetId } from '../../../scripts/lib/harness-paths.mjs'
import { assertUnlinkedPath } from '../../../scripts/lib/copy-diff.mjs'
import { scanSkillBundle } from '../../../scripts/lib/skill-scan.mjs'
import { parse as parseYaml } from 'yaml'
import { bundleRelativePath } from '../../../scripts/lib/skill-files.mjs'
import { importConflicts, type ImportConflicts } from '#shared/importConflicts'
import { validSourceIds } from '#shared/types/adoption'
import { rememberDisplayed, uiConfirmation } from './uiConfirmation'

type CliDiagnostic = { message: string; code?: string; hint?: string; skill?: string; current_operation?: unknown }
const retryHint = 'Retry the request. If it still fails, run pitbox doctor.'

function publicCliDiagnostic({ code = 'failed', message, hint, skill, current_operation }: CliDiagnostic): CliDiagnostic & { code: string; hint: string } {
  if (code === 'legacy-layout') return {
    code, message: 'This workspace uses the legacy Skill layout.',
    hint: hint || 'Run pitbox validate in this workspace and follow the layout repair steps.'
  }
  if (code === 'lock-io') return {
    code, message: 'Pitbox could not access the workspace lock.',
    hint: 'Check access to the workspace lock directory and retry.'
  }
  if (code === 'lock-recovery-busy') return { code, message, hint: actionLockHint({ code }) }
  if (code === 'stale-bundle') return {
    code, message: 'A Skill bundle changed while Pitbox was reading it.',
    hint: 'If you were reviewing changes, start a new preview. Otherwise, retry to load the current bundle.'
  }
  if (code === 'workspace-busy') return {
    code, message, hint: busyHints.ui, current_operation: currentOperationDetails(current_operation)
  }
  if (code === 'plan-stale') return {
    code, ...(skill ? { skill } : {}),
    message: skill ? 'This Skill changed after you reviewed it.' : 'The reviewed changes are out of date.',
    hint: 'Review the changes again before applying them.'
  }
  for (const valid of [true, false]) {
    const diagnostic = selectionDiagnostic(valid)
    if (code === diagnostic.code && message === diagnostic.message) return diagnostic
  }
  if (/^Unknown skill: /i.test(message)) return { code, message: 'Unknown skill: [input redacted]. Run pitbox search <query>.', hint: 'Choose a Skill found by the search and retry.' }
  if (message.startsWith('Plan changed or --expect missing; request a fresh preview')) return { code, message: 'Plan changed or --expect missing; request a fresh preview.', hint: 'Review the new preview before applying it.' }
  if (message.endsWith(' cannot be activated from its current state.')) return { code, message: 'The selected Skill cannot be activated from its current state.', hint: 'Choose an Inbox or Off Skill and preview its activation.' }
  return { code, message: 'The CLI rejected the operation.', hint: retryHint }
}

// A failed apply that already changed something keeps its way back (restore) and says so (partial).
type Applied = { restore?: unknown[]; partial?: true }
/** What a failed apply already changed: its restore steps, and whether part of it was applied. */
export function appliedPart(payload: Pick<CliEnvelope, 'actions' | 'data'>, args: string[]): Applied {
  const restore = Array.isArray(payload.data?.restore) && payload.data.restore.length ? { restore: payload.data.restore } : {}
  return { ...restore, ...(args.includes('--yes') && payload.actions.length ? { partial: true as const } : {}) }
}
export const restoreField = (field: string) => /^(?:items\[\]\.)?restore\[\]\.(?:origin|backup|command)$/.test(field)
export function bad(statusCode: number, statusMessage: string, errors?: CliDiagnostic[], conflicts?: ImportConflicts, items?: unknown[],
  applied: Applied = {}) {
  return uiError(statusCode, 'request-failed', statusMessage, retryHint,
    errors ? { errors: errors.map(publicCliDiagnostic), conflicts, items, ...applied } : undefined, errors ? { errors } : undefined,
    restoreField)
}
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const idPattern = /^[a-z0-9][a-z0-9-]{0,127}$/
const names = (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= 100 && v.every(isSkillName) && new Set(v).size === v.length
const exact = (v: Record<string, any>, required: string[], optional: string[] = []) => required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => [...required, ...optional].includes(k))

const workspace = resolveWorkspace()
if (!workspace.root) throw new Error(workspace.error || 'No Pitbox workspace found; run pitbox init [path]')
export const WORKSPACE: string = workspace.root
function packageRoot() {
  let dir = path.dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 10; i++, dir = path.dirname(dir)) {
    try { if (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).name === '@pitbox/cli') return dir } catch { /* keep walking */ }
  }
  throw new Error('Pitbox package unavailable')
}
export const PACKAGE_ROOT = packageRoot()
const cli = path.join(PACKAGE_ROOT, 'scripts', 'skillctl.mjs')
export function adoptionSelectionArgs(sourceIds: string[], acceptFindings = false): string[] {
  return ['adopt', '--all', '--sources', sourceIds.join(','), '--strict', ...(acceptFindings ? ['--accept-findings'] : [])]
}
// Budget the complete confirmation command before preview, including quotes and NUL.
export function adoptionSelectionLimit(cliPath = cli, executable = process.execPath, platform = process.platform): number {
  if (platform !== 'win32') return 500
  const command = [executable, cliPath, ...adoptionSelectionArgs([], true), '--require-plan', '--expect', '0'.repeat(64), '--yes', '--json']
  // Quoting every token conservatively covers Node's quoting of these fixed args
  // and Windows file paths (which cannot contain quotes or end in a backslash).
  const fixed = command.reduce((length, token) => length + token.length + 2, 0) + command.length - 1 + 1
  return Math.max(0, Math.min(500, Math.floor((32767 - fixed + 1) / 65)))
}
function workspacePath(...parts: string[]) {
  if (!WORKSPACE) throw bad(503, 'Workspace missing; start with pitbox ui from your workspace')
  assertExternalWorkspace(WORKSPACE, PACKAGE_ROOT)
  return path.join(WORKSPACE, ...parts)
}
export const PATHS = {
  installStatus: () => workspacePath('registry', 'install-status.json'),
  harnessAudit: () => workspacePath('registry', 'harness-audit.json'),
  ingestRaw: () => workspacePath('ingest', 'raw')
}

const ALLOWED_OPERATIONS = new Set(['doctor','edit','registry report', 'harness audit', 'search', 'trigger-audit', 'duplicate-audit', 'requests list', 'requests show', 'requests approve', 'requests deny', 'pack list', 'pack show', 'pack create', 'pack update', 'pack delete', 'remove', 'pack export', 'pack publish', 'provenance set', 'sync', 'sync-all', 'deactivate', 'deactivate-selected', 'activate', 'ingest-from', 'adopt', 'update', 'skill-files', 'skill-file', 'diff'])
const redactPaths = (text: string, workspaceLabel = '<workspace>') => String(redact(text, { root: WORKSPACE, workspaceLabel, homeLabel: '~' }))

export type CliEnvelope = {
  schema_version: 1
  command: string
  ok: boolean
  plan: unknown[]
  actions: unknown[]
  errors: unknown[]
  warnings: unknown[]
  data?: Record<string, any> | null
}

function isEnvelope(value: unknown, command: string): value is CliEnvelope {
  return object(value) && value.schema_version === 1 && typeof value.command === 'string' && (value.command === command || value.command.startsWith(command + ' ')) && typeof value.ok === 'boolean'
    && Array.isArray(value.plan) && Array.isArray(value.actions) && Array.isArray(value.errors) && Array.isArray(value.warnings)
}

const batchOperations = new Set(['sync', 'activate', 'adopt', 'deactivate-selected', 'remove', 'ingest-from', 'sync-all', 'update'])
const intakeRefusalCodes = new Set(['scan-limit', 'invalid-name'])
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
function validBatchItems(value: unknown) {
  return Array.isArray(value) && value.every(item => {
    if (!object(item) || !['succeeded', 'skipped', 'failed'].includes(item.status)) return false
    if (item.skill === undefined && item.source === undefined) return false
    if (item.skill !== undefined && !isSkillName(item.skill) || item.source !== undefined && !nonempty(item.source)
      || item.target !== undefined && !isSkillName(item.target)) return false
    if (item.status === 'succeeded') return item.error === undefined
    const error = item.error
    return object(error) && typeof error.code === 'string' && /^[a-z0-9-]{1,80}$/i.test(error.code)
      && nonempty(error.message) && nonempty(error.hint)
      && (error.skill === undefined || error.skill === item.skill)
      && (error.source === undefined || error.source === item.source)
  })
}

// Only internal, fixed route builders call this; browser input is never an argv array.
// `ui`: the request carried this launch's session secret. `remember: false`: an internal preview, never displayed.
export type RunOptions = { ui?: boolean; remember?: boolean }
export async function runSkillctl(args: string[], timeoutMs = 60000, allowBlockedScan = false, signal?: AbortSignal,
  activationReceipt?: (id: string) => void, activationNames?: string[], { ui = false, remember = true }: RunOptions = {}) {
  if (!WORKSPACE) throw bad(503, 'Workspace missing; start with pitbox ui from your workspace')
  assertExternalWorkspace(WORKSPACE, PACKAGE_ROOT)
  const operation = args[0]
  if (!operation) throw bad(500, 'Missing CLI operation')
  const command = operation + (['registry', 'harness', 'requests', 'pack', 'provenance'].includes(operation) ? ` ${args[1]}` : '')
  if (!ALLOWED_OPERATIONS.has(command) || !args.includes('--json')) throw bad(500, 'Unsupported CLI operation')
  if (['adopt', 'ingest-from', 'update', 'sync', 'sync-all'].includes(command)) {
    args = [...args.filter((arg, index) => arg !== '--severity' && args[index - 1] !== '--severity'), '--severity', 'low']
  }
  // The one-time `ui` confirmation (uiConfirmation.ts): findings need the displayed and still current plan.
  const confirmation = await uiConfirmation(WORKSPACE, args, { ui, stdinNames: activationNames,
    preview: preview => runSkillctl(preview, timeoutMs, true, signal, undefined, activationNames, { remember: false }) })
  try {
    const result = await spawnSkillctl(args, command, operation, timeoutMs, allowBlockedScan, signal, activationReceipt,
      activationNames, confirmation?.env)
    if (remember) rememberDisplayed(args, result.data?.plan_ref, activationNames)
    return result
  } finally { confirmation?.dispose() }
}

// Inherited confirmation variables are never passed on; only a token issued for this run is.
function childEnv(confirmationEnv: Record<string, string> | undefined) {
  const env: NodeJS.ProcessEnv = { ...process.env, PITBOX_ROOT: WORKSPACE, PITBOX_ACTOR: 'pitbox-ui', PITBOX_UI_BRIDGE: '1' }
  delete env.PITBOX_CONFIRMATION
  delete env.PITBOX_REQUEST_APPROVAL
  return { ...env, ...confirmationEnv }
}
async function spawnSkillctl(args: string[], command: string, operation: string, timeoutMs: number, allowBlockedScan: boolean,
  signal: AbortSignal | undefined, activationReceipt: ((id: string) => void) | undefined, activationNames: string[] | undefined,
  confirmationEnv: Record<string, string> | undefined) {
  const externalSignal = signal
  const controller = new AbortController()
  const forwardAbort = () => controller.abort(bad(499, activationReceipt ? 'Activation request closed' : 'Comparison cancelled'))
  signal?.addEventListener('abort', forwardAbort, { once: true })
  if (signal?.aborted) forwardAbort()
  const deadline = setTimeout(() => controller.abort(bad(504, 'CLI timed out; refresh current state before retrying')), timeoutMs)
  signal = controller.signal
  let release: (() => void) | undefined
  let spawned = false
  try {
  release = await acquireLane(operation === 'adopt' ? 'heavy' : 'light', signal)
  return await new Promise<CliEnvelope>((resolve, reject) => {
    const chunks: Buffer[] = []
    let outBytes = 0, errBytes = 0, finished = false
    const child = spawn(process.execPath, [cli, ...args], { cwd: WORKSPACE, env: childEnv(confirmationEnv), shell: false, windowsHide: true,
      stdio: [activationNames ? 'pipe' : 'ignore', 'pipe', 'pipe', ...(activationReceipt ? ['ipc' as const] : [])] })
    spawned = true
    if (activationNames && child.stdin) {
      child.stdin.on('error', () => {}) // The CLI reports failures if it exits before reading the selection.
      child.stdin.end(JSON.stringify(activationNames))
    }
    let killDeadline: ReturnType<typeof setTimeout> | undefined
    const finish = (error?: Error, result?: CliEnvelope) => {
      if (finished) return
      finished = true
      clearTimeout(deadline)
      signal?.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve(result!)
    }
    let stopping = false
    let interruption: Error | undefined
    const cancelActivation = () => { if (child.connected) child.send('cancel-activation', () => {}) }
    if (activationReceipt) child.once('message', value => {
      if (stopping) cancelActivation()
      if (object(value) && typeof value.activationReceipt === 'string') activationReceipt(value.activationReceipt)
    })
    let quarantineDeadline: ReturnType<typeof setTimeout> | undefined
    const stop = (error: Error) => {
      if (stopping) return
      stopping = true
      if (activationReceipt) {
        interruption = error
        cancelActivation()
        return
      }
      chunks.length = 0
      child.kill()
      killDeadline = setTimeout(() => {
        child.kill('SIGKILL')
        quarantineDeadline = setTimeout(() => console.error('Pitbox CLI slot quarantined: child has not closed after termination'), 1000)
      }, 3000)
      finish(error)
    }
    const abort = () => stop(signal!.reason)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) queueMicrotask(abort)

    child.stdout!.on('data', (buf: Buffer) => {
      if (finished) return
      outBytes += buf.length
      if (outBytes > 4 * 1024 * 1024) { stop(bad(502, 'CLI output limit exceeded')); return }
      chunks.push(buf)
    })
    child.stderr!.on('data', (buf: Buffer) => { if (finished) return; errBytes += buf.length; if (errBytes > 256 * 1024) { stop(bad(502, 'CLI diagnostic limit exceeded')) } })
    child.on('error', () => finish(bad(503, 'CLI unavailable')))
    child.on('close', code => {
      clearTimeout(killDeadline)
      clearTimeout(quarantineDeadline)
      release?.()
      if (finished) return
      let payload: unknown
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { finish(interruption || bad(502, 'Invalid CLI response')); return }
      // CLI usage errors report only the top-level command; surface their messages instead of hiding them.
      if (!isEnvelope(payload, command) && !(isEnvelope(payload, operation) && !payload.ok)) { finish(bad(502, 'Unexpected CLI response')); return }
      let items: Array<Record<string, any>> | undefined
      if (batchOperations.has(command) && payload.data && Object.hasOwn(payload.data, 'items')) {
        if (!validBatchItems(payload.data.items)) { finish(bad(502, 'Malformed batch receipt')); return }
        items = payload.data.items = redact(payload.data.items, { root: WORKSPACE, hideUrls: true })
      }
      if (code !== 0 || !payload.ok) {
        // Adoption catalog/strict preview failures are read-only evidence, never apply receipts.
        if (command === 'adopt' && !args.includes('--yes') && args.includes('--all') && payload.errors.length) {
          if (args.includes('--catalog') && payload.data?.catalog_version === 1 && payload.data.complete === false && payload.errors.every((error: any) => error.code === 'discovery-incomplete')) { finish(undefined, payload); return }
          if (allowBlockedScan && args.includes('--sources') && args.includes('--strict') && PLAN_REF_RE.test(payload.data?.plan_ref || '') && payload.errors.every((error: any) => /^scan-/.test(error.code || ''))) { finish(undefined, payload); return }
        }
        if (command === 'ingest-from' && payload.errors.length &&
          payload.errors.every(error => object(error) && intakeRefusalCodes.has(error.code)) &&
          items?.some(item => item.status === 'failed' && intakeRefusalCodes.has(item.error.code))) {
          const eligible = args.includes('--yes')
            ? items.some(item => item.status === 'succeeded') && payload.actions.some(row => object(row) && row.type === 'stage')
            : PLAN_REF_RE.test(payload.data?.plan_ref || '') && payload.plan.some(row => object(row) && row.type === 'stage')
          if (eligible) { finish(undefined, payload); return }
          const diagnostics = items.filter(item => intakeRefusalCodes.has(item.error?.code)).map(item => item.error)
          const { code, message, hint } = diagnostics[0]
          finish(uiError(422, code, message, hint, { items, errors: diagnostics })); return
        }
        // Doctor failures are findings to display, not a failed UI transport.
        if (command === 'doctor' && Array.isArray(payload.data?.checks) && payload.data.checks.every((check: any) => object(check) && ['pass', 'info', 'warn', 'fail'].includes(check.status) && ['id', 'message', 'hint'].every(key => typeof check[key] === 'string'))) { finish(undefined, payload); return }
        // A checked batch can contain useful rows beside failed sources. Never relax apply errors without a receipt.
        if (allowBlockedScan && command === 'update' && args.includes('--all') && args.includes('--check') && !args.includes('--yes') && typeof payload.data?.plan_ref === 'string' && PLAN_REF_RE.test(payload.data.plan_ref)) { finish(undefined, payload); return }
        if (command === 'update' && args.includes('--all') && args.includes('--yes') &&
          payload.data?.cancelled === true && payload.data?.plan_ref === args[args.indexOf('--expect') + 1] &&
          Array.isArray(payload.data.items) && payload.data.items.some((item: any) => item?.status === 'not-run')) { finish(undefined, payload); return }
        if (command === 'update' && args.includes('--yes') && payload.actions.length && (args.includes('--all') || validBatchItems(payload.data?.items))) { finish(undefined, payload); return }
        // Read-only request review must show the findings which block approval.
        if (allowBlockedScan && ['requests approve', 'edit'].includes(command) && !args.includes('--yes') && payload.errors.length && payload.errors.every((error: any) => /^scan-/.test(error.code || ''))) { finish(undefined, payload); return }
        if (command === 'sync-all' && args.includes('--yes') && payload.data?.cancelled === true &&
          typeof payload.data.run_id === 'string' && Array.isArray(payload.data.items) &&
          payload.data.items.some((item: any) => item?.status === 'not-run')) { finish(undefined, payload); return }
        if (['sync-all', 'deactivate-selected'].includes(command) && args.includes('--yes') && payload.actions.length) { finish(undefined, payload); return }
        if (command === 'activate' && args.includes('--yes') && typeof payload.data?.run_id === 'string' && Array.isArray(payload.data?.items) && payload.data.items.length) { finish(undefined, payload); return }
        const errors = payload.errors.slice(0, 10).map((error: unknown) => {
          const detail = object(error) ? error : {}
          const hint = typeof detail.hint === 'string'
            ? redactPaths(detail.hint.replace(/<[^<>]*>|[<>]/g, ''), 'workspace').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 1200)
            : ''
          return {
            ...(typeof detail.code === 'string' && /^[a-z0-9-]{1,80}$/.test(detail.code) ? { code: detail.code } : {}),
            ...(detail.code === 'plan-stale' && isSkillName(detail.skill) ? { skill: detail.skill } : {}),
            message: typeof detail.message === 'string' ? redactPaths(detail.message).slice(0, 1200) : 'CLI rejected the operation',
            ...(hint ? { hint } : {}),
            ...(detail.code === 'workspace-busy' ? { current_operation: detail.current_operation } : {})
          }
        })
        if (errors.some(error => error.code === 'workspace-swapping')) {
          finish(uiError(503, 'workspace-swapping', 'A Skill changed while Pitbox was reading the workspace.', 'Retry shortly.')); return
        }
        const busy = errors.find(error => error.code === 'workspace-busy')
        if (busy) {
          const diagnostic = publicCliDiagnostic(busy)
          finish(uiError(503, diagnostic.code, diagnostic.message, diagnostic.hint, { errors: [diagnostic], current_operation: diagnostic.current_operation })); return
        }
        if (items?.length && items.every((item: any) => item.status === 'failed' && ['invalid-name', 'tool-failed'].includes(item.error.code))) {
          if (!args.includes('--yes') && PLAN_REF_RE.test(payload.data?.plan_ref || '') && payload.plan.length) {
            finish(undefined, payload); return
          }
          const message = 'CLI rejected the operation; check the selected Skills.'
          finish(uiError(422, 'request-failed', message, retryHint, { errors: errors.map(publicCliDiagnostic), items })); return
        }
        const conflicts = command === 'ingest-from' && errors.some(error => ['all-collided', 'strict-collision', 'invalid-name'].includes(error.code || '')) ? importConflicts(payload.data?.conflicts) : undefined
        const stale = errors.some(error => error.code === 'plan-stale')
        const conflict = stale || /plan changed|changed meanwhile|revision|already decided|already approved|already denied/i.test(JSON.stringify(payload.errors))
        finish(bad(conflict ? 409 : 422, 'CLI rejected the operation; refresh and preview again', errors, conflicts,
          stale ? items : undefined, appliedPart(payload, args))); return
      }
      finish(undefined, command === 'requests list' || command === 'requests show' ? { ...payload, data: redact(payload.data, { root: WORKSPACE }) } : payload)
    })
  })
  } finally { clearTimeout(deadline); externalSignal?.removeEventListener('abort', forwardAbort); if (!spawned) release?.() }
}

function denyLocalRequest(code: string, message: string, hint: string): never {
  throw uiError(403, code, message, hint)
}

export function localOnly(event: H3Event, write = false, jsonLimit = 64 * 1024, activationSizeHint?: string) {
  const host = getRequestHeader(event, 'host') || ''
  const address = event.node.req.socket?.remoteAddress
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) || (address && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address))) denyLocalRequest('local-access-only', 'Local access only', 'Open Pitbox in a browser on this device.')
  const site = getRequestHeader(event, 'sec-fetch-site')
  if (site && !['same-origin', 'none'].includes(site)) denyLocalRequest('same-origin-required', 'Same-origin request required', 'Retry from the Pitbox page already open in your browser.')
  if (write) {
    const origin = getRequestHeader(event, 'origin')
    const content = getRequestHeader(event, 'content-type') || ''
    if (origin !== `http://${host}`) denyLocalRequest('same-origin-required', 'Same-origin request required', 'Retry from the Pitbox page already open in your browser.')
    if (!/^(application\/json|multipart\/form-data)(?:;|$)/i.test(content)) throw bad(415, 'Unsupported content type')
    const rawLength = getRequestHeader(event, 'content-length')
    const length = Number(rawLength)
    if (!rawLength || !Number.isInteger(length) || length < 1 || length > (content.startsWith('application/json') ? jsonLimit : MAX_UPLOAD)) {
      // The header chooses only the hint. The same size limit applies to every action.
      const activation = activationSizeHint && getRequestHeader(event, ACTION_INTENT_HEADER) === 'activateBatch'
      throw uiError(413, 'request-too-large', 'Request size limit exceeded', activation ? activationSizeHint : 'Send a smaller request.')
    }
  }
}

// Action bodies are exactly { intent } for a preview and { intent, plan_ref } for an execution.
export async function readIntentBody(event: H3Event, withPlanRef: boolean): Promise<{ intent: unknown; planRef: string }> {
  const body = await readBody(event)
  if (!object(body) || !exact(body, withPlanRef ? ['intent', 'plan_ref'] : ['intent'])) throw uiError(400, 'invalid-intent', withPlanRef ? 'Submit an action and its review reference' : 'Submit an action to review', 'Open the action again in Pitbox.')
  if (withPlanRef && !(typeof body.plan_ref === 'string' && PLAN_REF_RE.test(body.plan_ref))) throw uiError(400, 'invalid-intent', 'Invalid review reference', 'Review the action again before confirming.')
  return { intent: body.intent, planRef: body.plan_ref }
}

export function queryValue(value: unknown, label: string, valid: (v: unknown) => boolean = isSkillName): string {
  if (!valid(value)) throw bad(400, `Invalid ${label}`)
  return value as string
}

// Only the basename ever leaves the server; the full workspace path must not enter a response payload.
export function workspaceName() { return path.basename(WORKSPACE) }

async function readProjection(file: string, started: number) {
  try { assertUnlinkedPath(file) } catch { throw bad(502, 'Unsafe CLI projection') }
  const stat = await fs.lstat(file).catch(() => null)
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > 4 * 1024 * 1024 || stat.mtimeMs < started - 2000) throw bad(502, 'Fresh CLI projection unavailable')
  let data: unknown
  try { data = JSON.parse(await fs.readFile(file, 'utf8')) } catch { throw bad(502, 'Invalid CLI projection') }
  if (!object(data) || !Array.isArray(data.skills) || typeof data.generated !== 'string' || !Number.isFinite(Date.parse(data.generated)) || Date.parse(data.generated) > Date.now() + 60_000 || Date.parse(data.generated) < started - 2000) throw bad(502, 'Stale CLI projection')
  return data
}

type Snapshot<T> = { value?: T; pending?: Promise<T>; dirty?: boolean; epoch: number; version?: string }
// Each server builds every needed projection once before trusting saved reports.
const registrySnapshot: Snapshot<RegistryView> = { epoch: 0, dirty: true }
const auditSnapshot: Snapshot<Record<string, any>> = { epoch: 0, dirty: true }
let workspaceQueue: Promise<unknown> = Promise.resolve()
export function orderedWorkspaceOperation<T>(load: () => Promise<T>): Promise<T> {
  const next = workspaceQueue.then(load)
  workspaceQueue = next.catch(() => {})
  return next
}

async function projectionVersion(file: string) {
  try { assertUnlinkedPath(file) } catch { return undefined }
  const stat = await fs.lstat(file).catch(() => null)
  return stat?.isFile() && !stat.isSymbolicLink() ? stat.mtimeMs + ':' + stat.size : undefined
}

async function snapshot<T>(state: Snapshot<T>, refresh: boolean, file: string, load: () => Promise<T>, stored: () => Promise<T>, usable: (value: T) => boolean = () => true): Promise<T> {
  if (refresh) state.dirty = true
  if (state.pending) {
    const value = await state.pending
    return state.dirty ? snapshot(state, false, file, load, stored, usable) : value
  }
  const pending = (async () => {
    // One follow-up for the latest generation, never a detached old process or
    // an unbounded retry loop under continuing writes. No mutation is retried.
    for (let attempt = 0; attempt < 2; attempt++) {
      const epoch = state.epoch
      const version = await projectionVersion(file)
      if (!state.dirty) {
        if (state.value && version !== undefined && state.version === version && usable(state.value) && state.epoch === epoch) return state.value
        try {
          const value = await stored()
          if (state.epoch !== epoch) continue
          if (!state.dirty && usable(value)) { state.value = value; state.version = version; return value }
        } catch { /* no usable snapshot: generate one */ }
      }
      state.dirty = true
      try {
        const value = state.epoch === epoch ? await load() : undefined
        if (state.epoch !== epoch) continue
        if (value === undefined || !usable(value)) throw bad(502, 'Fresh CLI projection unavailable')
        // Leave the disk version unset: a concurrent publication must be read.
        state.value = value; state.version = undefined; state.dirty = false
        return value
      } catch (cause) {
        if (state.epoch === epoch) throw cause
      }
    }
    throw bad(503, 'Workspace changed during the check. Retry to verify current installations.')
  })()
  state.pending = pending
  try { return await pending }
  finally { if (state.pending === pending) state.pending = undefined }
}

function invalidate(state: Snapshot<unknown>) {
  state.dirty = true
  state.epoch++
}

// Snapshots hold the projection only; staleness is evaluated at read time.
const STALE_AFTER_MS = 5 * 60_000
function isStale(generated: string) {
  const age = Date.now() - Date.parse(generated)
  return !Number.isFinite(age) || age < 0 || age > STALE_AFTER_MS
}

type RegistryView = { generated: string; skills: RegistrySkill[]; load_failures: SkillLoadFailures; tag_vocabulary: TagUsage[]; workspace: { name: string; skillCount: number }; findings_pending?: boolean }

function registryView(data: Record<string, any>): RegistryView {
  const tag_vocabulary = tagVocabulary(data.skills)
  const skills = data.skills.map((stored: RegistrySkill & { upstream_path?: unknown }): RegistrySkill => {
    const skill = { ...stored, labels: normalizeLabels(stored.labels || [], tag_vocabulary) }
    delete skill.upstream_path
    return skill
  })
  return { generated: data.generated, skills, load_failures: data.load_failures || { total: 0, items: [], truncated: false }, tag_vocabulary, workspace: { name: workspaceName(), skillCount: skills.length } }
}

function auditView(data: Record<string, any>) {
  const identity = (location: string) => path.resolve(location).replaceAll('\\', '/').toLowerCase()
  const targets = installTargets()
  const locations = (skill: Record<string, any>): string[] => [...new Set<string>([...(skill.realpaths || []), ...targets.flatMap((target: { id: string; destination: string }) => {
    if (!skill.targets?.[target.id] || ['missing', 'linked'].includes(skill.targets[target.id].kind)) return []
    try { return [realpathSync(path.join(target.destination, skill.name))] } catch { return [] }
  })])]
  return {
    generated: data.generated as string,
    install_targets: targets.map(({ id, label, destination, available, visible_to, linked_to }: { id: string; label: string; destination: string; available: boolean; visible_to: string[]; linked_to?: string }) => ({ id, label, destination, available, visible_to, linked_to })),
    skills: data.skills.map((s: Record<string, any>) => ({ name: s.name, status: s.status, targets: s.targets, kind: s.kind, present: s.present, realpaths: locations(s),
      copies: locations(s).map((location: string) => ({ path: location, tool: targets.find((target: { destination: string }) => identity(target.destination) === identity(path.dirname(location)))?.label || data.storage_groups?.find((group: { destination: string }) => identity(group.destination) === identity(path.dirname(location)))?.label || (s.present || []).join(', ') || 'Installed copy' })),
      also_visible_to: s.also_visible_to, registry: { lifecycle: s.registry?.lifecycle, version: s.registry?.version, path: s.registry?.path }, drift: s.drift })),
    harnesses: data.harnesses,
    storage_groups: data.storage_groups,
    counts: data.counts,
    drift_counts: data.drift_counts
  }
}

async function loadRegistry() {
  const started = Date.now()
  const response = await runSkillctl(['registry', 'report', '--json'])
  if (response.data?.operation_running) return registryView(buildInstallStatus(WORKSPACE))
  if (response.data?.wrote !== 'registry/install-status.json') throw bad(502, 'Unexpected registry projection')
  return registryView(await readProjection(PATHS.installStatus(), started))
}

async function storedRegistry() {
  const data = await readProjection(PATHS.installStatus(), 0)
  if (data.skills.some((skill: Record<string, unknown>) => typeof skill.author !== 'string' || typeof skill.description !== 'string')) throw bad(502, 'Registry projection requires regeneration')
  return registryView(data)
}

// Inbox roots carry their High finding count for the review. Counts are cached by path for one registry
// generation and scanned in the background, so a cold registry read never waits for a full Inbox scan.
// A failed scan caches nothing: the row stays pending and the next request starts a new pass.
const inboxFindings = new Map<string, number>()
let findingsGeneration = ''
let inboxPass: Promise<void> | undefined
export function clearInboxFindings() { inboxFindings.clear(); findingsGeneration = '' }
const inboxRoots = (view: RegistryView) => view.skills.filter(skill => skill.lifecycle === 'inbox' && skill.path?.startsWith('skills/inbox/') && skill.path.split('/').length === 4)
export async function withInboxFindings(view: RegistryView) {
  if (findingsGeneration !== view.generated) { clearInboxFindings(); findingsGeneration = view.generated }
  const apply = () => {
    let pending = false
    for (const skill of inboxRoots(view)) {
      const high = inboxFindings.get(skill.path!)
      if (high === undefined) { pending = true; delete skill.high_findings }
      else skill.high_findings = high
    }
    return pending
  }
  if (!apply()) return Object.assign(view, { findings_pending: false })
  const generation = findingsGeneration
  inboxPass ??= (async () => {
    const roots = inboxRoots(view)
    for (const skill of roots) {
      if (findingsGeneration !== generation) return
      if (inboxFindings.has(skill.path!)) continue
      const scan = await skillScan(skill)
      if ('summary' in scan && findingsGeneration === generation) inboxFindings.set(skill.path!, scan.summary.high)
    }
    const current = new Set(roots.map(skill => skill.path))
    if (findingsGeneration === generation) for (const key of inboxFindings.keys()) if (!current.has(key)) inboxFindings.delete(key)
  })().catch(() => {}).finally(() => { inboxPass = undefined })
  // Small Inboxes finish within the budget; larger ones report findings_pending and the client asks again.
  await Promise.race([inboxPass, new Promise(resolve => setTimeout(resolve, 400))])
  return Object.assign(view, { findings_pending: apply() })
}

export async function registry(refresh = false) {
  const active = readOperationState(WORKSPACE)
  const view = await withInboxFindings(active.operation_running
    ? registrySnapshot.value ?? await storedRegistry().catch(() => registryView(buildInstallStatus(WORKSPACE)))
    : await snapshot(registrySnapshot, refresh, PATHS.installStatus(), loadRegistry, storedRegistry))
  const operation = readOperationState(WORKSPACE)
  return { ...view, stale: !!active.operation_running || !!operation.operation_running || !!registrySnapshot.dirty || isStale(view.generated),
    ...operation, ...(operation.operation_running ? { snapshot_age: Math.max(0, Date.now() - Date.parse(view.generated)) } : {}) }
}

async function loadAudit() {
  const started = Date.now()
  const response = await runSkillctl(['harness', 'audit', '--json'])
  const data = checkedAudit(await readProjection(PATHS.harnessAudit(), started))
  if (response.data?.generated !== data.generated) throw bad(502, 'Audit projection changed during refresh')
  return data
}

function checkedAudit(data: Record<string, any>) {
  if (Array.isArray(data.install_targets) && auditSnapshotIncompatible(data)) {
    throw uiError(503, 'harness-audit-incompatible', 'The saved installation check uses an older list of agents.', 'Retry to run a fresh installation check.')
  }
  if (!Array.isArray(data.install_targets) || auditSnapshotInvalidated(data.started) || Date.parse(data.started) > Date.parse(data.generated)) throw bad(502, 'Audit projection requires a current installation check')
  return data
}

// Manage and the general audit share raw observations, before their different
// display projections. Manage requires a recent observation for its matrix.
export async function auditForManage(refresh = false) {
  return fullAudit(refresh, true)
}
async function fullAudit(refresh: boolean, current = false) {
  const usable = (data: Record<string, any>) => !auditSnapshotIncompatible(data) && !auditSnapshotInvalidated(data.started) && (!current || !isStale(data.generated))
  const view = await snapshot(auditSnapshot, refresh, PATHS.harnessAudit(), loadAudit, async () => checkedAudit(await readProjection(PATHS.harnessAudit(), 0)), usable)
  // A joined display read may have accepted an older snapshot. Re-enter the
  // same coalescer when Manage needs a current observation.
  if (!usable(view)) return snapshot(auditSnapshot, true, PATHS.harnessAudit(), loadAudit, async () => checkedAudit(await readProjection(PATHS.harnessAudit(), 0)), usable)
  return view
}

export async function audit(refresh = false, name?: string, signal?: AbortSignal) {
  if (name) {
    const response = await runSkillctl(['harness', 'audit', '--skill', name, '--json'], 60000, false, signal)
    if (!Array.isArray(response.data?.skills) || !Array.isArray(response.data?.install_targets)) throw bad(502, 'Install target audit unavailable')
    return { ...auditView(response.data!), stale: false, ...readOperationState(WORKSPACE) }
  }
  const view = await fullAudit(refresh)
  const operation = readOperationState(WORKSPACE)
  return { ...auditView(view), stale: !!operation.operation_running || !!auditSnapshot.dirty || auditSnapshotInvalidated(view.started) || isStale(view.generated),
    ...operation, ...(operation.operation_running ? { snapshot_age: Math.max(0, Date.now() - Date.parse(view.generated)) } : {}) }
}

export function updatingSkillError(name: string) {
  const pending = skillSwapPending(WORKSPACE, name)
  if (pending === 'live') return uiError(503, 'skill-swapping', 'This Skill is being updated. Retry in a moment.', 'Retry the Skill read shortly.')
  if (pending === 'interrupted') return uiError(503, 'skill-swapping', 'Interrupted update. The next Pitbox write restores this Skill.', 'Run a Pitbox write to restore it, or run pitbox validate to check the workspace.')
}

export async function skillText(skill: RegistrySkill) {
  if (!isSkillName(skill.name) || typeof skill.path !== 'string' || !/^skills\/(active|inbox|deprecated)\//.test(skill.path) || skill.path.split('/').some(p => p === '..' || p === '.')) throw bad(404, 'Skill source unavailable')
  const root = await fs.realpath(WORKSPACE)
  const file = path.resolve(root, skill.path, 'SKILL.md')
  const real = await fs.realpath(file).catch(() => '')
  const statLink = await fs.lstat(file).catch(() => null)
  if (!real.startsWith(path.join(root, 'skills') + path.sep) || !statLink?.isFile() || statLink.isSymbolicLink()) throw updatingSkillError(skill.name) ?? bad(404, 'Skill source unavailable')
  if (statLink.size > 512 * 1024) throw bad(413, 'Skill document too large')
  return await fs.readFile(real, 'utf8').catch(error => {
    if (error.code === 'ENOENT') throw updatingSkillError(skill.name) ?? bad(404, 'Skill source unavailable')
    throw error
  })
}

// The live scan shown on the Skill page: a pure read of the Skill's own directory, never a `pitbox scan` run,
// so no receipt is recorded and strict-mode receipts stay meaningful.
const MAX_DETAIL_FINDINGS = 50
export async function skillScan(skill: RegistrySkill): Promise<SkillScan> {
  try {
    if (!isSkillName(skill.name) || typeof skill.path !== 'string' || !/^skills\/(active|inbox|deprecated)\//.test(skill.path) || skill.path.split('/').some(p => p === '..' || p === '.')) return { error: 'Skill source unavailable' }
    const root = await fs.realpath(WORKSPACE)
    const dir = path.resolve(root, skill.path)
    const real = await fs.realpath(dir).catch(() => '')
    const statLink = await fs.lstat(dir).catch(() => null)
    if (!real.startsWith(path.join(root, 'skills') + path.sep) || !statLink?.isDirectory() || statLink.isSymbolicLink()) return { error: 'Skill source unavailable' }
    const { findings, summary } = scanSkillBundle(real)
    const scan = {
      summary: { high: summary.high || 0, medium: summary.medium || 0, low: summary.low || 0 },
      findings: findings.slice(0, MAX_DETAIL_FINDINGS).map((finding: { severity: 'high' | 'medium' | 'low'; rule: string; file: string; line: number; excerpt: string }) => ({
        severity: finding.severity, rule: finding.rule, message: finding.excerpt === undefined ? withheldFindingNote : redactPaths(finding.excerpt).slice(0, 400), file: `${skill.path}/${finding.file}`, line: finding.line
      }))
    }
    return findings.length > MAX_DETAIL_FINDINGS ? { ...scan, truncated: true } : scan
  } catch (error) {
    return { error: redactPaths(error instanceof Error ? error.message : 'Scan failed').slice(0, 200) }
  }
}

// Optional restore suggestion from the latest successful deactivation. Reading a bounded tail
// avoids loading an unbounded history; only validated tool IDs leave this local read.
export async function previousTargets(name: string): Promise<string[] | undefined> {
  const file = workspacePath('registry', 'operations.jsonl')
  let handle
  try {
    const stat = await fs.lstat(file)
    if (!stat.isFile() || stat.isSymbolicLink() || await fs.realpath(file) !== file) return
    handle = await fs.open(file, 'r')
    const size = Math.min(stat.size, 512 * 1024)
    const buffer = Buffer.alloc(size)
    await handle.read(buffer, 0, size, stat.size - size)
    for (const line of buffer.toString('utf8').split('\n').reverse()) {
      let row
      try { row = JSON.parse(line) } catch { continue }
      if (row?.command !== 'deactivate' || row.skill !== name || row.result !== 0) continue
      return names(row.harnesses) && row.harnesses.length <= 20 ? [...new Set<string>(row.harnesses)] : undefined
    }
  } catch { /* Missing or unreadable history must not prevent activation. */ }
  finally { await handle?.close() }
}

// The real ingest/raw directory, verified to sit inside the workspace; `create` makes it on first upload.
export async function stagingDir(create = false) {
  const root = await fs.realpath(WORKSPACE)
  if (create) {
    if (await fs.realpath(path.join(root, 'ingest')).catch(() => '') !== path.join(root, 'ingest')) throw bad(400, 'Invalid staging directory')
    await fs.mkdir(PATHS.ingestRaw(), { recursive: true })
  }
  const dir = await fs.realpath(PATHS.ingestRaw()).catch((error: NodeJS.ErrnoException) => {
    if (!create && error.code === 'ENOENT') throw bad(404, 'Staged file unavailable. Upload the file with "Or upload a file" below.')
    throw bad(400, 'Invalid staging directory')
  })
  if (dir !== path.join(root, 'ingest', 'raw')) throw bad(400, 'Invalid staging directory')
  return dir
}

export async function rawSource(source: string) {
  if (/^https:\/\/[^\s]+$/i.test(source)) {
    const url = new URL(source)
    if (url.username || url.password || !['github.com', 'www.github.com', 'raw.githubusercontent.com', 'skills.sh', 'www.skills.sh'].includes(url.hostname) || url.port || source.length > 2048) throw bad(400, 'Unsupported source URL')
    return source
  }
  const filename = source.startsWith('ingest/raw/') ? source.slice('ingest/raw/'.length) : source
  if (!STAGED_NAME_RE.test(filename)) throw bad(400, 'Paste a GitHub or skills.sh link, or upload the file with "Or upload a file" below.')
  const dir = await stagingDir()
  const file = path.join(dir, filename)
  const stat = await fs.lstat(file).catch(() => null)
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > MAX_UPLOAD || await fs.realpath(file) !== file) throw bad(400, 'Staged file unavailable')
  return file
}

// Read the governed manifest, never browser memory or an uploaded archive, to identify completed imports.
// A recorded archive Source must match the bytes of the staged file, so a new archive with the same name stays importable.
export async function importedUploads(skills: RegistrySkill[]) {
  const imported: Record<string, string[]> = {}
  const root = await fs.realpath(WORKSPACE)
  const archiveIds = new Map<string, Promise<string>>()
  const archiveId = (file: string) => {
    if (!archiveIds.has(file)) archiveIds.set(file, fs.readFile(file).then(bytes => 'archive:' + createHash('sha256').update(bytes).digest('hex').slice(0, 16), () => ''))
    return archiveIds.get(file)!
  }
  for (const skill of skills) {
    if (!['active', 'inbox'].includes(skill.lifecycle || '') || !skill.path || !/^skills\/(active|inbox)\//.test(skill.path) || skill.path.split('/').some(part => part === '..' || part === '.')) continue
    const file = path.resolve(root, skill.path, 'skill.yaml')
    const real = await fs.realpath(file).catch(() => '')
    const stat = await fs.lstat(file).catch(() => null)
    if (!real.startsWith(path.join(root, 'skills') + path.sep) || !stat?.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024) continue
    let source: unknown, sourceId: unknown
    try { ({ origin_url: source, source_id: sourceId } = parseYaml(await fs.readFile(real, 'utf8'))?.provenance_meta || {}) } catch { continue }
    if (typeof source !== 'string' || /^https?:/i.test(source)) continue
    const location = path.resolve(root, source)
    if (path.dirname(location) !== path.join(root, 'ingest', 'raw')) continue
    if (typeof sourceId === 'string' && sourceId.startsWith('archive:') && await archiveId(location) !== sourceId) continue
    const name = path.basename(location)
    ;(imported[name] ||= []).push(skill.name)
  }
  return imported
}

function validLabelsMap(value: unknown): value is Record<string, string[]> {
  if (!object(value)) return false
  const entries = Object.entries(value)
  return entries.length > 0 && entries.length <= 500 && entries.every(([name, labels]) => isSkillName(name) && Array.isArray(labels) && labels.length <= 20 && labels.every(label => typeof label === 'string' && label.length <= 40 && !label.startsWith('-') && !label.includes(',')))
}

const supportedActions = new Set<ActionIntent['kind']>([
  'edit', 'editDescription', 'manageInstall', 'manageRemove', 'adoptAll', 'adoptSelected',
  'updateAll', 'replaceDivergent', 'sync', 'deactivate', 'remove', 'unsync', 'activate', 'activateBatch',
  'editLabels', 'ingest', 'keepInstalled', 'adopt', 'requestDecision', 'packCreate', 'packUpdate', 'packDelete', 'packExport', 'packPublish'
])

// Same rule as the CLI publish adapter: owner/name, no shell metacharacters, no dot-only or .git names.
export function isRepoName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 140 && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(value) && !/\/(?:\.+|.*\.git)$/i.test(value)
}

function actionValue(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value.slice(0, 100)) : value === null ? 'null' : typeof value
}

export async function actionArgs(input: unknown): Promise<{ intent: ActionIntent; args: string[]; legacy: boolean }> {
  if (!object(input) || typeof input.kind !== 'string') throw uiError(400, 'invalid-intent', 'Choose an action to review', 'Open the action again in Pitbox.')
  let i = input
  const kind = i.kind
  if (kind === 'edit' || kind === 'editDescription') {
    const value = kind === 'edit' ? i.content : i.description
    // eslint-disable-next-line no-control-regex -- Reject binary control bytes at the edit boundary.
    if (!isSkillName(i.name) || !exact(i, kind === 'edit' ? ['kind', 'name', 'file', 'content'] : ['kind', 'name', 'description']) || typeof value !== 'string' || Buffer.byteLength(value) > 256 * 1024 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw bad(400, 'Invalid bounded text edit')
    if (kind === 'editDescription') {
      if (!value.trim() || value.startsWith('--')) throw bad(400, 'Description must be nonempty text')
      return { intent: i as ActionIntent, args: ['edit', i.name, '--description', value], legacy: true }
    }
    let file: string
    try { file = bundleRelativePath(i.file) } catch { throw bad(400, 'Invalid bundle-relative file path') }
    return { intent: { kind: 'edit', name: i.name, file, content: value }, args: ['edit', i.name, '--file', file], legacy: true }
  }
  const selectedNames: unknown[] | null = ['sync', 'deactivate', 'remove', 'manageInstall', 'manageRemove'].includes(kind) &&
    Array.isArray(i.names) && i.names.length > 0 && i.names.length <= 100 ? i.names : null
  const validNames = selectedNames?.filter(isSkillName) || []
  const usableSelection = selectedNames !== null && new Set(validNames).size === validNames.length
  if (usableSelection && selectedNames.length !== validNames.length) {
    if (selectedNames.length === 1) {
      const diagnostic = selectionDiagnostic(false)
      throw uiError(422, diagnostic.code, diagnostic.message, diagnostic.hint, { items: [rejectedSkillItem(selectedNames[0], isSkillName)] })
    }
    i = { ...i, names: selectedNames.map(name => isSkillName(name) ? name : '.') }
  }
  let args: string[], legacy = false
  if (['manageInstall', 'manageRemove'].includes(kind) && exact(i, ['kind', 'names', 'targets'], kind === 'manageInstall' ? ['activateFirst'] : []) && (i.activateFirst === undefined || i.activateFirst === true) && usableSelection && names(i.targets) && i.targets.every((target: string) => target === 'codex' || knownTarget(target))) {
    args = [kind === 'manageInstall' ? 'sync-all' : 'deactivate-selected', '--skills', i.names.join(','), kind === 'manageInstall' ? '--target' : '--harness', i.targets.map(canonicalTargetId).join(',')]
  } else if (kind === 'adoptAll' && exact(i, ['kind'])) { args = ['adopt', '--all']; legacy = true }
  else if (kind === 'adoptSelected' && exact(i, ['kind', 'sourceIds'], ['acceptFindings']) && validSourceIds(i.sourceIds) && (i.acceptFindings === undefined || typeof i.acceptFindings === 'boolean')) {
    const limit = adoptionSelectionLimit()
    if (i.sourceIds.length > limit) throw bad(400, `Select at most ${limit} units for this installation; choose a smaller batch before review, then reload the catalog for the next batch.`)
    args = adoptionSelectionArgs(i.sourceIds, i.acceptFindings === true); legacy = true
  }
  else if (kind === 'updateAll' && exact(i, ['kind'])) { args = ['update', '--all'] }
  else if (kind === 'sync' && exact(i, ['kind', 'names', 'targets']) && usableSelection && names(i.targets) && i.targets.length <= 20) {
    if (i.names.length === 1 && i.targets.length === 1) { args = ['sync', i.names[0], '--target', i.targets[0]]; legacy = true }
    else args = ['sync-all', '--skills', i.names.join(','), '--target', i.targets.join(',')]
  } else if (kind === 'replaceDivergent' && exact(i, ['kind', 'name', 'target']) && isSkillName(i.name) && knownTarget(i.target)) {
    args = ['sync', i.name, '--target', i.target, '--replace-divergent']; legacy = true
  } else if (kind === 'deactivate' && exact(i, ['kind', 'names']) && usableSelection) {
    if (i.names.length === 1) { args = ['deactivate', i.names[0]]; legacy = true }
    else args = ['deactivate-selected', '--skills', i.names.join(',')]
  } else if (kind === 'remove' && exact(i, ['kind', 'names']) && usableSelection) { args = ['remove', ...i.names]
   } else if (kind === 'unsync' && exact(i, ['kind', 'name', 'target']) && isSkillName(i.name) && isSkillName(i.target)) { args = ['deactivate', i.name, '--harness', i.target]; legacy = true }
  else if (kind === 'activate' && exact(i, ['kind', 'name'])) {
    if (!isSkillName(i.name)) throw uiError(400, 'invalid-selection', `Invalid Skill name ${actionValue(i.name)}`, 'Choose a Skill from Inbox or Skills.')
    args = ['activate', i.name]
  }
  else if (kind === 'activateBatch') {
    const hint = 'Select Skill names or the whole Inbox.'
    if (exact(i, ['kind', 'names'], ['acceptFindings'])) {
      if (!Array.isArray(i.names)) throw uiError(400, 'invalid-selection', `Invalid Skill list ${actionValue(i.names)}`, hint)
      if (i.acceptFindings !== undefined && i.acceptFindings !== true) throw uiError(400, 'invalid-selection', 'Invalid findings acceptance', hint)
      if (!i.names.length) throw uiError(400, 'invalid-selection', 'Select at least one Skill', hint)
      const seen = new Set<string>()
      for (const name of i.names) {
        if (!isSkillName(name)) throw uiError(400, 'invalid-selection', `Invalid Skill name ${actionValue(name)}`, hint)
        if (seen.has(name)) throw uiError(400, 'duplicate-name', `Skill ${actionValue(name)} appears more than once`, 'Select each Skill once.')
        seen.add(name)
      }
      args = ['activate', '--selection-stdin', ...(i.acceptFindings ? ['--accept-findings'] : [])]
    } else if (exact(i, ['kind', 'inbox'])) {
      if (i.inbox !== 'all') throw uiError(400, 'invalid-selection', `Invalid Inbox selection ${actionValue(i.inbox)}`, hint)
      args = ['activate', '--clean-inbox']
    } else throw uiError(400, 'invalid-selection', 'Choose exactly one activation selection', hint)
  }
  else if (kind === 'editLabels' && exact(i, ['kind', 'labels']) && validLabelsMap(i.labels)) args = ['provenance', 'set', '--labels-map', JSON.stringify(i.labels)]
  else if (kind === 'ingest' && exact(i, ['kind', 'source'], ['skill', 'rename', 'acceptFindings']) && (i.acceptFindings === undefined || typeof i.acceptFindings === 'boolean') && typeof i.source === 'string' && (i.skill === undefined || isSkillName(i.skill)) && (i.rename === undefined || isSkillName(i.rename))) {
    const source = await rawSource(i.source)
    if (!/^https:/i.test(source) && !i.skill && !i.rename) {
      const imported = (await importedUploads((await registry()).skills))[path.basename(source)]
      if (imported?.length) throw bad(422, `Already in your workspace as ${imported.join(', ')}. Open the Skill instead of importing again.`)
    }
    args = ['ingest-from', source, ...(i.skill ? ['--skill', i.skill] : []), ...(i.rename ? ['--rename', i.rename] : []), ...(i.acceptFindings ? ['--accept-findings'] : [])]; legacy = true
  }
  else if (kind === 'keepInstalled' && exact(i, ['kind', 'name', 'path']) && isSkillName(i.name)) {
    const row = (await audit(true)).skills.find((skill: { name: string }) => skill.name === i.name)
    if (!row?.registry?.lifecycle) throw bad(400, 'Choose a governed Skill installation')
    const location = await auditedPath(row, i.path)
    args = ['update', i.name, '--from', location, '--no-sync']
  }
  else if (kind === 'adopt' && exact(i, ['kind', 'name'], ['path']) && isSkillName(i.name)) {
    args = ['adopt', i.name]; legacy = true
    if (i.path !== undefined) {
      const row = (await audit(true)).skills.find((skill: { name: string }) => skill.name === i.name)
      if (typeof i.path !== 'string' || row?.status !== 'ungoverned' || !row.realpaths?.includes(i.path)) throw bad(400, 'Choose a currently audited installation path')
      args = ['adopt', '--path', i.path]
    }
  }
  else if (kind === 'requestDecision' && exact(i, ['kind', 'id', 'decision'], ['answers', 'reason', 'acceptFindings']) && (i.acceptFindings === undefined || i.acceptFindings === true && i.decision === 'approve') && typeof i.id === 'string' && idPattern.test(i.id) && ['approve', 'deny'].includes(i.decision) && (i.reason === undefined || i.decision === 'deny' && typeof i.reason === 'string' && i.reason.length <= 1024 && !i.reason.trim().startsWith('--')) && (i.answers === undefined || Array.isArray(i.answers) && i.answers.length <= 30 && i.answers.every((a: unknown) => typeof a === 'string' && a.length <= 500 && !a.includes(',') && !/[\r\n]/.test(a)) && !i.answers.map((answer: string) => answer.trim()).filter(Boolean).join(',').startsWith('--'))) {
    args = ['requests', i.decision, i.id]
    if (i.reason?.trim()) args.push('--reason', i.reason.trim())
    // Answers are positional per question: keep blanks as "No answer" unless every answer is blank.
    const answers = (i.answers || []).map((answer: string) => answer.trim())
    if (answers.some(Boolean)) args.push('--answers', answers.map((answer: string) => answer || 'No answer').join(','))
    if (i.acceptFindings) args.push('--accept-findings')
    legacy = true
  } else if (['packCreate', 'packUpdate', 'packDelete'].includes(kind) && isSkillName(i.name) && (kind === 'packDelete' ? exact(i, ['kind', 'name']) : exact(i, ['kind', 'name', 'members'], ['description']) && names(i.members) && (i.description === undefined || typeof i.description === 'string' && i.description.length <= 1000 && !i.description.startsWith('--')))) {
    args = ['pack', kind.slice(4).toLowerCase(), i.name]
    if (kind !== 'packDelete') args.push('--members', i.members.join(','), '--description', i.description || '')
  } else if ((kind === 'packExport' || kind === 'packPublish') && isSkillName(i.name) && exact(i, kind === 'packExport' ? ['kind', 'name', 'repo'] : ['kind', 'name', 'repo', 'visibility']) && isRepoName(i.repo) && (kind === 'packExport' || ['private', 'public'].includes(i.visibility))) {
    // Private unless the reviewed intent says public; the CLI binds visibility into the plan reference.
    args = ['pack', kind === 'packExport' ? 'export' : 'publish', i.name, '--repo', i.repo, ...(i.visibility === 'public' ? ['--public'] : [])]
  } else if (supportedActions.has(kind)) throw uiError(400, 'invalid-intent', `Invalid fields for ${actionValue(kind)}`, 'Open the action again in Pitbox.')
  else throw uiError(400, 'unknown-action', `Unknown action ${actionValue(kind)}`, 'Open the action again in Pitbox.')
  return { intent: i as ActionIntent, args, legacy }
}

// Manage also reads the on-disk display snapshot. Reject audits started before
// the last UI write, even when no page has mounted the full audit query.
let auditInvalidatedAt = -Infinity
export function auditSnapshotInvalidated(started: unknown) {
  const time = typeof started === 'string' ? Date.parse(started) : NaN
  return !Number.isFinite(time) || time <= auditInvalidatedAt
}

export function refreshAfterAction(kind: ActionIntent['kind']) {
  if (kind.startsWith('pack')) return
  invalidate(registrySnapshot)
  clearInboxFindings()
  invalidate(auditSnapshot)
  auditInvalidatedAt = Date.now()
}

// Accept only current install target IDs (or an alias such as grok-build) and real paths from a fresh local audit.
export function knownTarget(value: unknown): value is string {
  return typeof value === 'string' && isInstallTargetId(canonicalTargetId(value))
}
async function auditedPath(row: { realpaths?: string[] } | undefined, value: unknown) {
  if (typeof value !== 'string' || value.length > 4096 || !row?.realpaths?.includes(value)) throw bad(400, 'Choose a currently audited installation path')
  // Match harnessEntries/auditView: promises.realpath expands Windows 8.3 aliases
  // that realpathSync preserves on Node 22. Keep membership and link checks exact.
  let real: string | null = null
  try { real = realpathSync(value) } catch { /* unavailable audited copy */ }
  if (!real || path.resolve(real) !== path.resolve(value)) throw bad(400, 'Choose an audited realpath')
  return real
}
export async function readCopyDiff(input: Record<string, unknown>, signal?: AbortSignal) {
  const name = queryValue(input.name, 'Skill name')
  if (!exact(input, ['name'], ['target', 'path', 'base']) || Boolean(input.target) === Boolean(input.path) || input.target !== undefined && !knownTarget(input.target)) throw bad(400, 'Choose a known target or an audited path')
  const row = (await audit(true, name, signal)).skills.find((skill: { name: string }) => skill.name === name)
  if (input.base !== undefined) {
    if (input.path === undefined || row?.registry?.lifecycle) throw bad(400, 'Two-copy comparison requires an ungoverned Skill')
    const base = await auditedPath(row, input.base), compared = await auditedPath(row, input.path)
    return { skill: name, workspace: { path: base }, compared: { path: compared }, ...await compareWorker([{ path: compared, sha256: null }, { path: base, sha256: null }], undefined, signal) }
  }
  if (input.path !== undefined) {
    const compared = await auditedPath(row, input.path)
    if (!row?.registry?.lifecycle) return { skill: name, workspace: { path: null }, compared: { path: compared }, ...await compareWorker([{ path: compared, sha256: null }], undefined, signal) }
  }
  const result = await runSkillctl(['diff', name, ...(input.target ? ['--target', input.target as string] : ['--path', input.path as string]), '--json'], 60000, false, signal)
  if (!result.data?.files || result.data.skill !== name) throw bad(502, 'Invalid diff response')
  return result.data
}

export function scanForView(scan: any, limit = MAX_DETAIL_FINDINGS): SkillScan | undefined {
  if (!object(scan) || !object(scan.summary) || !Array.isArray(scan.findings)) return undefined
  return {
    summary: { high: scan.summary.high || 0, medium: scan.summary.medium || 0, low: scan.summary.low || 0 },
    findings: scan.findings.slice(0, limit).map((finding: any) => ({ severity: finding.severity, rule: finding.rule, file: finding.file, line: finding.line,
      message: finding.message || finding.excerpt ? redactPaths(String(finding.message || finding.excerpt)).slice(0, 400) : withheldFindingNote })),
    truncated: scan.findings.length > limit
  }
}
