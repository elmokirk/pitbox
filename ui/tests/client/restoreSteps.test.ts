// Plan 0.1.1 statement 1 in the UI: the way back stays visible after a failed or partial apply, agents named with logo.
import { afterAll, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, shallowRef } from 'vue'
import { renderToString } from '@vue/server-renderer'
import ActionPlanDialog from '../../app/components/actions/ActionPlanDialog.vue'
import { restoreSteps, restoreTarget } from '../../app/utils/restoreSteps'
import { decisionBadge, decisionNextStep } from '../../shared/requestFeedback'

afterAll(() => { vi.unstubAllGlobals() })
const agentCopy = { origin: '~/.claude/skills/demo', backup: 'C:/w/registry/_backups/demo/claude-code-20261215052015-d78c06',
  command: 'pitbox restore "C:/w/registry/_backups/demo/claude-code-20261215052015-d78c06"' }
const workspaceCopy = { origin: 'skills/active/misc/demo', backup: 'C:/w/registry/_backups/demo/workspace-20261215052015-0ddbb1',
  command: 'pitbox restore "C:/w/registry/_backups/demo/workspace-20261215052015-0ddbb1"' }

type Slots = { slots: Record<string, () => unknown> }
const stub = () => ({ props: ['title', 'description', 'text'], setup: (p: Record<string, unknown>, { slots }: Slots) =>
  () => h('div', [p.title, p.description, p.text, slots.default?.(), slots.body?.(), slots.footer?.()]) })

it('RISK-I4 a failed approval that applied part keeps its restore steps and says so; agent copies name the agent', async () => {
  expect(restoreTarget(agentCopy)).toBe('claude-code')
  expect(restoreTarget(workspaceCopy)).toBeNull()
  expect(restoreSteps({ items: [{ restore: [agentCopy] }], restore: [agentCopy, workspaceCopy] })).toHaveLength(2)
  vi.stubGlobal('ref', ref); vi.stubGlobal('computed', computed)
  vi.stubGlobal('useLazyFetch', () => ({ data: ref({ skills: [] }) }))
  const intent = { kind: 'requestDecision', id: 'req', decision: 'approve' }
  const action = { phase: shallowRef('failed'), plan: shallowRef(null), receipt: shallowRef(null),
    error: shallowRef('The request stays pending.'),
    applied: shallowRef({ partial: true, restore: [agentCopy, workspaceCopy] }),
    context: shallowRef({ plan: [], warnings: [], plan_ref: 'a'.repeat(64), intent }),
    cancel() {}, execute() {} }
  const app = createSSRApp(ActionPlanDialog, { action })
  for (const name of ['UModal', 'UIcon', 'UAlert', 'UTooltip', 'UBadge']) app.component(name, stub())
  app.component('UButton', { props: ['label'], setup: (p: { label?: string }) => () => h('button', p.label) })
  const html = await renderToString(app)
  expect(html).toContain('Part of this change was applied.')
  for (const step of [agentCopy, workspaceCopy]) expect(html).toContain(step.backup)
  expect(html).toContain('Claude Code')
  expect(html).toContain('Workspace copy')
})

it('RISK-I5 a partly installed Source is a warning, never a green Approved', () => {
  expect(decisionBadge({ status: 'approved', action: 'install-source', completed: false }))
    .toEqual({ label: 'Partly installed', color: 'warning' })
  expect(decisionBadge({ status: 'approved', action: 'install-source', completed: true })).toEqual({ label: 'Done', color: 'success' })
  expect(decisionNextStep('approved', 'install-source', false, { done: 2, total: 3 })).toMatch(/^Installed 2 of 3 Skills/)
})
