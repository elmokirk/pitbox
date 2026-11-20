import { compareWorker } from './compare-worker'
import { acquireLane } from './cli-lanes'
import { spawn } from 'node:child_process'
import { assertExternalWorkspace } from '../../../scripts/lib/workspace-boundary.mjs'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { resolveWorkspace } from '../../../scripts/lib/workspace-root.mjs'
import { fileURLToPath } from 'node:url'
import { readFileSync, realpathSync } from 'node:fs'
import type { H3Event } from 'h3'
import type { ActionIntent, RegistrySkill, SkillScan, TagUsage, SkillLoadFailures } from '#shared/types/pitbox'
import { normalizeLabels, tagVocabulary } from '../../../scripts/lib/labels.mjs'
import { isSkillName, MAX_UPLOAD, PLAN_REF_RE, STAGED_NAME_RE } from '#shared/constants'
import { installTargets, isInstallTargetId } from '../../../scripts/lib/harness-paths.mjs'
import { assertUnlinkedPath } from '../../../scripts/lib/copy-diff.mjs'
import { scanSkillBundle } from '../../../scripts/lib/skill-scan.mjs'
import { parse as parseYaml } from 'yaml'
import { bundleRelativePath } from '../../../scripts/lib/skill-files.mjs'
import { importConflicts, type ImportConflicts } from '#shared/importConflicts'
import { validSourceIds } from '#shared/types/adoption'

