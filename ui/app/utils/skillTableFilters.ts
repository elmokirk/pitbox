import { PAGE_SIZE } from '#shared/constants'
import type { AuditSkill, RegistrySkill } from '#shared/types/pitbox'
import { groupAndPage } from './skillFacets'

export type InstallMode = 'all' | 'junction' | 'copy' | 'missing'

export const INSTALL_MODE_ITEMS = [
  { label: 'All installations', value: 'all' },
  { label: 'Linked files', value: 'junction' },
  { label: 'Copied files', value: 'copy' },
  { label: 'Not installed', value: 'missing' }
]

/** Missing audit evidence is unknown, never proof of a missing installation. */
export function filterByInstallMode(rows: RegistrySkill[], auditRows: AuditSkill[] | null, mode: InstallMode): RegistrySkill[] {
  if (mode === 'all') return rows
  const audits = new Map((auditRows || []).map(audit => [audit.name, audit]))
  if (mode === 'missing') {
    return rows.filter(row => {
      const audit = audits.get(row.name)
      return !!audit && Array.isArray(audit.present) && audit.present.length === 0
    })
  }
  return rows.filter(row => {
    const audit = audits.get(row.name)
    return !!audit && Object.values(audit.kind || {}).some(kind => kind === mode)
  })
}

export function pageByInstallMode(rows: RegistrySkill[], auditRows: AuditSkill[] | null, mode: InstallMode, page: number, size = PAGE_SIZE) {
  return groupAndPage(filterByInstallMode(rows, auditRows, mode), page, size)
}
