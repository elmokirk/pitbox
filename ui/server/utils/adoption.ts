import path from 'node:path'
import { compareWorker } from './compare-worker'
import { compareSides } from '../../../scripts/lib/copy-diff.mjs'
import { isSkillName, PLAN_REF_RE } from '#shared/constants'
import { SOURCE_ID_RE } from '#shared/types/adoption'
import type { AdoptionCatalog, AdoptionSource } from '#shared/types/adoption'
import { adoptionSelectionLimit, readCopyDiff, runSkillctl, scanForView } from './pitbox'
import type { CliEnvelope } from './pitbox'

const failure = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
const record = (value: any) => value && typeof value === 'object' && !Array.isArray(value)
// The CLI transport already bounds the response. Project only the catalog fields the UI needs;
// paths are private tooltip/compare data, never error text or general notifications.
let catalogSnapshot: { value: AdoptionCatalog; expires: number } | undefined
let catalogPending: { promise: Promise<AdoptionCatalog>; controller: AbortController; users: number } | undefined
const pairs = new Map<string, { value: ReturnType<typeof compareSides>; expires: number }>()
const CACHE_TTL = 3000
export async function adoptionCatalog(signal?: AbortSignal): Promise<AdoptionCatalog> {
  if (signal?.aborted) throw failure(499, 'Comparison cancelled')
  if (catalogPending?.controller.signal.aborted) catalogPending = undefined
  if (!catalogPending) {
    const controller = new AbortController()
    const pending = { controller, users: 0, promise: loadCatalog(controller.signal).then(value => {
      catalogSnapshot = { value, expires: Date.now() + CACHE_TTL }
      return value
    }).finally(() => { if (catalogPending === pending) catalogPending = undefined }) }
    catalogPending = pending
  }
  const pending = catalogPending
  pending.users++
  return await new Promise<AdoptionCatalog>((resolve, reject) => {
    let settled = false
    const finish = (error?: unknown, value?: AdoptionCatalog) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', abort)
      if (--pending.users === 0 && error) pending.controller.abort()
      if (error) reject(error)
      else resolve(value!)
    }
    const abort = () => finish(failure(499, 'Comparison cancelled'))
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    pending.promise.then(value => finish(undefined, value), error => finish(error))
  })
}
async function loadCatalog(signal?: AbortSignal): Promise<AdoptionCatalog> {
  const { data } = await runSkillctl(['adopt', '--all', '--catalog', '--json'], 120000, false, signal)
  if (!data || data.catalog_version !== 1 || typeof data.complete !== 'boolean' || !Array.isArray(data.units) || !Array.isArray(data.discovery_errors)) throw failure(502, 'Invalid adoption catalog')
  const errors = (value: any) => {
    if (!Array.isArray(value) || value.some(error => !record(error) || typeof error.code !== 'string')) throw failure(502, 'Invalid adoption findings')
    return value.map(error => ({
      code: /^[a-z0-9-]{1,80}$/i.test(error.code) ? error.code : 'inspection-failed',
      message: 'Inspection incomplete; repair the source or leave this unit out.',
      ...(typeof error.harness === 'string' && /^[a-z0-9-]{1,80}$/.test(error.harness) ? { harness: error.harness } : {})
    }))
  }
  // Unsupported external names are display findings, never shortened identities.
  // Include the catalog position so two bad roots cannot share a UI selection key.
  const displayNames = new Map<string, string>()
  data.units.forEach((unit: any, index: number) => {
    if (!record(unit) || typeof unit.name !== 'string') throw failure(502, 'Invalid adoption unit')
    displayNames.set(unit.name, unit.name.length <= 128 ? unit.name : `[Unsupported root name ${index + 1}]`)
  })
  const displayName = (name: string) => name.length <= 128 ? name : '[Unsupported name: over 128 characters]'
  const units = data.units.map((unit: any) => {
    if (typeof unit.divergent !== 'boolean' || !['identical', 'line-endings-only', 'content-differs'].includes(unit.state) || unit.divergent !== (unit.state === 'content-differs') || !(unit.difference === null || typeof unit.difference === 'string') || !Array.isArray(unit.changed_files) || unit.changed_files.length > 50 || unit.changed_files.some((file: any) => !record(file) || typeof file.path !== 'string' || !['changed', 'added', 'removed'].includes(file.kind)) || !Number.isInteger(unit.changed_files_total) || unit.changed_files_total < unit.changed_files.length || !Array.isArray(unit.sources)) throw failure(502, 'Invalid adoption unit')
    const sources: AdoptionSource[] = unit.sources.map((source: any) => {
      if (!record(source) || typeof source.newest !== 'boolean'
        || !(source.source_id === null || typeof source.source_id === 'string' && SOURCE_ID_RE.test(source.source_id))
        || !(source.sha256 === null || typeof source.sha256 === 'string' && SOURCE_ID_RE.test(source.sha256))
        || typeof source.path !== 'string' || source.path.length > 4096
        || !Array.isArray(source.harnesses) || !source.harnesses.every((name: any) => typeof name === 'string' && name.length <= 80)
        || !Array.isArray(source.names) || source.names.some((entry: any) => !record(entry) || typeof entry.name !== 'string' || !['root', 'member'].includes(entry.role))
        || !Array.isArray(source.conflicts) || source.scan_status !== 'pending') throw failure(502, 'Invalid adoption source')
      const conflicts = source.conflicts.map((conflict: any) => {
        // Invalid source names are findings to display, not a reason to hide valid neighbors.
        if (!record(conflict) || !['registry-collision', 'candidate-collision'].includes(conflict.code)
          || typeof conflict.name !== 'string' || !['root', 'member'].includes(conflict.role)
          || conflict.code === 'candidate-collision' && !Array.isArray(conflict.units)
          || conflict.units !== undefined && (!Array.isArray(conflict.units) || !conflict.units.every((name: any) => typeof name === 'string'))) throw failure(502, 'Invalid adoption conflict')
        return { code: conflict.code, name: displayName(conflict.name), role: conflict.role, ...(conflict.units ? { units: conflict.units.map((name: string) => displayNames.get(name) || displayName(name)) } : {}) }
      })
      const findings = errors(source.errors)
      const unsupported = unit.name.length > 128 || source.names.some((entry: any) => entry.name.length > 128)
      if (unsupported && !findings.some(error => error.code === 'invalid-name')) findings.push({ code: 'invalid-name', message: 'Inspection incomplete; repair the source or leave this unit out.' })
      return { newest: source.newest === true, source_id: unsupported ? null : source.source_id, path: source.path, sha256: unsupported ? null : source.sha256, harnesses: source.harnesses, names: source.names.map(({ name, role }: any) => ({ name: displayName(name), role })), conflicts, errors: findings, scan_status: 'pending' }
    })
    return { state: unit.state, difference: unit.difference, changed_files: unit.changed_files, changed_files_total: unit.changed_files_total, name: displayNames.get(unit.name)!, divergent: unit.divergent, sources }
  })
  return { catalog_version: 1, selection_limit: adoptionSelectionLimit(), complete: data.complete, discovery_errors: errors(data.discovery_errors), units }
}

