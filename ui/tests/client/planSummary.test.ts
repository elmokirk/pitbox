import { expect, it } from 'vitest'
import { planSummary } from '../../app/utils/view/planSummary'
it('describes entry types and targets including skipped and unknown changes', () => {
  expect(planSummary({ type: 'activate', target: 'demo' })).toBe('Activate Skill demo')
  expect(planSummary({ type: 'deinstall', target: 'demo -> codex' })).toBe('Remove Skill demo from Codex')
  expect(planSummary({ type: 'already-absent', target: 'demo -> codex' })).toBe('Skill demo is already absent from Codex')
  expect(planSummary({ type: 'skip', target: 'demo -> codex' })).toBe('Skip installation of Skill demo in Codex')
  expect(planSummary({ type: 'new-kind', target: 'demo' })).toContain('Review proposed change for demo')
  expect(planSummary({ type: 'decision', target: 'req-1', decision: 'deny', skill: 'demo', action: 'sync', requested_by: 'Codex' })).toBe('Deny the sync request for Skill demo from Codex')
  expect(planSummary({ type: 'decision', target: 'req-1', decision: 'approve', skill: 'demo', action: 'propose', requested_by: 'Claude Code' })).toBe('Approve the propose request for Skill demo from Claude Code')
})

it('uses the Skill name and tool target of a nested batch assessment', () => {
  expect(planSummary({ action: 'install', name: 'demo', target: 'codex' })).toBe('Install Skill demo in Codex')
  expect(planSummary({ action: 'skip', name: 'demo', target: 'claude-code' })).toBe('Skip installation of Skill demo in Claude Code')
})

it('explains divergent replacement with its backup and proposal application', () => {
  expect(planSummary({ type: 'replace-divergent', target: 'demo -> agents', backup_dir: 'registry/_backups/demo-agents-<timestamp>' })).toContain('backup')
  expect(planSummary({ type: 'apply', target: 'demo', detail: 'write 2 files (lifecycle active unchanged)' })).toContain('lifecycle active unchanged')
})

it('describes the reviewed Off and Turn on steps', () => {
  expect(planSummary({ type: 'lifecycle', target: 'demo', enabled: false })).toBe('Turn off Skill demo after removing its installations')
  expect(planSummary({ type: 'activate', target: 'demo', enabled: true })).toBe('Turn on Skill demo without installing it')
})
