export const SOURCE_ID_RE = /^[a-f0-9]{64}$/
export function validSourceIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 500 && value.every(id => typeof id === 'string' && SOURCE_ID_RE.test(id)) && new Set(value).size === value.length
}
export interface AdoptionConflict {
  code: 'registry-collision' | 'candidate-collision'
  name: string
  role: 'root' | 'member'
  units?: string[]
}
export interface AdoptionSource {
  newest: boolean
  source_id: string | null
  path: string
  sha256: string | null
  harnesses: string[]
  names: Array<{ name: string; role: 'root' | 'member' }>
  conflicts: AdoptionConflict[]
  errors: Array<{ code: string; message: string }>
  scan_status: 'pending'
}
export interface AdoptionUnit { name: string; state: 'identical' | 'line-endings-only' | 'content-differs'; difference: string | null; changed_files: Array<{ path: string; kind: 'changed' | 'added' | 'removed' }>; changed_files_total: number; divergent: boolean; sources: AdoptionSource[] }
export interface AdoptionCatalog {
  catalog_version: 1
  selection_limit?: number
  complete: boolean
  discovery_errors: Array<{ code: string; message: string; harness?: string }>
  units: AdoptionUnit[]
}
