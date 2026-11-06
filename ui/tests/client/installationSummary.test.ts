import { expect, it } from 'vitest'
import { installationProblemSummary } from '../../app/utils/installationHealth'
import type { AuditSkill } from '../../shared/types/pitbox'

it('summarizes invalid and differing Skills once across tools and omits foreign copies', () => {
  const row = (name: string, state: string): AuditSkill => ({ name, status: state, kind: {}, targets: { pi: { kind: 'copy', state: state as any }, agents: { kind: 'copy', state: state as any } } })
  const rows = [row('bad', 'invalid'), row('old', 'older_copy'), row('edit', 'changed'), row('foreign', 'foreign'), row('clean', 'in_sync')]
  expect(installationProblemSummary(rows, ['pi', 'agents'])).toBe('1 invalid, 2 with changed copies')
  expect(installationProblemSummary([rows[4]!], ['pi'])).toBe('')
})
