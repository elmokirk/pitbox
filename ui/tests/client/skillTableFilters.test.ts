import { describe, expect, it } from 'vitest'
import { filterByInstallMode, pageByInstallMode } from '../../app/utils/skillTableFilters'
import type { AuditSkill, RegistrySkill } from '../../shared/types/pitbox'

const rows: RegistrySkill[] = [
  { name: 'junction-skill', library: 'Lib' },
  { name: 'copy-skill' },
  { name: 'mixed-skill' },
  { name: 'missing-skill' },
  { name: 'no-audit-skill' }
]
const audit: AuditSkill[] = [
  { name: 'junction-skill', status: 'ok', kind: { codex: 'junction' }, present: ['codex'] },
  { name: 'copy-skill', status: 'ok', kind: { 'claude-code': 'copy' }, present: ['claude-code'] },
  { name: 'mixed-skill', status: 'ok', kind: { codex: 'copy', pi: 'junction' }, present: ['codex', 'pi'] },
  { name: 'missing-skill', status: 'missing', kind: {}, present: [] }
]
const names = (skills: RegistrySkill[]) => skills.map(skill => skill.name)

describe('filterByInstallMode', () => {
  it('junction-only keeps rows with at least one junction harness and drops copies and missing', () => {
    expect(names(filterByInstallMode(rows, audit, 'junction'))).toEqual(['junction-skill', 'mixed-skill'])
  })

  it('copies-only keeps rows with at least one copy harness and drops junction-only and missing', () => {
    expect(names(filterByInstallMode(rows, audit, 'copy'))).toEqual(['copy-skill', 'mixed-skill'])
  })

  it('missing requires actual audit evidence; absent audit entries stay unknown', () => {
    expect(names(filterByInstallMode(rows, audit, 'missing'))).toEqual(['missing-skill'])
  })

  it('all-mode is a no-op', () => {
    expect(names(filterByInstallMode(rows, audit, 'all'))).toEqual(names(rows))
    expect(names(filterByInstallMode(rows, null, 'all'))).toEqual(names(rows))
  })

  it('rows without audit data are excluded from every evidence-based mode', () => {
    expect(names(filterByInstallMode(rows, null, 'junction'))).toEqual([])
    expect(names(filterByInstallMode(rows, null, 'copy'))).toEqual([])
    expect(names(filterByInstallMode(rows, null, 'missing'))).toEqual([])
  })

  it('filters the complete inventory before pagination, including matches after row 50', () => {
    const largeRows = Array.from({ length: 120 }, (_, index) => ({ name: `example-${index}` }))
    const largeAudit = largeRows.map((row, index) => ({ name: row.name, status: 'ok', kind: { codex: index < 60 ? 'copy' : 'junction' }, present: ['codex'] }))
    const first = pageByInstallMode(largeRows, largeAudit, 'junction', 1)
    const second = pageByInstallMode(largeRows, largeAudit, 'junction', 2)
    expect(first.total).toBe(60)
    expect(first.groups.flatMap(group => group.skills)).toHaveLength(50)
    expect(first.groups[0]?.skills[0]?.name).toBe('example-60')
    expect(second.groups.flatMap(group => group.skills)).toHaveLength(10)
  })
  it('does not interpret an incomplete audit record as proof of absence', () => {
    expect(filterByInstallMode([{ name: 'example' }], [{ name: 'example', status: 'unknown', kind: {} }], 'missing')).toEqual([])
  })
})
