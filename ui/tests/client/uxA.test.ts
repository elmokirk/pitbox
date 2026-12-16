import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { computed, createSSRApp, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import Layout from '../../app/layouts/default.vue'
import SkillColumnMenu from '../../app/components/skills/SkillColumnMenu.vue'
import { filterSkills } from '../../app/utils/skillFacets'
import { columnValues, sortSkills, skillSections } from '../../app/utils/skillColumnMenu'
import { brandFor, brandIconItems } from '../../app/utils/agentBrands'
import type { RegistrySkill } from '../../shared/types/pitbox'
const source = (path: string) => readFileSync(new URL(`../../app/${path}`, import.meta.url), 'utf8')
const rows = [
  { name: 'b', lifecycle: 'inbox', declared_author: 'Zed', bundle: 'tools', version: '2', installed_in: ['agents'] },
  { name: 'a', lifecycle: 'active', declared_author: 'Ada', version: '1', installed_in: [] },
  { name: 'c', lifecycle: 'deprecated', declared_author: 'Ada', bundle: 'tools', version: '1', installed_in: [] }
] as RegistrySkill[]
describe('UX-A', () => {
  it('wraps sidebar footer labels', () => {
    const layout = source('layouts/default.vue'), css = source('assets/css/sidebar.css')
    for (const label of ['Guide and legend', 'Connect agents', 'Private by default']) expect(layout).toContain(label)
    expect(css).toMatch(/\.sb-sidebar\s*\{[^}]*overflow-x: hidden/)
    expect(css).toContain('white-space: normal')
  })
  it('shares the full-width page container', () => {
    expect(source('layouts/default.vue').match(/sb-page-container/g)).toHaveLength(2)
    expect(source('assets/css/main.css')).toMatch(/\.sb-page-container\s*\{[^}]*width: 100%/)
    expect(source('pages/skills/[name].vue')).not.toContain('880px')
  })
  it('renders a primary Actions button', () => {
    const menu = source('components/skills/ActionMenu.vue')
    expect(menu).toContain("compact ? 'neutral' : 'primary'")
    expect(menu).toContain("compact ? 'ghost' : 'solid'")
    expect(menu).toContain('chevronDown')
  })
  it('shortens shared harness labels', () => {
    expect(brandFor('agents').label).toBe('General agents')
    expect(brandIconItems(['agents'])[0]?.description).toMatch(/^Codex, Grok Build, OpenCode, Pi\. Also read by GitHub Copilot and Gemini CLI .*\(checked 2026-12-15\).*Pitbox does not test them\.$/)
  })
  it('keeps reader height stable', () => {
    expect(source('components/skills/SkillReaderDialog.vue')).toContain('h-[calc(100dvh-2rem)]')
    expect(source('components/skills/SkillReaderContent.vue')).toContain('reader--dialog')
    expect(source('components/skills/SkillBundleViewer.vue')).toContain('min-height: 0')
  })
  it('draws collapsible tree guides', () => {
    const viewer = source('components/skills/SkillBundleViewer.vue')
    expect(viewer).toContain('tree-guide')
    expect(viewer).toContain('border-left: 1px solid')
    expect(viewer).toContain('toggleFolder(row.path)')
  })
  it('filters all five columns through shared facets', () => {
    const facets = { areas: [], tags: [], lifecycle: '', installed: '', columns: { lifecycle: ['active', 'inbox'], author: ['Ada'], bundle: ['No Bundle'], version: ['1'], installations: ['None'] } }
    expect(filterSkills(rows, null, facets).map(row => row.name)).toEqual(['a'])
    expect(columnValues(rows, 'author')).toEqual(['Ada', 'Zed'])
  })
  it('sorts and groups Skills', () => {
    expect(sortSkills(rows, { column: 'author', direction: 'asc' }).map(row => row.name)).toEqual(['a', 'c', 'b'])
    expect(sortSkills(rows, { column: 'version', direction: 'desc' })[0]?.name).toBe('b')
    expect(skillSections(rows, 'lifecycle').map(group => [group.name, group.skills.length])).toEqual([['Active', 1], ['Inbox', 1], ['Retired', 1]])
    expect(skillSections(rows, 'bundle').find(group => group.name === 'tools')?.skills).toHaveLength(2)
    expect(source('components/skills/SkillTable.vue')).toContain('SkillColumnMenu')
    expect(source('components/skills/SkillColumnMenu.vue')).toContain('Group by this column')
  })
})

afterEach(() => vi.unstubAllGlobals())
it('renders all footer labels in the real app layout', async () => {
  for (const [key, value] of Object.entries({ computed, ref, shallowRef, watch, useId: () => 'main', useRoute: () => ({ path: '/', query: {} }), useHead: () => {}, useLazyFetch: () => ({ data: ref(null) }) })) vi.stubGlobal(key, value)
  const app = createSSRApp(Layout)
  const stub = { props: ['label'], setup: (p: { label?: string }, { slots }: { slots: Record<string, () => unknown> }) => () => h('span', [p.label, slots.default?.()]) }
  for (const name of ['NuxtLink', 'UButton', 'UIcon', 'UPopover', 'UTooltip', 'UModal', 'UColorModeButton', 'UBadge', 'USelect']) app.component(name, stub)
  const html = await renderToString(app)
  for (const label of ['Guide and legend', 'Connect agents', 'Local workspace \u00b7 Private by default']) expect(html).toContain(label)
  // Plan 0.1.1: the app itself carries its alpha status as a badge.
  expect(html).toMatch(/data-testid="app-alpha"[^>]*>[\s\S]*?Alpha/)
})
it('column controls emit shared facet updates, sorting and grouping', async () => {
  vi.stubGlobal('computed', computed)
  const buttons: Record<string, () => void> = {}
  const checks: Record<string, () => void> = {}
  const facets = { areas: [], tags: [], lifecycle: 'active', installed: '' }
  const onFacets = vi.fn(), onSort = vi.fn(), onGroup = vi.fn()
  const app = createSSRApp(SkillColumnMenu, { column: 'lifecycle', rows, facets, onFacets, onSort, onGroup })
  app.component('UPopover', { setup: (_: unknown, { slots }: { slots: Record<string, () => unknown> }) => () => h('div', [slots.default?.(), slots.content?.()]) })
  app.component('UButton', { props: ['label'], setup: (p: { label: string }, { attrs }: { attrs: Record<string, unknown> }) => { buttons[p.label] = attrs.onClick as () => void; return () => h('button', p.label) } })
  app.component('UCheckbox', { props: ['label', 'modelValue'], setup: (p: { label: string }, { attrs }: { attrs: Record<string, unknown> }) => { checks[p.label] = attrs['onUpdate:modelValue'] as () => void; return () => h('span', p.label) } })
  await renderToString(app)
  checks['Inbox']!()
  expect(onFacets).toHaveBeenCalledWith({ ...facets, lifecycle: '', columns: { lifecycle: ['active', 'inbox'] } })
  buttons['Sort descending']!()
  expect(onSort).toHaveBeenCalledWith({ column: 'lifecycle', direction: 'desc' })
  buttons['Group by this column']!()
  expect(onGroup).toHaveBeenCalledWith('lifecycle')
})

it('uses a nonempty value for the Nuxt grouping select', () => {
  expect(source('pages/index.vue')).not.toContain("value: ''")
})
