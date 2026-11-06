import { describe, expect, it } from 'vitest'
import { connectInstructions } from '../../server/utils/agentConnection'

describe('connect dialog path-leak guard', () => {
  it('sends the one-click command for codex without resolved paths', () => {
    const payload = connectInstructions('codex')
    expect(payload.oneLiner).toBe('pitbox connect codex --json')
    expect(payload.agentPrompt).toContain('pitbox connect codex --json')
    expect(payload.applyCommand).toBe('pitbox connect codex --yes --json')
    expect(payload.exampleFormat).toBe('TOML')
    expect(payload.oneLiner).not.toContain('npx')
    expect(payload.exampleJson).toContain('<pitbox-workspace>')
    expect(JSON.stringify(payload)).not.toMatch(/C:\\\\Users/)
  })
  it('keeps every client payload placeholder-only', () => {
    for (const client of ['codex', 'opencode', 'claude-code'] as const) {
      const payload = connectInstructions(client)
      expect(payload.client).toBe(client)
      expect(payload.oneLiner).toBe(`pitbox connect ${client} --json`)
      expect(payload.agentPrompt).toContain(`pitbox connect ${client}`)
      expect(payload.exampleJson).toContain('<pitbox-workspace>')
      expect(JSON.stringify(payload)).not.toMatch(/C:\\\\Users/)
      expect(JSON.stringify(payload)).not.toMatch(/[A-Za-z]:\\\\/)
    }
  })
})
