import type { AuditResponse, AuditSkill, StorageGroup } from '#shared/types/pitbox'
import { brandFor } from './agentBrands'

export function storageOptions(ids: string[], groups: StorageGroup[] = []) {
  const seen = new Set<string>()
  return ids.flatMap(id => {
    const group = groups.find(group => group.id === id || group.members.includes(id))
    const value = group?.id || id
    if (seen.has(value)) return []
    seen.add(value)
    return [{ value, label: brandFor(value).label }]
  })
}
export function groupInstalled(ids: string[], groups: StorageGroup[] = []) {
  return storageOptions(ids, groups).map(option => option.value)
}
export function groupAuditSkill(row: AuditSkill, groups: StorageGroup[] = []): AuditSkill {
  const kind = Object.fromEntries(storageOptions(Object.keys(row.kind), groups).map(option => {
    const members = groups.find(group => group.id === option.value)?.members || [option.value]
    return [option.value, members.map(member => row.kind[member]).find(Boolean) || 'missing']
  }))
  return { ...row, present: groupInstalled(row.present || [], groups), kind }
}
type TargetRows = { targets?: Record<string, { kind?: string; state?: string; linked_to?: string }>; kind?: Record<string, string> }[]
export function isLinkedTarget(row: TargetRows[number] | undefined, id: string) {
  const copy = row?.targets?.[id]
  return !!copy?.linked_to || copy?.state === 'linked' || copy?.kind === 'linked' || row?.kind?.[id] === 'linked'
}
export function independentInstallTargets<T extends { id: string; available: boolean; linked_to?: string }>(targets: T[], rows: TargetRows = []): T[] {
  return targets.filter(target => target.available && !target.linked_to && !rows.some(row => isLinkedTarget(row, target.id)))
}
// The shared General agents folder leads, then Claude Code and the own folders (owner decision 2026-12-09).
export function auditTargetIds(audit?: Pick<AuditResponse, 'install_targets' | 'harnesses' | 'storage_groups'> & { skills?: AuditSkill[] } | null) {
  const ids = audit?.install_targets
    ? independentInstallTargets(audit.install_targets, audit.skills).map(target => target.id)
    : groupInstalled(Object.keys(audit?.harnesses?.per_skill_counts || {}), audit?.storage_groups).filter(id => !audit?.skills?.some(row => isLinkedTarget(row, id)))
  return [...ids.filter(id => id === 'agents'), ...ids.filter(id => id !== 'agents')]
}
