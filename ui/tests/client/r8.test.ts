import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { LIFECYCLE_HINTS } from '../../app/utils/view/lifecycle'

const source = (file: string) => readFileSync(new URL(`../../app/${file}`, import.meta.url), 'utf8')

// Verified findings from the UI red-team review (2026-10-30).
describe('Round 8 red-team fixes', () => {
  it('shows readable scans of every installed Skill in the agent review', () => {
    const dialog = source('components/skills/ManageAgentsDialog.vue')
    expect(dialog).toContain('function planScans(plan: ActionPreview)')
    expect(dialog).toContain('<SkillScanBlock v-for="item in planScans(plan)"')
  })
  it('hands a conflict over to the Skill resolve page and honours link filters', () => {
    expect(source('components/skills/ManageAgentsDialog.vue')).toContain(':to="`/audit/${encodeURIComponent(name)}`"')
    expect(source('pages/audit/index.vue')).toContain('useRoute().query.q')
    expect(source('components/packs/PacksWorkspace.vue')).toContain('route.query.pack')
  })
  it('describes staged Skills without denying already installed copies and names current actions', () => {
    expect(LIFECYCLE_HINTS['in-progress']).not.toContain('not installed anywhere')
    expect(source('pages/audit/index.vue')).not.toContain('Install in Tools')
  })
  it('uses the shared coloured status badge on the Skill page', () => {
    const reader = source('components/skills/SkillReaderContent.vue')
    expect(reader).toContain('<LifecycleBadge :lifecycle="data.lifecycle" />')
    expect(reader).not.toContain('<UBadge color="neutral" size="md">{{ lifecycleLabel')
  })
})