const bad = (statusCode: number, statusMessage: string, errors?: Array<{ message: string; code?: string }>, conflicts?: ImportConflicts) => createError({ statusCode, statusMessage, ...(errors ? { data: { errors, ...(conflicts ? { conflicts } : {}) } } : {}) })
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
    try { if (JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).name === 'pitbox') return dir } catch { /* keep walking */ }
  }
  throw new Error('Pitbox package unavailable')
}
export const PACKAGE_ROOT = packageRoot()
const cli = path.join(PACKAGE_ROOT, 'scripts', 'skillctl.mjs')
export function adoptionSelectionArgs(sourceIds: string[]): string[] {
  return ['adopt', '--all', '--sources', sourceIds.join(','), '--strict']
}
// Budget the complete confirmation command before preview, including quotes and NUL.
export function adoptionSelectionLimit(cliPath = cli, executable = process.execPath, platform = process.platform): number {
  if (platform !== 'win32') return 500
  const command = [executable, cliPath, ...adoptionSelectionArgs([]), '--require-plan', '--expect', '0'.repeat(64), '--yes', '--json']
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

const ALLOWED_OPERATIONS = new Set(['doctor','edit','registry report', 'harness audit', 'search', 'trigger-audit', 'duplicate-audit', 'requests list', 'requests show', 'requests approve', 'requests deny', 'pack list', 'pack show', 'pack create', 'pack update', 'pack delete', 'provenance set', 'sync', 'sync-all', 'deactivate', 'deactivate-selected', 'activate', 'ingest-from', 'adopt', 'update', 'skill-files', 'skill-file', 'diff'])
// CLI messages are forwarded to the browser; keep machine-specific prefixes out of them.
function redactPaths(text: string) {
  const slashed = (dir: string) => dir.replaceAll('\\', '/')
  return [WORKSPACE, slashed(WORKSPACE)].reduce((out, dir) => out.replaceAll(dir, '<workspace>'), text)
    .replaceAll(homedir(), '~').replaceAll(slashed(homedir()), '~')
}

// The envelope every pitbox command prints with --json; `data` is validated by each route.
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

// Only internal, fixed route builders call this; browser input is never an argv array.
export async function runSkillctl(args: string[], timeoutMs = 60000, allowBlockedScan = false, signal?: AbortSignal) {
  if (!WORKSPACE) throw bad(503, 'Workspace missing; start with pitbox ui from your workspace')
  assertExternalWorkspace(WORKSPACE, PACKAGE_ROOT)
  const operation = args[0]
  if (!operation) throw bad(500, 'Missing CLI operation')
  const command = operation + (['registry', 'harness', 'requests', 'pack', 'provenance'].includes(operation) ? ` ${args[1]}` : '')
  if (!ALLOWED_OPERATIONS.has(command) || !args.includes('--json')) throw bad(500, 'Unsupported CLI operation')
  if (['adopt', 'ingest-from', 'update', 'sync', 'sync-all'].includes(command)) args = [...args.filter((arg, index) => arg !== '--severity' && args[index - 1] !== '--severity'), '--severity', 'low']
  const externalSignal = signal
  const controller = new AbortController()
  const forwardAbort = () => controller.abort(bad(499, 'Comparison cancelled'))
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
    const child = spawn(process.execPath, [cli, ...args], { cwd: WORKSPACE, env: { ...process.env, PITBOX_ROOT: WORKSPACE, PITBOX_ACTOR: 'pitbox-ui', PITBOX_UI_BRIDGE: '1' }, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    spawned = true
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
    let quarantineDeadline: ReturnType<typeof setTimeout> | undefined
    const stop = (error: Error) => {
      if (stopping) return
      stopping = true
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

    child.stdout.on('data', (buf: Buffer) => {
      if (finished) return
      outBytes += buf.length
      if (outBytes > 4 * 1024 * 1024) { stop(bad(502, 'CLI output limit exceeded')); return }
      chunks.push(buf)
    })
    child.stderr.on('data', (buf: Buffer) => { if (finished) return; errBytes += buf.length; if (errBytes > 256 * 1024) { stop(bad(502, 'CLI diagnostic limit exceeded')) } })
    child.on('error', () => finish(bad(503, 'CLI unavailable')))
    child.on('close', code => {
      clearTimeout(killDeadline)
      clearTimeout(quarantineDeadline)
      release?.()
      if (finished) return
      let payload: unknown
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { finish(bad(502, 'Invalid CLI response')); return }
      // CLI usage errors report only the top-level command; surface their messages instead of hiding them.
      if (!isEnvelope(payload, command) && !(isEnvelope(payload, operation) && !payload.ok)) { finish(bad(502, 'Unexpected CLI response')); return }
      if (code !== 0 || !payload.ok) {
        // Adoption catalog/strict preview failures are read-only evidence, never apply receipts.
        if (command === 'adopt' && !args.includes('--yes') && args.includes('--all') && payload.errors.length) {
          if (args.includes('--catalog') && payload.data?.catalog_version === 1 && payload.data.complete === false && payload.errors.every((error: any) => error.code === 'discovery-incomplete')) { finish(undefined, payload); return }
          if (allowBlockedScan && args.includes('--sources') && args.includes('--strict') && PLAN_REF_RE.test(payload.data?.plan_ref || '') && payload.errors.every((error: any) => /^scan-/.test(error.code || ''))) { finish(undefined, payload); return }
        }
        // Doctor failures are findings to display, not a failed UI transport.
        if (command === 'doctor' && Array.isArray(payload.data?.checks) && payload.data.checks.every((check: any) => object(check) && ['pass', 'info', 'warn', 'fail'].includes(check.status) && ['id', 'message', 'hint'].every(key => typeof check[key] === 'string'))) { finish(undefined, payload); return }
        // A checked batch can contain useful rows beside failed sources. Never relax apply errors without a receipt.
        if (allowBlockedScan && command === 'update' && args.includes('--all') && args.includes('--check') && !args.includes('--yes') && typeof payload.data?.plan_ref === 'string' && PLAN_REF_RE.test(payload.data.plan_ref)) { finish(undefined, payload); return }
        if (command === 'update' && args.includes('--all') && args.includes('--yes') && payload.actions.length) { finish(undefined, payload); return }
        // Read-only request review must show the findings which block approval.
        if (allowBlockedScan && ['requests approve', 'edit'].includes(command) && !args.includes('--yes') && payload.errors.length && payload.errors.every((error: any) => /^scan-/.test(error.code || ''))) { finish(undefined, payload); return }
        if (['sync-all', 'deactivate-selected'].includes(command) && args.includes('--yes') && payload.actions.length) { finish(undefined, payload); return }
        const errors = payload.errors.slice(0, 10).map((error: unknown) => ({
          ...(object(error) && typeof error.code === 'string' && /^[a-z0-9-]{1,80}$/.test(error.code) ? { code: error.code } : {}),
          message: object(error) && typeof error.message === 'string' ? redactPaths(error.message).slice(0, 1200) : 'CLI rejected the operation'
        }))
        if (errors.some(error => error.code === 'workspace-busy')) { finish(bad(503, 'Another Pitbox operation is using the workspace. Retry the check shortly.', errors)); return }
        const conflicts = command === 'ingest-from' && errors.some(error => ['all-collided', 'strict-collision', 'invalid-name'].includes(error.code || '')) ? importConflicts(payload.data?.conflicts) : undefined
        finish(bad(/plan changed|changed meanwhile|revision|already decided|already approved|already denied/i.test(JSON.stringify(payload.errors)) ? 409 : 422, 'CLI rejected the operation; refresh and preview again', errors, conflicts)); return
      }
      finish(undefined, payload)
    })
  })
  } finally { clearTimeout(deadline); externalSignal?.removeEventListener('abort', forwardAbort); if (!spawned) release?.() }
}

export function localOnly(event: H3Event, write = false, jsonLimit = 64 * 1024) {
  const host = getRequestHeader(event, 'host') || ''
  const address = event.node.req.socket?.remoteAddress
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) || (address && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address))) throw bad(403, 'Local access only')
  const site = getRequestHeader(event, 'sec-fetch-site')
  if (site && !['same-origin', 'none'].includes(site)) throw bad(403, 'Same-origin request required')
  if (write) {
    const origin = getRequestHeader(event, 'origin')
    const content = getRequestHeader(event, 'content-type') || ''
    if (origin !== `http://${host}`) throw bad(403, 'Same-origin request required')
    if (!/^(application\/json|multipart\/form-data)(?:;|$)/i.test(content)) throw bad(415, 'Unsupported content type')
    const rawLength = getRequestHeader(event, 'content-length')
    const length = Number(rawLength)
    if (!rawLength || !Number.isInteger(length) || length < 1 || length > (content.startsWith('application/json') ? jsonLimit : MAX_UPLOAD)) throw bad(413, 'Request size limit exceeded')
  }
}

