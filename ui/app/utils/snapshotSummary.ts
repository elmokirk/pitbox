import { CHANGED_COPY_STATES } from './installationHealth'
/** Age is information, not evidence that files changed. */
export function snapshotAge(generated?: string, now = Date.now()): string {
  const time = Date.parse(generated || '')
  if (!Number.isFinite(time)) return 'time unavailable'
  const minutes = Math.max(0, Math.floor((now - time) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours} hr ago` : `${Math.floor(hours / 24)} days ago`
}
export function installedAgentIds(rows: Array<{ installed_in?: string[] }>): string[] {
  return [...new Set(rows.flatMap(row => (row.installed_in || []).flatMap(id => id === 'agents' ? ['codex', 'cursor', 'opencode', 'pi'] : [id])))]
}
export function snapshotWarning(state: string, rows: Array<{ targets?: Record<string, { state?: string }> }> = []): boolean {
  const attention = [...CHANGED_COPY_STATES, 'broken', 'invalid']
  return state === 'error' || rows.some(row => Object.values(row.targets || {}).some(target => attention.includes(target.state || '')))
}

/** Known content differences are separate from an unsuccessful check. Count each Skill once. */
export function snapshotMessage(state: string, rows: Array<{ targets?: Record<string, { state?: string }> }> = []): string {
  if (state === 'error') return 'Installation check failed. Refresh to retry.'
  const changed = rows.filter(row => Object.values(row.targets || {})
    .some(target => CHANGED_COPY_STATES.includes(target.state || ''))).length
  if (changed) return `${changed} Skills have installed copies that differ from your workspace, for example copies you chose not to add. Review them on Installations.`
  return snapshotWarning(state, rows) ? 'Installed folders need attention. Review them on Installations.' : ''
}
