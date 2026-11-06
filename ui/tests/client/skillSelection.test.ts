import { expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useSkillSelection } from '../../app/composables/useSkillSelection'
it('toggles only filtered names, preserving selection outside the filter and deduplicating', () => {
  vi.stubGlobal('useState', (_: string, init: () => string[]) => ref(init()))
  const selection = useSkillSelection()
  selection.names.value = ['outside', 'alpha']
  const rows = [{ name: 'alpha' }, { name: 'beta' }]
  selection.toggleAll(rows)
  expect(selection.names.value).toEqual(['outside', 'alpha', 'beta'])
  selection.toggleAll(rows)
  expect(selection.names.value).toEqual(['outside'])
  selection.toggleAll([])
  expect(selection.names.value).toEqual(['outside'])
  vi.unstubAllGlobals()
})
