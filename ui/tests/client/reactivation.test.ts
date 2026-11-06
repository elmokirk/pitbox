import { expect, it, vi } from 'vitest'
import { skillMenuItems } from '../../app/utils/skillRowMenu'
import { canActivate } from '../../app/utils/view/skillPath'

it('offers a reviewed activation for a Skill deactivated in place', () => {
  const skill = { name: 'demo', lifecycle: 'in-progress', path: 'skills/active/meta/demo' }
  const action = vi.fn()
  expect(canActivate(skill)).toBe(true)
  const entry = skillMenuItems(skill, { selected: false }, { toggle() {}, install() {}, action }).flat().find(item => item.label === 'Activate this Skill')!
  entry.onSelect!()
  expect(action).toHaveBeenCalledWith({ kind: 'activate', name: 'demo' })
})
