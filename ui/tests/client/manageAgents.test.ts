import { describe, expect, it, vi } from 'vitest'
import type { ActionPreview } from '../../shared/types/pitbox'
import { matrixCell, packCheck, togglePack, manageChanges, onboardingCount, previewChanges, executeChanges } from '../../app/utils/manageAgents'

const targets = [{ id: 'agents', label: 'General agents', destination: '/agents/skills', available: true, visible_to: ['codex', 'pi'] }, { id: 'pi', label: 'Pi', destination: '/pi/skills', available: true, visible_to: ['pi'] }]
const active = { name: 'alpha', registry: { lifecycle: 'active', targets: ['pi'] }, targets: { agents: { kind: 'copy' }, pi: { kind: 'missing' } } }
const staged = { ...active, name: 'beta', registry: { lifecycle: 'inbox', targets: ['pi'] } }

describe('Manage in agents matrix', () => {
  it('allows removal of checked non-active copies and blocks empty, incompatible or divergent cells', () => {
    expect(matrixCell(active, targets[0]!).checked).toBe(true)
    expect(matrixCell(active, targets[1]!).checked).toBe(false)
    expect(matrixCell(staged, targets[0]!).reason).toBe('')
    expect(matrixCell(staged, targets[1]!).reason).toBe('')
    expect(matrixCell({ ...active, registry: { lifecycle: 'active', targets: ['codex'] } }, targets[1]!).reason).toBe('Target not declared for this Skill')
    expect(matrixCell({ ...active, targets: { agents: { kind: 'copy', drift: { kind: 'content' } } } }, targets[0]!).reason).toContain('Changed outside Pitbox')
  })
  it('toggles eligible Pack members and computes partial state and per-target counts', () => {
    const cells = [matrixCell(active, targets[0]!), matrixCell({ ...active, name: 'gamma', targets: {} }, targets[0]!), matrixCell(staged, targets[0]!)]
    expect(packCheck(cells)).toBe('indeterminate')
    expect(togglePack(cells, true).map(cell => cell.checked)).toEqual([true, true, true])
    const changed = togglePack(cells, false)
    expect(changed[2]!.checked).toBe(false)
    expect(manageChanges(changed)).toEqual([{ kind: 'manageRemove', names: ['alpha', 'beta'], targets: ['agents'] }])
    expect(manageChanges([{ ...matrixCell(active, targets[1]!), checked: true }])).toEqual([{ kind: 'manageInstall', names: ['alpha'], targets: ['pi'] }])
  })
  it('previews both plans and executes removal before install using each reference', async () => {
    const changes = [{ kind: 'manageInstall', names: ['alpha'], targets: ['pi'] }, { kind: 'manageRemove', names: ['alpha'], targets: ['agents'] }] as const
    const preview = vi.fn(async intent => ({ intent, plan_ref: intent.kind, plan: [], warnings: [] }))
    const plans = await previewChanges([...changes], preview)
    expect(preview.mock.calls.map(call => call[0].kind)).toEqual(['manageRemove', 'manageInstall'])
    const execute = vi.fn(async plan => ({ actions: [plan.plan_ref], errors: [], warnings: [] }))
    expect((await executeChanges(plans, execute)).map(row => row.actions)).toEqual([['manageRemove'], ['manageInstall']])
  })
  it('stops subsequent installs after a failed removal and retains its receipt', async () => {
    const plans: ActionPreview[] = [
      { intent: { kind: 'manageRemove', names: ['alpha'], targets: ['agents'] }, plan: [], warnings: [], plan_ref: 'remove' },
      { intent: { kind: 'manageInstall', names: ['alpha'], targets: ['pi'] }, plan: [], warnings: [], plan_ref: 'install' }
    ]
    const execute = vi.fn(async () => ({ actions: [], errors: [{ message: 'Conflict' }], warnings: [] }))
    const receipts = await executeChanges(plans, execute)
    expect(execute).toHaveBeenCalledTimes(1)
    expect(receipts[0]!.errors[0]).toEqual({ message: 'Conflict' })
  })
  it('keeps first and last activations when the middle Skill is stale and records dependent work as skipped', async () => {
    const plans: ActionPreview[] = ['first', 'middle', 'last'].map(name => ({
      intent: { kind: 'activate', name }, plan_ref: name, plan: [], warnings: []
    }))
    plans.push({ intent: { kind: 'manageInstall', names: ['middle'], targets: ['pi'] }, plan_ref: 'depends', plan: [], warnings: [] })
    const execute = vi.fn(async (plan: ActionPreview) => {
      if (plan.plan_ref === 'middle') throw { statusCode: 409 }
      return { actions: [], warnings: [], errors: [] }
    })
    const receipts = await executeChanges(plans, execute)
    expect(execute.mock.calls.map(([plan]) => plan.plan_ref)).toEqual(['first', 'middle', 'last'])
    expect(receipts.flatMap(receipt => receipt.data?.items || [])).toEqual([
      { skill: 'first', status: 'succeeded' },
      { skill: 'middle', status: 'failed', error: expect.objectContaining({ code: 'plan-stale', hint: expect.stringMatching(/\S/) }) },
      { skill: 'last', status: 'succeeded' },
      { skill: 'middle', target: 'pi', status: 'skipped', error: expect.objectContaining({ code: 'selection-conflict', hint: expect.stringMatching(/\S/) }) }
    ])
  })
  it('offers onboarding only for an empty or example-only loaded workspace with ungoverned copies', () => {
    const audit = [{ name: 'external', status: 'ungoverned' }]
    expect(onboardingCount([{ name: 'pitbox' }], audit, false)).toBe(1)
    expect(onboardingCount([], audit, false)).toBe(1)
    expect(onboardingCount(undefined, audit, false)).toBe(0)
    expect(onboardingCount([{ name: 'other' }], audit, false)).toBe(0)
    expect(onboardingCount([], audit, true)).toBe(0)
    expect(onboardingCount([], [], false)).toBe(0)
  })
})
