import type { AuditSkill } from '#shared/types/pitbox'
export const INSTALLATION_STATES = {
  linked: { key: 'linked', label: 'Same folder as General agents', color: 'neutral', icon: 'i-lucide-link', aria: 'Shares another installation folder; no separate copy', shape: 'outline', rank: 0 },
  in_sync: { key: 'in_sync', label: 'In sync', color: 'success', icon: 'i-lucide-circle-check', aria: 'Installed copy matches the workspace', shape: 'filled', rank: 1 },
  older_copy: { key: 'older_copy', label: 'Older copy installed', color: 'warning', icon: 'i-lucide-history', aria: 'Installed version is older than the workspace', shape: 'ring', rank: 3 },
  differs: { key: 'differs', label: 'Differs from workspace', color: 'warning', icon: 'i-lucide-git-compare', aria: 'Unversioned installed copy differs from the workspace', shape: 'ring', rank: 4 },
  diverged: { key: 'diverged', label: 'Diverged from workspace', color: 'warning', icon: 'i-lucide-git-fork', aria: 'Installed copy has the same version but different content', shape: 'ring', rank: 4 },
  changed: { key: 'changed', label: 'Changed outside Pitbox', color: 'warning', icon: 'i-lucide-pencil', aria: 'Installed copy has different content or a newer version', shape: 'ring', rank: 5 },
  broken: { key: 'broken', label: 'Broken link', color: 'error', icon: 'i-lucide-unlink', aria: 'Installed link no longer resolves', shape: 'cross', rank: 7 },
  invalid: { key: 'invalid', label: 'Invalid Skill folder', color: 'error', icon: 'i-lucide-file-warning', aria: 'Installed folder is not a valid Skill', shape: 'cross', rank: 6 },
  foreign: { key: 'foreign', label: 'Not in workspace', color: 'info', icon: 'i-lucide-folder-input', aria: 'Installed copy is not in the workspace', shape: 'square', rank: 2 },
  missing: { key: 'missing', label: 'Not installed yet', color: 'neutral', icon: 'i-lucide-circle-dashed', aria: 'No installed folder serves this declared agent', shape: 'outline', rank: 2 },
  not_installed: { key: 'not_installed', label: 'Not installed', color: 'neutral', icon: 'i-lucide-minus', aria: 'Not installed in this agent folder', shape: 'outline', rank: 0 }
} as const
export type InstallationState = keyof typeof INSTALLATION_STATES
/** States of an installed copy whose bytes differ from the workspace, in every count and warning. */
export const CHANGED_COPY_STATES: readonly string[] = ['older_copy', 'differs', 'diverged', 'changed']
// A version difference whose copy was also edited reads like the CLI: "<state> + content differs".
function withContentChange(state: typeof INSTALLATION_STATES[InstallationState], drift: { content_changed?: boolean } | null | undefined) {
  return drift?.content_changed === true && ['older_copy', 'changed'].includes(state.key)
    ? { ...state, label: `${state.label} + content differs`, aria: `${state.aria}; the content was also edited` } : state
}
// A declared harness is covered when any installed target is visible to it (General agents also serves Pi, Codex, ...).
function uncoveredDeclared(row: AuditSkill) {
  const installed = Object.entries(row.targets || {}).filter(([, copy]) => !['missing', 'linked', 'broken', 'invalid'].includes(copy.kind))
  return (row.registry?.targets || []).filter(harness => !installed.some(([id, copy]) => (copy.visible_to || [id]).includes(harness)))
}
export function installationState(
  row: AuditSkill & { coverage?: { installed: number; total: number } | null; folders?: { installed: number; total: number } | null },
  target: string
) {
  const copy = row.targets?.[target]
  // folders counts the printed agent folders that serve a declared agent; coverage (storage groups) is the 0.1.0 fallback.
  const coverage = row.folders ?? row.coverage
  if (copy?.state === 'missing' && coverage && coverage.installed > 0 && coverage.installed < coverage.total) {
    return { ...INSTALLATION_STATES.missing, label: `In ${coverage.installed} of ${coverage.total} folders` }
  }
  if (copy?.state === 'linked' && copy.linked_to) {
    const label = 'Same folder as ' + (copy.linked_to === 'agents' ? 'General agents' : copy.linked_to === 'claude-code' ? 'Claude Code' : copy.linked_to || 'another target')
    return { ...INSTALLATION_STATES.linked, label, aria: label + '; no separate copy' }
  }
  if (copy?.state && Object.hasOwn(INSTALLATION_STATES, copy.state)) return withContentChange(INSTALLATION_STATES[copy.state], copy.drift)
  // Compatibility for older snapshots only; current CLI states always win.
  const kind = copy?.kind || row.kind[target] || 'missing'
  if (kind === 'broken' || kind === 'invalid') return INSTALLATION_STATES[kind]
  // Missing only where an active Skill should load but nothing serves that harness yet; any other empty cell is just not installed.
  if (kind === 'missing') return row.registry?.lifecycle === 'active' && (copy?.visible_to || [target]).some(harness => uncoveredDeclared(row).includes(harness)) ? INSTALLATION_STATES.missing : INSTALLATION_STATES.not_installed
  if (!row.registry?.lifecycle) return INSTALLATION_STATES.foreign
  const drift = copy?.drift || (!row.targets ? row.drift : null)
  if (drift?.direction === 'diverged') return INSTALLATION_STATES.diverged
  if (drift) {
    const key = drift.kind === 'version' ? drift.direction === 'behind' ? 'older_copy' : 'changed'
      : drift.installed_version == null ? 'differs' : 'changed'
    return withContentChange(INSTALLATION_STATES[key], drift)
  }
  return INSTALLATION_STATES.in_sync
}
export function installationDescription(row: AuditSkill, target: string) {
  const state = installationState(row, target), copy = row.targets?.[target]
  const versions = copy?.drift ? `Installed version: ${copy.installed_version || 'not recorded'}; workspace version: ${copy.registry_version || row.registry?.version || 'not recorded'}` : ''
  const files = copy?.changed_files != null ? `${copy.changed_files} changed file${copy.changed_files === 1 ? '' : 's'} (including added/removed)${copy.comparison_incomplete ? '; comparison incomplete' : ''}` : copy?.comparison_incomplete ? 'File comparison unavailable or incomplete; open Compare to inspect' : ''
  const label = state.key === 'linked' ? 'Same folder as ' + (copy?.linked_to === 'agents' ? 'General agents' : copy?.linked_to === 'claude-code' ? 'Claude Code' : copy?.linked_to || 'another target') : state.label
  return [label, copy?.reason, versions, files].filter(Boolean).join('. ')
}
export function worstState(row: AuditSkill, targets: string[]) {
  if (!targets.length && row.status === 'ungoverned') return INSTALLATION_STATES.foreign
  return targets.map(target => installationState(row, target)).sort((a, b) => b.rank - a.rank)[0] || INSTALLATION_STATES.not_installed
}
export function rowAction(row: AuditSkill, targets: string[]) {
  const state = worstState(row, targets)
  if (state.key === 'foreign') return 'Bring into workspace'
  if (state.color === 'warning') return 'Compare'
  return row.registry?.lifecycle && ['missing', 'broken', 'invalid'].includes(state.key) ? 'Manage in agents' : ''
}
export function statusOptions(rows: AuditSkill[], query: string, targets: string[]) {
  const matching = rows.filter(row => row.name.toLowerCase().includes(query.trim().toLowerCase()))
  return Object.values(INSTALLATION_STATES).filter(state => state.key !== 'linked').map(state => ({ ...state, value: state.key, count: matching.filter(row => worstState(row, targets).key === state.key).length }))
}

export function installationProblemSummary(rows: AuditSkill[], targets: string[]) {
  const states = rows.map(row => worstState(row, targets).key)
  return [
    ['invalid', states.filter(state => state === 'invalid').length],
    ['broken', states.filter(state => state === 'broken').length],
    ['with changed copies', states.filter(state => CHANGED_COPY_STATES.includes(state)).length],
    ['missing', states.filter(state => state === 'missing').length]
  ].filter(([, count]) => count).map(([label, count]) => `${count} ${label}`).join(', ')
}
