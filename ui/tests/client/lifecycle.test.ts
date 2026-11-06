import { expect, it } from 'vitest'
import { lifecycleLabel } from '../../app/utils/view/lifecycle'
import { INSTALL_MODE_ITEMS } from '../../app/utils/skillTableFilters'
import { skillMenuItems } from '../../app/utils/skillRowMenu'
it('uses plain lifecycle names without changing stored states', () => {
  expect(['active', 'in-progress', 'deprecated'].map(lifecycleLabel)).toEqual(['Active', 'Staged for review', 'Retired'])
})
it('uses plain install filter and row menu labels with the same action intents', () => {
  expect(INSTALL_MODE_ITEMS.map(item => item.label)).toEqual(['All installations', 'Linked files', 'Copied files', 'Not installed'])
  const entries = skillMenuItems({ name: 'demo', lifecycle: 'active', installed_in: ['codex'] }, { selected: false }, { toggle() {}, install() {}, action() {} }).flat()
  for (const label of ['Select Skill', 'Manage in agents', 'Turn off in all agents']) expect(entries.map(item => item.label)).toContain(label)
})
