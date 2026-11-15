import path from 'node:path'
import { isSkillName, PLAN_REF_RE } from '#shared/constants'
import { SOURCE_ID_RE } from '#shared/types/adoption'
import type { AdoptionCatalog, AdoptionSource } from '#shared/types/adoption'
import { adoptionSelectionLimit, readCopyDiff, runSkillctl, scanForView } from './pitbox'
import type { CliEnvelope } from './pitbox'

const failure = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
const record = (value: any) => value && typeof value === 'object' && !Array.isArray(value)
// The CLI transport already bounds the response. Project only the catalog fields the UI needs;
// paths are private tooltip/compare data, never error text or general notifications.
export async function adoptionCatalog(): Promise<AdoptionCatalog> {
  const { data } = await runSkillctl(['adopt', '--all', '--catalog', '--json'], 120000)
  if (!data || data.catalog_version !== 1 || typeof data.complete !== 'boolean' || !Array.isArray(data.units) || !Array.isArray(data.discovery_errors)) throw failure(502, 'Invalid adoption catalog')
  const errors = (value: any) => {
    if (!Array.isArray(value) || value.some(error => !record(error) || typeof error.code !== 'string')) throw failure(502, 'Invalid adoption findings')
    return value.map(error => ({
      code: /^[a-z0-9-]{1,80}$/i.test(error.code) ? error.code : 'inspection-failed',
      message: error.code === 'invalid-name' ? 'Invalid root or member name: use a supported name of at most 128 characters, or leave this whole unit out.' : 'Inspection incomplete; repair the source or leave this unit out.',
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
    if (typeof unit.divergent !== 'boolean' || !Array.isArray(unit.sources)) throw failure(502, 'Invalid adoption unit')
    const sources: AdoptionSource[] = unit.sources.map((source: any) => {
      if (!record(source)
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
      if (unsupported && !findings.some(error => error.code === 'invalid-name')) findings.push({ code: 'invalid-name', message: 'Root and member names must be at most 128 characters; repair the source or leave this whole unit out.' })
      return { source_id: unsupported ? null : source.source_id, path: source.path, sha256: unsupported ? null : source.sha256, harnesses: source.harnesses, names: source.names.map(({ name, role }: any) => ({ name: displayName(name), role })), conflicts, errors: findings, scan_status: 'pending' }
    })
    return { name: displayNames.get(unit.name)!, divergent: unit.divergent, sources }
  })
  return { catalog_version: 1, selection_limit: adoptionSelectionLimit(), complete: data.complete, discovery_errors: errors(data.discovery_errors), units }
}

export async function adoptionCompare(query: Record<string, unknown>) {
  if (!Object.keys(query).every(key => ['sourceId', 'baseId'].includes(key)) || typeof query.sourceId !== 'string' || !SOURCE_ID_RE.test(query.sourceId) || query.baseId !== undefined && (typeof query.baseId !== 'string' || !SOURCE_ID_RE.test(query.baseId))) throw failure(400, 'Choose catalog source IDs for comparison')
  const catalog = await adoptionCatalog()
  const unit = catalog.units.find(unit => unit.sources.some(source => source.source_id === query.sourceId))
  const source = unit?.sources.find(source => source.source_id === query.sourceId)
  const base = query.baseId ? unit?.sources.find(source => source.source_id === query.baseId) : undefined
  if (!source || source.errors.length || query.baseId && (!base || base.errors.length) || !unit || !isSkillName(unit.name)) throw failure(409, 'Source changed or unavailable; reload the catalog')
  // The existing audit identifies installations by folder name. Never bypass that check.
  if ([source, ...(base ? [base] : [])].some(copy => path.basename(copy.path) !== unit.name)) throw failure(409, 'Installed folder and Skill name differ; comparison requires matching audited names. Inspect this source locally or choose another copy.')
  return await readCopyDiff({ name: unit.name, path: source.path, ...(base ? { base: base.path } : {}) })
}

export function adoptionPreview(result: CliEnvelope) {
  const planRef = result.data?.plan_ref
  if (typeof planRef !== 'string' || !PLAN_REF_RE.test(planRef)) throw failure(502, 'CLI returned no verifiable adoption plan')
  const plan = result.plan.map(entry => {
    const row = entry as Record<string, any>
    // Exact source locations belong to the catalog tooltips and protected comparison.
    const visible = { ...row }
    delete visible.source_path
    return { ...visible, scan: scanForView(row.scan) }
  })
  const skipped = (result.data?.skipped || []).map((item: any) => ({ name: item.name, reason: item.reason }))
  return { plan, warnings: result.warnings.filter((warning: any) => warning.type !== 'scan-finding'), plan_ref: planRef, blocked: !result.ok || result.errors.length > 0 || plan.some(row => row.scan && 'summary' in row.scan && row.scan.summary.high > 0), adoption: { adoptable: result.data?.selected || 0, skipped, remaining: result.data?.remaining || 0 } }
}
