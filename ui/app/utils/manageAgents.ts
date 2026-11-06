import type { ActionIntent, ActionPreview, ActionReceipt } from '#shared/types/pitbox'
import { actionError } from '#shared/actionError'

export interface InstallTarget { id: string; label: string; destination: string; available: boolean; visible_to: string[]; linked_to?: string }
export interface ManagedSkill { name: string; status?: string; registry?: { lifecycle?: string | null; targets?: string[] | null }; targets?: Record<string, { kind: string; drift?: unknown }> }
export interface ManageState { install_targets: InstallTarget[]; skills: ManagedSkill[] }
export interface MatrixCell { name: string; target: string; initial: boolean; checked: boolean; reason: string; staged?: boolean }
export type ManageIntent = Extract<ActionIntent, { kind: 'manageInstall' | 'manageRemove' | 'activate' }>

export function matrixCell(skill: ManagedSkill, target: InstallTarget): MatrixCell {
  const copy = skill.targets?.[target.id]
  const checked = !!copy && !['missing', 'linked'].includes(copy.kind)
  const declared = skill.registry?.targets || []
  const reason = target.linked_to ? 'Same folder as ' + (target.linked_to === 'agents' ? 'General agents' : target.linked_to === 'claude-code' ? 'Claude Code' : target.linked_to) + '; manage it there' : !['active', 'in-progress'].includes(skill.registry?.lifecycle || '') && !checked ? 'Skill is not available for activation'
    : !(target.id === 'agents' ? target.visible_to.some(id => declared.includes(id)) : declared.includes(target.id)) ? 'Target not declared for this Skill'
    : copy?.drift || ['broken', 'invalid'].includes(copy?.kind || '') ? 'Changed outside Pitbox; resolve it in Installations' : ''
  return { name: skill.name, target: target.id, initial: checked, checked, reason, staged: skill.registry?.lifecycle === 'in-progress' }
}
export function packCheck(cells: MatrixCell[]): boolean | 'indeterminate' {
  const checked = cells.filter(cell => cell.checked).length
  return !checked ? false : checked === cells.length ? true : 'indeterminate'
}
export function togglePack(cells: MatrixCell[], checked: boolean) { return cells.map(cell => cell.reason ? cell : { ...cell, checked }) }
export function manageChanges(cells: MatrixCell[]): ManageIntent[] {
  const groups = new Map<string, Extract<ManageIntent, { targets: string[] }>>()
  for (const cell of cells) {
    if (cell.reason || cell.checked === cell.initial) continue
    const kind = cell.checked ? 'manageInstall' : 'manageRemove'
    const key = `${kind}:${cell.target}:${cell.staged && cell.checked ? 'staged' : 'active'}`
    if (!groups.has(key)) groups.set(key, { kind, names: [], targets: [cell.target] })
    groups.get(key)!.names.push(cell.name)
    if (cell.staged && cell.checked) groups.get(key)!.activateFirst = true
  }
  return [...groups.values()]
}
export function activationChanges(skills: ManagedSkill[], names: string[]): ManageIntent[] {
  return [...new Set(names)].filter(name => skills.some(skill => skill.name === name && skill.registry?.lifecycle === 'in-progress')).map(name => ({ kind: 'activate', name }))
}
export function onboardingCount(skills: { name: string }[] | undefined, audit: { status?: string }[] | undefined, dismissed: boolean) {
  return !dismissed && skills && skills.every(skill => skill.name === 'pitbox') ? audit?.filter(skill => skill.status === 'ungoverned').length || 0 : 0
}
export async function previewChanges(changes: ManageIntent[], preview: (intent: ManageIntent) => Promise<ActionPreview>) {
  const plans: ActionPreview[] = []
  for (const intent of [...changes].sort((a, b) => (['activate', 'manageRemove', 'manageInstall'].indexOf(a.kind) - ['activate', 'manageRemove', 'manageInstall'].indexOf(b.kind)))) plans.push(await preview(intent))
  return plans
}
export async function executeChanges(plans: ActionPreview[], execute: (plan: ActionPreview) => Promise<ActionReceipt>) {
  const receipts: ActionReceipt[] = []
  for (const plan of plans) {
    try { receipts.push(await execute(plan)) }
    catch (cause) { receipts.push({ actions: [], warnings: [], errors: [{ message: actionError(cause) }] }) }
    if (receipts.at(-1)!.errors.length) break
  }
  return receipts
}
