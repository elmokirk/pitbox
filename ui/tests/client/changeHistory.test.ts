import { expect, it } from 'vitest'
import { parseStoredColumns } from '../../app/utils/skillTableColumns'
import { columnValues, sortSkills } from '../../app/utils/skillColumnMenu'
import { filterSkills } from '../../app/utils/skillFacets'
import { columnLabel } from '../../app/utils/view/tableColumns'

it('keeps history columns optional, sorts dates and filters actors', () => {
  expect(parseStoredColumns(null)).not.toContain('updated')
  expect(parseStoredColumns('["updated","updated_by"]')).toEqual(['name', 'updated', 'updated_by'])
  expect(columnLabel('updated_by')).toBe('Updated by')
  const rows = [{ name: 'first', updated: '2025-01-02T12:00:00Z', updated_by: 'cli' }, { name: 'second', updated: '2026-01-02T12:00:00Z', updated_by: 'mcp:agent' }]
  expect(sortSkills(rows, { column: 'updated', direction: 'desc' })[0]?.name).toBe('second')
  expect(columnValues(rows, 'updated_by')).toEqual(['cli', 'mcp:agent'])
  expect(filterSkills(rows, null, { areas: [], tags: [], lifecycle: '', installed: '', columns: { updated_by: ['cli'] } }).map(row => row.name)).toEqual(['first'])
})
