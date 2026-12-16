import { expect, it } from 'vitest'
import { requestFollowUp } from '../shared/requestFeedback'
import { skillMenuItems } from '../app/utils/skillRowMenu'
it('prefills approved follow-ups with exactly the requested Skill, action and targets', () => {
  const request = { id: 'req-demo', skill: 'demo', status: 'approved', targets: ['pi', 'claude-code'] }
  expect(requestFollowUp({ ...request, action: 'sync' })).toEqual({ label: 'Review installation', intent: { kind: 'manageInstall', names: ['demo'], targets: request.targets } })
  expect(requestFollowUp({ ...request, action: 'unsync' })).toEqual({ label: 'Review removal', intent: { kind: 'manageRemove', names: ['demo'], targets: request.targets } })
  expect(requestFollowUp({ ...request, action: 'activate' })).toEqual({ label: 'Review activation', intent: { kind: 'activate', name: 'demo' } })
  expect(requestFollowUp({ ...request, action: 'unsync', targets: [] })).toBeNull()
  expect(requestFollowUp({ ...request, action: 'sync', status: 'denied' })).toBeNull()
  expect(requestFollowUp({ ...request, action: 'propose' })).toBeNull()
  // An approval that applied the change needs no second review.
  expect(requestFollowUp({ ...request, action: 'sync', completed: true })).toBeNull()
})
it('has only Manage in agents for target removal', () => {
  const menu = skillMenuItems({ name: 'demo', lifecycle: 'active', installed_in: ['pi'] }, { selected: false }, { toggle() {}, install() {}, action() {} }).flat()
  expect(menu.some(item => item.label === 'Remove from one agent')).toBe(false)
  expect(menu.some(item => item.label === 'Manage in agents')).toBe(true)
})
