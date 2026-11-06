import { describe, expect, it } from 'vitest'
import { storageOptions, groupAuditSkill, groupInstalled } from '../../app/utils/harnessStorage'
const groups = [{ id: 'agents', label: '~/.agents/skills (Codex, Cursor, GitHub Copilot, OpenCode, Pi)', members: ['codex', 'cursor', 'github-copilot', 'opencode', 'pi'], destination: '/synthetic/.agents/skills' }, { id: 'claude-code', label: '~/.claude/skills (Claude Code)', members: ['claude-code'], destination: '/synthetic/.claude/skills' }]
describe('physical harness storage presentation', () => {
  it('shows one shared target and preserves its actionable group id', () => {
    expect(storageOptions(['codex', 'cursor', 'pi', 'claude-code'], groups).map(item => item.value)).toEqual(['agents', 'claude-code'])
    expect(storageOptions(['cursor'], groups)[0]?.label).toBe('General agents')
    expect(groupInstalled(['cursor', 'pi'], groups)).toEqual(['agents'])
  })
  it('groups audit columns without mutating per-harness evidence or hiding additional readers', () => {
    const row = { name: 'demo', status: 'partial', present: ['cursor', 'pi'], kind: { cursor: 'copy', pi: 'copy' }, also_visible_to: ['opencode'] }
    const result = groupAuditSkill(row, groups)
    expect(result.present).toEqual(['agents'])
    expect(result.kind).toEqual({ agents: 'copy' })
    expect(result.also_visible_to).toEqual(['opencode'])
    expect(row.present).toEqual(['cursor', 'pi'])
  })
})