// Action bodies are exactly { intent } for a preview and { intent, plan_ref } for an execution.
export async function readIntentBody(event: H3Event, withPlanRef: boolean): Promise<{ intent: unknown; planRef: string }> {
  const body = await readBody(event)
  if (!object(body) || !exact(body, withPlanRef ? ['intent', 'plan_ref'] : ['intent'])) throw bad(400, withPlanRef ? 'Invalid execution body' : 'Invalid preview body')
  if (withPlanRef && !(typeof body.plan_ref === 'string' && PLAN_REF_RE.test(body.plan_ref))) throw bad(400, 'Invalid execution body')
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
// Both full projections take the same exclusive CLI lock. Order only these
// rebuilds in this server; external operations retain their normal Busy refusal.
let projectionQueue: Promise<unknown> = Promise.resolve()
function orderedProjection<T>(load: () => Promise<T>): Promise<T> {
  const next = projectionQueue.then(load)
  projectionQueue = next.catch(() => {})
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
        const value = await orderedProjection(async () => state.epoch === epoch ? load() : undefined)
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

type RegistryView = { generated: string; skills: RegistrySkill[]; load_failures: SkillLoadFailures; tag_vocabulary: TagUsage[]; workspace: { name: string; skillCount: number } }

function registryView(data: Record<string, any>): RegistryView {
  const tag_vocabulary = tagVocabulary(data.skills)
  const skills = data.skills.map((skill: RegistrySkill) => ({ ...skill, labels: normalizeLabels(skill.labels || [], tag_vocabulary) }))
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
  if (response.data?.wrote !== 'registry/install-status.json') throw bad(502, 'Unexpected registry projection')
  return registryView(await readProjection(PATHS.installStatus(), started))
}

async function storedRegistry() {
  const data = await readProjection(PATHS.installStatus(), 0)
  if (data.skills.some((skill: Record<string, unknown>) => typeof skill.author !== 'string' || typeof skill.description !== 'string')) throw bad(502, 'Registry projection requires regeneration')
  return registryView(data)
}

export async function registry(refresh = false) {
  const view = await snapshot(registrySnapshot, refresh, PATHS.installStatus(), loadRegistry, storedRegistry)
  return { ...view, stale: !!registrySnapshot.dirty || isStale(view.generated) }
}

async function loadAudit() {
  const started = Date.now()
  const response = await runSkillctl(['harness', 'audit', '--json'])
  const data = await readProjection(PATHS.harnessAudit(), started)
  if (response.data?.generated !== data.generated) throw bad(502, 'Audit projection changed during refresh')
  return checkedAudit(data)
}

function checkedAudit(data: Record<string, any>) {
  if (!Array.isArray(data.install_targets) || auditSnapshotInvalidated(data.started) || Date.parse(data.started) > Date.parse(data.generated)) throw bad(502, 'Audit projection requires a current installation check')
  return data
}

// Manage and the general audit share raw observations, before their different
// display projections. Manage requires a recent observation for its matrix.
export async function auditForManage(refresh = false) {
  return fullAudit(refresh, true)
}
async function fullAudit(refresh: boolean, current = false) {
  const usable = (data: Record<string, any>) => !auditSnapshotInvalidated(data.started) && (!current || !isStale(data.generated))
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
    return { ...auditView(response.data!), stale: false }
  }
  const view = await fullAudit(refresh)
  return { ...auditView(view), stale: !!auditSnapshot.dirty || auditSnapshotInvalidated(view.started) || isStale(view.generated) }
}

export async function skillText(skill: RegistrySkill) {
  if (!isSkillName(skill.name) || typeof skill.path !== 'string' || !/^skills\/(active|in-progress|deprecated)\//.test(skill.path) || skill.path.split('/').some(p => p === '..' || p === '.')) throw bad(404, 'Skill source unavailable')
  const root = await fs.realpath(WORKSPACE)
  const file = path.resolve(root, skill.path, 'SKILL.md')
  const real = await fs.realpath(file).catch(() => '')
  const statLink = await fs.lstat(file).catch(() => null)
  if (!real.startsWith(path.join(root, 'skills') + path.sep) || !statLink?.isFile() || statLink.isSymbolicLink()) throw bad(404, 'Skill source unavailable')
  const stat = await fs.stat(real)
  if (stat.size > 512 * 1024) throw bad(413, 'Skill document too large')
  return await fs.readFile(real, 'utf8')
}

// The live scan shown on the Skill page: a pure read of the Skill's own directory, never a `pitbox scan` run,
// so no receipt is recorded and strict-mode receipts stay meaningful.
const MAX_DETAIL_FINDINGS = 50
export async function skillScan(skill: RegistrySkill): Promise<SkillScan> {
  try {
    if (!isSkillName(skill.name) || typeof skill.path !== 'string' || !/^skills\/(active|in-progress|deprecated)\//.test(skill.path) || skill.path.split('/').some(p => p === '..' || p === '.')) return { error: 'Skill source unavailable' }
    const root = await fs.realpath(WORKSPACE)
    const dir = path.resolve(root, skill.path)
    const real = await fs.realpath(dir).catch(() => '')
    const statLink = await fs.lstat(dir).catch(() => null)
    if (!real.startsWith(path.join(root, 'skills') + path.sep) || !statLink?.isDirectory() || statLink.isSymbolicLink()) return { error: 'Skill source unavailable' }
    const { findings, summary } = scanSkillBundle(real)
    const scan = {
      summary: { high: summary.high || 0, medium: summary.medium || 0, low: summary.low || 0 },
      findings: findings.slice(0, MAX_DETAIL_FINDINGS).map((finding: { severity: 'high' | 'medium' | 'low'; rule: string; file: string; line: number; excerpt: string }) => ({
        severity: finding.severity, rule: finding.rule, message: redactPaths(finding.excerpt).slice(0, 400), file: `${skill.path}/${finding.file}`, line: finding.line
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
export async function importedUploads(skills: RegistrySkill[]) {
  const imported: Record<string, string[]> = {}
  const root = await fs.realpath(WORKSPACE)
  for (const skill of skills) {
    if (!['active', 'in-progress'].includes(skill.lifecycle || '') || !skill.path || !/^skills\/(active|in-progress)\//.test(skill.path) || skill.path.split('/').some(part => part === '..' || part === '.')) continue
    const file = path.resolve(root, skill.path, 'skill.yaml')
    const real = await fs.realpath(file).catch(() => '')
    const stat = await fs.lstat(file).catch(() => null)
    if (!real.startsWith(path.join(root, 'skills') + path.sep) || !stat?.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024) continue
    let source: unknown
    try { source = parseYaml(await fs.readFile(real, 'utf8'))?.provenance_meta?.origin_url } catch { continue }
    if (typeof source !== 'string' || /^https?:/i.test(source)) continue
    const location = path.resolve(root, source)
    if (path.dirname(location) !== path.join(root, 'ingest', 'raw')) continue
    const name = path.basename(location)
    ;(imported[name] ||= []).push(skill.name)
  }
  return imported
}

// Tags per Skill for `provenance set --labels-map`; the CLI re-validates every tag.
function validLabelsMap(value: unknown): value is Record<string, string[]> {
  if (!object(value)) return false
  const entries = Object.entries(value)
  return entries.length > 0 && entries.length <= 500 && entries.every(([name, labels]) => isSkillName(name) && Array.isArray(labels) && labels.length <= 20 && labels.every(label => typeof label === 'string' && label.length <= 40 && !label.startsWith('-') && !label.includes(',')))
}

export async function actionArgs(input: unknown): Promise<{ intent: ActionIntent; args: string[]; legacy: boolean }> {
  if (!object(input) || typeof input.kind !== 'string') throw bad(400, 'Invalid action intent')
  const i = input, kind = i.kind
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
  let args: string[], legacy = false
  if (['manageInstall', 'manageRemove'].includes(kind) && exact(i, ['kind', 'names', 'targets'], kind === 'manageInstall' ? ['activateFirst'] : []) && (i.activateFirst === undefined || i.activateFirst === true) && names(i.names) && names(i.targets) && i.targets.every((target: string) => ['claude-code', 'agents', 'codex', 'pi', 'opencode', 'cursor', 'github-copilot'].includes(target))) {
    args = [kind === 'manageInstall' ? 'sync-all' : 'deactivate-selected', '--skills', i.names.join(','), kind === 'manageInstall' ? '--target' : '--harness', i.targets.join(',')]
  } else if (kind === 'adoptAll' && exact(i, ['kind'])) { args = ['adopt', '--all']; legacy = true }
  else if (kind === 'adoptSelected' && exact(i, ['kind', 'sourceIds']) && validSourceIds(i.sourceIds)) {
    const limit = adoptionSelectionLimit()
    if (i.sourceIds.length > limit) throw bad(400, `Select at most ${limit} units for this installation; choose a smaller batch before review, then reload the catalog for the next batch.`)
    args = adoptionSelectionArgs(i.sourceIds); legacy = true
  }
  else if (kind === 'updateAll' && exact(i, ['kind'])) { args = ['update', '--all'] }
  else if (kind === 'sync' && exact(i, ['kind', 'names', 'targets']) && names(i.names) && names(i.targets) && i.targets.length <= 20) {
    // Use the selected-batch CLI for multiple names or targets; no simulated batch loop.
    if (i.names.length === 1 && i.targets.length === 1) { args = ['sync', i.names[0], '--target', i.targets[0]]; legacy = true }
    else args = ['sync-all', '--skills', i.names.join(','), '--target', i.targets.join(',')]
  } else if (kind === 'replaceDivergent' && exact(i, ['kind', 'name', 'target']) && isSkillName(i.name) && knownTarget(i.target)) {
    args = ['sync', i.name, '--target', i.target, '--replace-divergent']; legacy = true
  } else if (kind === 'deactivate' && exact(i, ['kind', 'names']) && names(i.names)) {
    if (i.names.length === 1) { args = ['deactivate', i.names[0]]; legacy = true }
    else args = ['deactivate-selected', '--skills', i.names.join(',')]
   } else if (kind === 'unsync' && exact(i, ['kind', 'name', 'target']) && isSkillName(i.name) && isSkillName(i.target)) { args = ['deactivate', i.name, '--harness', i.target]; legacy = true }
   else if (kind === 'activate' && exact(i, ['kind', 'name']) && isSkillName(i.name)) args = ['activate', i.name]
  else if (kind === 'editLabels' && exact(i, ['kind', 'labels']) && validLabelsMap(i.labels)) args = ['provenance', 'set', '--labels-map', JSON.stringify(i.labels)]
  else if (kind === 'ingest' && exact(i, ['kind', 'source'], ['skill', 'rename']) && typeof i.source === 'string' && (i.skill === undefined || isSkillName(i.skill)) && (i.rename === undefined || isSkillName(i.rename))) {
    const source = await rawSource(i.source)
    if (!/^https:/i.test(source) && !i.skill && !i.rename) {
      const imported = (await importedUploads((await registry()).skills))[path.basename(source)]
      if (imported?.length) throw bad(422, `Already in your workspace as ${imported.join(', ')}. Open the Skill instead of importing again.`)
    }
    args = ['ingest-from', source, ...(i.skill ? ['--skill', i.skill] : []), ...(i.rename ? ['--rename', i.rename] : [])]; legacy = true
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
      // The CLI accepts either an installed name or --path, never both.
      args = ['adopt', '--path', i.path]
    }
  }
  else if (kind === 'requestDecision' && exact(i, ['kind', 'id', 'decision'], ['answers', 'reason']) && typeof i.id === 'string' && idPattern.test(i.id) && ['approve', 'deny'].includes(i.decision) && (i.reason === undefined || i.decision === 'deny' && typeof i.reason === 'string' && i.reason.length <= 1024 && !i.reason.trim().startsWith('--')) && (i.answers === undefined || Array.isArray(i.answers) && i.answers.length <= 30 && i.answers.every((a: unknown) => typeof a === 'string' && a.length <= 500 && !a.includes(',') && !/[\r\n]/.test(a)) && !i.answers.map((answer: string) => answer.trim()).filter(Boolean).join(',').startsWith('--'))) {
    args = ['requests', i.decision, i.id]
    if (i.reason?.trim()) args.push('--reason', i.reason.trim())
    // Answers are positional per question: keep blanks as "No answer" unless every answer is blank.
    const answers = (i.answers || []).map((answer: string) => answer.trim())
    if (answers.some(Boolean)) args.push('--answers', answers.map((answer: string) => answer || 'No answer').join(','))
    legacy = true
  } else if (['packCreate', 'packUpdate', 'packDelete'].includes(kind) && isSkillName(i.name) && (kind === 'packDelete' ? exact(i, ['kind', 'name']) : exact(i, ['kind', 'name', 'members'], ['description']) && names(i.members) && (i.description === undefined || typeof i.description === 'string' && i.description.length <= 1000 && !i.description.startsWith('--')))) {
    args = ['pack', kind.slice(4).toLowerCase(), i.name]
    if (kind !== 'packDelete') args.push('--members', i.members.join(','), '--description', i.description || '')
  } else throw bad(400, 'Invalid action intent')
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
  invalidate(auditSnapshot)
  auditInvalidatedAt = Date.now()
}

// Accept only current install target IDs and real paths from a fresh local audit.
export function knownTarget(value: unknown): value is string {
  return typeof value === 'string' && isInstallTargetId(value)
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

export function scanForView(scan: any): SkillScan | undefined {
  if (!object(scan) || !object(scan.summary) || !Array.isArray(scan.findings)) return undefined
  return {
    summary: { high: scan.summary.high || 0, medium: scan.summary.medium || 0, low: scan.summary.low || 0 },
    findings: scan.findings.slice(0, 50).map((finding: any) => ({ severity: finding.severity, rule: finding.rule, file: finding.file, line: finding.line, message: redactPaths(String(finding.message || finding.excerpt || '')).slice(0, 400) })),
    truncated: scan.findings.length > 50
  }
}
