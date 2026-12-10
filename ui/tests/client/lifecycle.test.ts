import { expect, it } from 'vitest'
import { lifecycleLabel } from '../../app/utils/view/lifecycle'
import { INSTALL_MODE_ITEMS } from '../../app/utils/skillTableFilters'
import { skillMenuItems } from '../../app/utils/skillRowMenu'
it('uses plain lifecycle names without changing stored states', () => {
  expect(['active', 'inbox', 'deprecated'].map(lifecycleLabel)).toEqual(['Active', 'Inbox', 'Retired'])
})
it('uses plain install filter and row menu labels with the same action intents', () => {
  expect(INSTALL_MODE_ITEMS.map(item => item.label)).toEqual(['All installations', 'Linked files', 'Copied files', 'Not installed'])
  const entries = skillMenuItems({ name: 'demo', lifecycle: 'active', installed_in: ['codex'] }, { selected: false }, { toggle() {}, install() {}, action() {} }).flat()
  for (const label of ['Select Skill', 'Manage in agents', 'Turn off in all agents']) expect(entries.map(item => item.label)).toContain(label)
  expect(skillMenuItems({ name: 'demo', lifecycle: 'active', installed_in: [] }, { selected: true }, { toggle() {}, install() {}, action() {} }).flat().map(item => item.label)).toContain('Deselect')
})
