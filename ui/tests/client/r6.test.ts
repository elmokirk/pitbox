import { describe, expect, it, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { computed, createSSRApp, defineComponent, h, ref } from 'vue'
import { renderToString } from '@vue/server-renderer'
import PackMemberReview from '../../app/components/packs/PackMemberReview.vue'
import LifecycleBadge from '../../app/components/LifecycleBadge.vue'
import { installChips, INSTALL_CHIP_LEGEND } from '../../app/utils/view/installChips'
import { skillColumnValues, sortSkills } from '../../app/utils/skillColumnMenu'
import { TABLE_COLUMNS } from '../../app/utils/skillTableColumns'
import type { AuditSkill, RegistrySkill } from '../../shared/types/pitbox'

const source = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
afterEach(() => vi.unstubAllGlobals())

describe('Round 6 owner feedback', () => {
  it('reviews Pack members as a table with version, coloured status and description', async () => {
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('useLazyFetch', () => ({ data: ref({ skills: [{ name: 'alpha', version: '0.1.1', lifecycle: 'active', description: 'Alpha skill' }] }) }))
    const app = createSSRApp(PackMemberReview, { names: ['alpha', 'ghost'] })
    app.component('UTooltip', defineComponent({ setup: (_, { slots }) => () => slots.default?.() }))
    app.component('UBadge', defineComponent({ props: ['color'], setup: (props, { slots }) => () => h('span', { 'data-color': props.color }, slots.default?.()) }))
    const html = await renderToString(app)
    expect(html).toMatch(/<th[^>]*>Version<\/th>/)
    expect(html).toContain('0.1.1')
    expect(html).toContain('<span data-color="success"')
    expect(html).toContain('Alpha skill')
    expect(html).toContain('Not in workspace')
    expect(source('app/components/actions/ActionPlanDialog.vue')).not.toContain("Skills: {{ members(entry).join(', ') }}")
  })

  it('colours every lifecycle status through the shared badge', async () => {
    for (const file of ['app/components/packs/PackMemberTable.vue', 'app/components/skills/SkillTable.vue', 'app/components/HelpCenterDialog.vue']) expect(source(file), file).toContain('<LifecycleBadge')
    expect(source('app/components/packs/PackMemberTable.vue')).not.toContain("{{ lifecycleLabel(skill.lifecycle || '') }}")
    const legend = source('app/components/HelpCenterDialog.vue')
    expect(legend).toContain('v-for="(hint, lifecycle) in LIFECYCLE_HINTS"')
    expect(legend).toContain('<LifecycleBadge :lifecycle="lifecycle" />')
    for (const [lifecycle, label, color] of [
      ['active', 'Active', 'success'], ['in-progress', 'Staged for review', 'info'],
      ['deprecated', 'Retired', 'error'], ['', 'Unknown', 'neutral']
    ]) {
      const app = createSSRApp(LifecycleBadge, { lifecycle })
      app.component('UTooltip', defineComponent({ setup: (_, { slots }) => () => slots.default?.() }))
      app.component('UBadge', defineComponent({ props: ['color'], setup: (props, { slots }) => () => h('span', { 'data-color': props.color }, slots.default?.()) }))
      const html = await renderToString(app)
      expect(html).toContain(`<span data-color="${color}"`)
      expect(html).toContain(`>${label}</span>`)
    }
  })

  it('marks differences yellow and copies outside the workspace blue, and explains them in the legend', () => {
    const row: AuditSkill = { name: 'a', status: 'drifted', kind: {}, registry: { lifecycle: 'active' }, targets: { pi: { kind: 'copy', drift: { kind: 'content' } } } }
    expect(installChips(row, ['pi'])[0]!.state).toBe('differs')
    expect(installChips({ name: 'b', status: 'ungoverned', kind: {}, targets: { pi: { kind: 'copy' } } }, ['pi'])[0]!.state).toBe('foreign')
    expect(INSTALL_CHIP_LEGEND.map(item => item.state)).toEqual(['in_sync', 'older_copy', 'differs', 'changed', 'broken', 'invalid', 'foreign', 'missing', 'not_installed'])
    const css = source('app/components/brand/InstallStateLabel.vue')
    expect(css).toContain('[data-shape="ring"] .state-dot { border: 2px solid var(--ui-warning); }')
    expect(css).toContain('[data-shape="square"] .state-dot { background: var(--ui-info); border-radius: 0; }')
    expect(source('app/components/HelpCenterDialog.vue')).toContain('INSTALL_CHIP_LEGEND')
  })

  it('lets dropdown panels grow to their longest item and widens the agent dialogs', () => {
    const config = source('app/app.config.ts')
    expect(config.match(/content: 'w-auto min-w-\(--reka-select-trigger-width\)/g)).toHaveLength(2)
    expect(source('app/components/skills/ManageAgentsDialog.vue')).toContain("content: 'sm:max-w-6xl")
    expect(source('app/components/skills/SkillReaderDialog.vue')).toContain("content: 'sm:max-w-6xl")
  })

  it('adds Packs, Added and Source columns; Packs and Added sort and filter', () => {
    expect(TABLE_COLUMNS).toEqual(expect.arrayContaining(['packs', 'added', 'source']))
    const older = { name: 'old', added: '2026-10-01T10:00:00.000Z', packs: ['team'] } as RegistrySkill
    const newer = { name: 'new', added: '2026-10-29T18:48:57.381Z', packs: [] } as RegistrySkill
    expect(skillColumnValues(older, 'packs')).toEqual(['team'])
    expect(skillColumnValues(newer, 'packs')).toEqual(['None'])
    expect(skillColumnValues(newer, 'added')).toEqual(['2026-10-29'])
    expect(sortSkills([older, newer], { column: 'added', direction: 'desc' }).map(skill => skill.name)).toEqual(['new', 'old'])
    expect(source('app/components/skills/SkillReaderContent.vue')).toContain('<dt>Area</dt>')
  })
})
