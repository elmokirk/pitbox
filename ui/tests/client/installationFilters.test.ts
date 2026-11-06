import { describe, expect, it } from 'vitest'
import { filterInstallations } from '../../app/utils/installationFilters'
import type { AuditSkill } from '../../shared/types/pitbox'

const rows: AuditSkill[] = [
  { name: 'installed-skill', status: 'consistent', present: ['codex'], kind: { codex: 'copy' }, registry: { lifecycle: 'active' } },
  { name: 'other-tool-skill', status: 'partial', present: ['claude-code'], kind: { 'claude-code': 'copy' }, registry: { lifecycle: 'active' } },
  { name: 'unknown-source', status: 'ungoverned', present: ['claude-code'], kind: { 'claude-code': 'copy' } }
]
describe('installation discovery filters', () => {
  it('uses own-folder target presence even when the legacy harness list is empty', () => {
    const own: AuditSkill = { name: 'own-copy', status: 'consistent', present: [], kind: {}, targets: { pi: { kind: 'copy', state: 'in_sync' }, agents: { kind: 'missing', state: 'not_installed' } }, registry: { lifecycle: 'active' } }
    expect(filterInstallations([own], '', 'installed', 'pi')).toEqual([own])
    expect(filterInstallations([own], '', 'installed', 'all')).toEqual([own])
    expect(filterInstallations([own], '', 'missing', 'agents')).toEqual([own])
  })
  it('shows installed and missing canonical skills for a chosen tool', () => {
    expect(filterInstallations(rows, '', 'installed', 'codex').map(row => row.name)).toEqual(['installed-skill'])
    expect(filterInstallations(rows, '', 'missing', 'codex').map(row => row.name)).toEqual(['other-tool-skill'])
  })
  it('does not hide a missing installation when the tool column is selected', () => {
    expect(filterInstallations(rows, '', 'all', 'codex')).toHaveLength(3)
    expect(filterInstallations(rows, 'other', 'missing', 'codex')).toHaveLength(1)
  })
  it('treats a drifted status as needing attention', () => {
    const drifted: AuditSkill = { name: 'older-copy', status: 'drifted', present: ['codex'], kind: { codex: 'copy' }, registry: { lifecycle: 'active' } }
    const all = [...rows, drifted]
    expect(filterInstallations(all, '', 'attention', 'all').map(row => row.name)).toContain('older-copy')
    expect(filterInstallations(all, '', 'drifted', 'all').map(row => row.name)).toEqual(['older-copy'])
  })
})
