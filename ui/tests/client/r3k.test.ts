import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import LoadingSkeleton from '../../app/components/LoadingSkeleton.vue'
import { installChips } from '../../app/utils/view/installChips'
import { auditTargetIds } from '../../app/utils/harnessStorage'
import type { AuditResponse, AuditSkill } from '../../shared/types/pitbox'

const source = (file: string) => readFileSync(new URL(`../../app/${file}`, import.meta.url), 'utf8')
const SIX = ['claude-code', 'agents', 'pi', 'opencode', 'cursor', 'github-copilot']

describe('R3-K owner feedback round 5', () => {
  it('lists every available install target in matrix order, not only the audit harness counts', () => {
    const audit = {
      install_targets: [...SIX, 'unavailable'].map(id => ({ id, label: id, destination: `/${id}`, available: id !== 'unavailable', visible_to: [id] })),
      harnesses: { per_skill_counts: { 'claude-code': 1, codex: 1 } },
      skills: []
    } as AuditResponse
    expect(auditTargetIds(audit)).toEqual(SIX)
    expect(auditTargetIds({ harnesses: { per_skill_counts: { 'claude-code': 1 } } })).toEqual(['claude-code'])
  })

  it('shows installed, missing and drifted targets as states without letter glyphs', () => {
    const row: AuditSkill = {
      name: 'alpha', status: 'drifted', kind: {}, registry: { lifecycle: 'active' },
      targets: { 'claude-code': { kind: 'copy' }, agents: { kind: 'junction' }, pi: { kind: 'copy', drift: { kind: 'content' } }, opencode: { kind: 'missing' }, cursor: { kind: 'missing' }, 'github-copilot': { kind: 'missing' } }
    }
    const chips = installChips(row, SIX)
    expect(chips.map(chip => [chip.harness, chip.state])).toEqual([['claude-code', 'in_sync'], ['agents', 'in_sync'], ['pi', 'differs'], ['opencode', 'not_installed'], ['cursor', 'not_installed'], ['github-copilot', 'not_installed']])
    expect(chips[2]!.text).toBe('Pi: Differs from workspace. Installed version: not recorded; workspace version: not recorded')
    expect(chips[3]!.text).toBe('OpenCode: Not installed')
    expect(chips.some(chip => 'glyph' in chip)).toBe(false)
    expect(source('components/skills/SkillTable.vue')).not.toContain('chip.glyph')
  })

  it('renders a busy skeleton region instead of loading text', async () => {
    const app = createSSRApp(LoadingSkeleton, { label: 'Loading skills', shape: 'table', rows: 2, columns: 3 })
    app.component('USkeleton', { setup: () => () => h('i', { 'data-skeleton': '' }) })
    const html = await renderToString(app)
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Loading skills')
    expect(html.match(/data-skeleton/g)).toHaveLength(6)
    for (const file of ['pages/index.vue', 'pages/ingest.vue', 'pages/audit/index.vue', 'pages/audit/[name].vue', 'components/skills/SkillReaderContent.vue', 'components/skills/SkillBundleViewer.vue', 'components/skills/ManageAgentsDialog.vue', 'components/packs/PacksWorkspace.vue', 'components/inbox/RequestQueue.vue', 'components/agents/AgentConnectDialog.vue', 'components/actions/ActionPlanDialog.vue']) {
      const text = source(file)
      expect(text, file).toContain('<LoadingSkeleton')
      expect(text, file).not.toMatch(/role="status"[^>]*>(Loading|Checking|Comparing)[^<]*…?<\/p>/)
      expect(text, file).not.toContain('animate-spin" />\n')
    }
  })

  it('keeps open and focus rings of collapsible triggers inside the dialog scroll container', () => {
    expect(source('components/skills/SkillReaderContent.vue')).toMatch(/\.reader--dialog \{[^}]*overflow: auto;[^}]*padding-inline: 4px;/)
  })

  it('offers Turn off in all agents as an outlined error button, not link text', () => {
    const line = source('components/skills/SkillReaderContent.vue').split('\n').find(text => text.includes('label="Turn off in all agents"'))!
    expect(line).toContain('color="error"')
    expect(line).toContain('variant="outline"')
    expect(line).toContain('icon="i-lucide-power-off"')
    expect(line).not.toContain('variant="link"')
  })

  it('aligns matrix headers and checkboxes on one centred axis with fixed column widths', () => {
    const dialog = source('components/skills/ManageAgentsDialog.vue')
    expect(dialog).toContain('scope="col" class="matrix-cell p-3"')
    expect(dialog.match(/<td v-for="target in targets" :key="target.id" class="matrix-cell p-3">/g)).toHaveLength(2)
    expect(dialog).toMatch(/\.matrix \{ table-layout: fixed;/)
    expect(dialog).toMatch(/\.matrix-cell \{ text-align: center;/)
  })
})
