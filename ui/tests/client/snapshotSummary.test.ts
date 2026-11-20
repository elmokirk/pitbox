import { describe, expect, it } from 'vitest'
import { snapshotAge, snapshotWarning, installedAgentIds } from '../../app/utils/snapshotSummary'
describe('Skills snapshot summary', () => {
  it('shows age without treating age alone as detected changes', () => {
    const now = Date.parse('2026-11-16T12:00:00Z')
    expect(snapshotAge('2026-11-16T11:57:00Z', now)).toBe('3 min ago')
    expect(snapshotAge('2026-11-16T12:00:00Z', now)).toBe('just now')
    expect(snapshotAge(undefined, now)).toBe('time unavailable')
    expect(snapshotWarning('stale', [])).toBe(false)
    expect(snapshotWarning('error', [])).toBe(true)
  })
  it('warns for detected installation changes and deduplicates installed agents', () => {
    expect(snapshotWarning('ready', [{ targets: { codex: { state: 'changed' } } }])).toBe(true)
    expect(snapshotWarning('ready', [{ targets: { codex: { state: 'in_sync' } } }])).toBe(false)
    expect(installedAgentIds([{ installed_in: ['codex'] }, { installed_in: ['codex', 'cursor'] }])).toEqual(['codex', 'cursor'])
    expect(installedAgentIds([{}])).toEqual([])
  })
})
