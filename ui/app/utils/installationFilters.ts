import type { AuditSkill } from '#shared/types/pitbox'

const attention = new Set(['ungoverned', 'renamed-away', 'stale', 'drifted', 'legacy-only', 'broken-link', 'invalid-install'])
export function filterInstallations(rows: AuditSkill[], query: string, mode: string, tool: string) {
  const text = query.trim().toLowerCase()
  return rows.filter(row => {
    if (text && !row.name.toLowerCase().includes(text)) return false
    const installed = row.targets
      ? (tool === 'all' ? Object.values(row.targets) : [row.targets[tool]]).some(copy => copy && !['missing', 'linked'].includes(copy.kind))
      : tool === 'all' ? !!row.present?.length : !!row.present?.includes(tool)
    if (mode === 'installed') return installed
    if (mode === 'missing') return !!row.registry?.lifecycle && !installed
    return mode === 'all' || (mode === 'attention' ? attention.has(row.status) || !!row.drift : row.status === mode)
  })
}
