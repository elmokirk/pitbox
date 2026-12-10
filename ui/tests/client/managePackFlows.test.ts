import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { matrixCell, manageChanges, previewChanges, executeChanges, activationChanges } from '../../app/utils/manageAgents'
import { packPublishCommand, packAgentPrompt, filterPackMembers, validRepo } from '../../app/utils/packSharing'
const source = (file: string) => readFileSync(new URL('../../app/' + file, import.meta.url), 'utf8')
const target = { id: 'pi', label: 'Pi', destination: '/pi/skills', available: true, visible_to: ['pi'] }
const staged = { name: 'demo', registry: { lifecycle: 'inbox', targets: ['pi'] } }
describe('Manage and Pack flows', () => {
  it('skips installs that depend on activation and still removes unrelated copies', async () => {
    const cell = matrixCell(staged, target)
    expect(cell.reason).toBe('')
    const changes = manageChanges([{ ...cell, checked: true }])
    const activations = activationChanges([staged], ['demo', 'demo', 'active'])
    expect(activations).toEqual([{ kind: 'activate', name: 'demo' }])
    const preview = vi.fn(async intent => ({ intent, plan_ref: intent.kind, plan: [], warnings: [] }))
    const plans = await previewChanges([...changes, { kind: 'manageRemove', names: ['old'], targets: ['pi'] }, ...activations], preview)
    expect(plans.map(p => p.intent.kind)).toEqual(['activate', 'manageRemove', 'manageInstall'])
    const execute = vi.fn(async (plan: (typeof plans)[number]) => ({
      actions: [], warnings: [], errors: plan.intent.kind === 'activate' ? [{ message: 'The Skill changed.' }] : []
    }))
    const receipts = await executeChanges(plans, execute)
    expect(execute.mock.calls.map(([plan]) => plan.intent.kind)).toEqual(['activate', 'manageRemove'])
    expect(receipts.map(receipt => receipt.data?.items)).toMatchObject([
      [{ skill: 'demo', status: 'failed' }], [{ skill: 'old', status: 'succeeded' }], [{ skill: 'demo', status: 'skipped' }]
    ])
  })
  it('single-dialog matrix, header and summary', () => {
    const manage = source('components/skills/ManageAgentsDialog.vue')
    expect(manage).toContain('<AgentTargetLabel :target="target.id" :path="target.destination"')
    expect(manage).toContain('<TargetChangeSummary')
    expect(manage).not.toContain('{{ target.destination }}')
    expect(source('components/brand/TargetChangeSummary.vue')).toContain('text-success')
    expect(manage).toContain('text-error')
    expect(manage).toContain('No changes yet')
    expect(manage).not.toContain('ActionPlanDialog')
    for (const path of ['pages/index.vue', 'components/packs/PacksWorkspace.vue']) {
      const content = source(path)
      expect(content).toContain(':embedded="true"')
      expect(content).toContain('@back=')
    }
  })
  it('Pack filters and selected-only', () => {
    const skills = [{ name: 'alpha', description: 'Review code' }, { name: 'beta', description: 'Build' }]
    expect(filterPackMembers(skills, ['alpha'], 'review', false)).toEqual([skills[0]])
    expect(filterPackMembers(skills, ['alpha'], '', true)).toEqual([skills[0]])
    expect(source('components/packs/PackMemberTable.vue')).toContain('<table')
    expect(source('components/packs/PackMemberTable.vue')).toContain('Selected only')
  })
  it('publishes privately unless public is chosen, and the agent prompt asks private or public', () => {
    expect(packPublishCommand('team')).toBe('pitbox pack publish team --repo <owner>/<repo>')
    expect(packPublishCommand('team', 'public')).toBe('pitbox pack publish team --repo <owner>/<repo> --public')
    expect(packAgentPrompt('team')).toContain('"private or public?"')
    expect(['owner/team-tools', 'a-b/c.d_e'].every(validRepo)).toBe(true)
    expect(['owner/x;rm', 'owner/..', 'owner/x.git', 'owner', '$(id)/x'].some(validRepo)).toBe(false)
    const next = source('components/packs/PackNextSteps.vue')
    expect(next).not.toContain('v0.2')
    expect(next).toContain("ref<'private' | 'public'>(props.published?.visibility || 'private')")
    expect(next).not.toContain('v-if="exportOpen"')
    expect(next).toContain('Copy agent prompt')
    expect(source('components/packs/PacksWorkspace.vue')).toContain('Share as repository')
    expect(source('utils/actionCatalog.ts')).toContain('Activate selected')
  })
})