export async function adoptionCompare(query: Record<string, unknown>, signal?: AbortSignal) {
  if (!Object.keys(query).every(key => ['sourceId', 'baseId'].includes(key)) || typeof query.sourceId !== 'string' || !SOURCE_ID_RE.test(query.sourceId) || query.baseId !== undefined && (typeof query.baseId !== 'string' || !SOURCE_ID_RE.test(query.baseId))) throw failure(400, 'Choose catalog source IDs for comparison')
  if (signal?.aborted) throw failure(499, 'Comparison cancelled')
  const catalog = catalogSnapshot && catalogSnapshot.expires > Date.now() ? catalogSnapshot.value : await adoptionCatalog(signal)
  const unit = catalog.units.find(unit => unit.sources.some(source => source.source_id === query.sourceId))
  const source = unit?.sources.find(source => source.source_id === query.sourceId)
  const base = query.baseId ? unit?.sources.find(source => source.source_id === query.baseId) : undefined
  if (!source || source.errors.length || query.baseId && (!base || base.errors.length) || !unit || !isSkillName(unit.name)) throw failure(422, 'Source unavailable or invalid; choose another catalog copy')
  // The existing audit identifies installations by folder name. Never bypass that check.
  if ([source, ...(base ? [base] : [])].some(copy => path.basename(copy.path) !== unit.name)) throw failure(422, 'Installed folder and Skill name differ; comparison requires matching audited names. Inspect this source locally or choose another copy.')
  const key = `${base?.source_id}:${base?.sha256}:${source.source_id}:${source.sha256}`
  const cached = pairs.get(key)
  const value = await compareWorker([source, ...(base ? [base] : [])], cached && cached.expires > Date.now() ? cached.value : undefined, signal, !base)
  if (!base) return await readCopyDiff({ name: unit.name, path: source.path }, signal)
  if (!cached || cached.expires <= Date.now()) {
    if (pairs.size >= 64) pairs.delete(pairs.keys().next().value!)
    pairs.set(key, { value, expires: Date.now() + CACHE_TTL })
  }
  return { skill: unit.name, workspace: { path: base?.path || null }, compared: { path: source.path }, ...value }

}

export function adoptionPreview(result: CliEnvelope, acceptFindings = false) {
  const planRef = result.data?.plan_ref
  if (typeof planRef !== 'string' || !PLAN_REF_RE.test(planRef)) throw failure(502, 'CLI returned no verifiable adoption plan')
  const plan = result.plan.map(entry => {
    const row = entry as Record<string, any>
    // Exact source locations belong to the catalog tooltips and protected comparison.
    const visible = { ...row }
    delete visible.source_path
    const findingsOnly = (node: Record<string, any>): Record<string, any> => {
      const scan = scanForView(node.scan, Infinity)
      return { ...node, scan: scan && 'findings' in scan ? { ...scan, findings: scan.findings.map(finding => ({ ...finding, message: finding.message.replace(/[\p{Cc}]/gu, ' ') })) } : scan,
        ...(Array.isArray(node.members) ? { members: node.members.map(findingsOnly) } : {}) }
    }
    return findingsOnly(visible)
  })
  const skipped = (result.data?.skipped || []).map((item: any) => ({ name: item.name, reason: item.reason }))
  return { plan, warnings: result.warnings.filter((warning: any) => warning.type !== 'scan-finding'), plan_ref: planRef, blocked: !result.ok || result.errors.length > 0 || (!acceptFindings && plan.some(row => row.scan && 'summary' in row.scan && row.scan.summary.high > 0)), adoption: { adoptable: result.data?.selected || 0, skipped, remaining: result.data?.remaining || 0 } }
}
