import type { ActionIntent, ActionPreview, ActionReceipt } from '#shared/types/pitbox'
import { batchStatus, type BatchStatus } from '#shared/actionError'

export interface InstallTarget { id: string; label: string; destination: string; available: boolean; visible_to: string[]; linked_to?: string }
export interface ManagedSkill { name: string; status?: string; registry?: { lifecycle?: string | null; targets?: string[] | null }; targets?: Record<string, { kind: string; drift?: unknown }> }
export interface ManageState { install_targets: InstallTarget[]; skills: ManagedSkill[]; warnings?: Array<{ code: string; skill: string; message: string; hint: string }> }
export interface MatrixCell { name: string; target: string; initial: boolean; checked: boolean; reason: string; staged?: boolean }
export type ManageIntent = Extract<ActionIntent, { kind: 'manageInstall' | 'manageRemove' | 'activate' }>

export function matrixCell(skill: ManagedSkill, target: InstallTarget): MatrixCell {
  const copy = skill.targets?.[target.id]
  const checked = !!copy && !['missing', 'linked'].includes(copy.kind)
  const declared = skill.registry?.targets || []
  const reason = target.linked_to ? 'Same folder as ' + (target.linked_to === 'agents' ? 'General agents' : target.linked_to === 'claude-code' ? 'Claude Code' : target.linked_to) + '; manage it there' : !['active', 'inbox'].includes(skill.registry?.lifecycle || '') && !checked ? 'Skill is not available for activation'
    : !(target.id === 'agents' ? target.visible_to.some(id => declared.includes(id)) : declared.includes(target.id)) ? 'Target not declared for this Skill'
    : copy?.drift || ['broken', 'invalid'].includes(copy?.kind || '') ? 'Changed outside Pitbox; resolve it in Installations' : ''
  return { name: skill.name, target: target.id, initial: checked, checked, reason, staged: skill.registry?.lifecycle === 'inbox' }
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
  return [...new Set(names)].filter(name => skills.some(skill => skill.name === name && skill.registry?.lifecycle === 'inbox')).map(name => ({ kind: 'activate', name }))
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
  const failedSkills = new Set<string>()
  for (const plan of plans) {
    const intent = plan.intent as ManageIntent
    const names = intent.kind === 'activate' ? [intent.name] : intent.names
    const targets = intent.kind === 'manageInstall' ? intent.targets : []
    const itemsFor = (status: BatchStatus, diagnostic?: { code: string; message: string; hint: string }) =>
      names.flatMap(skill => (targets.length ? targets.map(target => ({ skill, target })) : [{ skill }]).map(identity => ({
        ...identity, status, ...(diagnostic ? { error: { ...diagnostic, skill } } : {})
      })))
    if (intent.kind === 'manageInstall' && names.some(name => failedSkills.has(name))) {
      const items = itemsFor(batchStatus.skipped, {
        code: 'selection-conflict',
        message: 'An earlier change for a Skill in this installation plan needs attention.',
        hint: 'Resolve the earlier result, then review a new installation plan for the affected Skills.'
      })
      receipts.push({ actions: [], warnings: [], errors: [], data: { items } })
      continue
    }
    let receipt: ActionReceipt
    try { receipt = await execute(plan) }
    catch (cause) {
      const failure = cause as { statusCode?: number; status?: number; data?: { statusCode?: number } }
      const stale = [failure?.statusCode, failure?.status, failure?.data?.statusCode].includes(409)
      const diagnostic = stale
        ? { code: 'plan-stale', message: 'The reviewed state changed before the action.', hint: 'Refresh the Skills and review a new plan.' }
        : { code: 'request-failed', message: 'Pitbox could not confirm the result of this action.', hint: 'Check the affected Skills and installed copies before reviewing a new plan.' }
      receipt = { actions: [], warnings: [], errors: [diagnostic], data: { items: itemsFor(batchStatus.failed, diagnostic) } }
    }
    const items = Array.isArray(receipt.data?.items) ? receipt.data.items : itemsFor(receipt.errors.length ? batchStatus.failed : batchStatus.succeeded,
      receipt.errors.length ? { code: 'request-failed', message: 'Pitbox could not finish this action.', hint: 'Check the affected Skills and review a new plan.' } : undefined)
    for (const item of items) {
      if (item?.status === batchStatus.failed && names.includes(item.skill)) failedSkills.add(item.skill)
    }
    receipts.push({ ...receipt, data: { ...receipt.data, items } })
  }
  return receipts
}
