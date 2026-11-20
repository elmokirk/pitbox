import { expect, it } from 'vitest'
it('renders guide tabs with the same height style', async () => {
 vi.stubGlobal('ref', ref)
 const { default: Guide } = await import('../../app/components/HelpCenterDialog.vue')
 const app = createSSRApp(Guide, { open: true })
 app.component('UModal', { setup: (_: unknown, { slots }: any) => () => h('div', slots.body?.()) })
 app.component('UTabs', { props: ['items'], setup: (p: any, { slots }: any) => () => h('div', p.items.map((item: any) => slots.content?.({ item }))) })
 for (const name of ['UButton','UBadge']) app.component(name, { setup: () => () => h('span') })
 const html = await renderToString(app)
 const regions = [...html.matchAll(/class="help-sections" style="([^"]+)"/g)]
 expect(regions.length).toBeGreaterThan(1)
 expect(new Set(regions.map(r => r[1])).size).toBe(1)
 expect(regions[0]![1]).toContain('height:min(62vh, 640px)')
 vi.unstubAllGlobals()
})
import { computed, createSSRApp, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { vi } from 'vitest'
import SkillFilters from '../../app/components/skills/SkillFilters.vue'
it('renders one search and Origin inside the existing facets menu', async () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  const app = createSSRApp(SkillFilters, { query: '', sourceQuery: 'ZIP archive', facets: { areas: [], tags: [], lifecycle: '', installed: '' }, areas: [], tags: [], harnesses: [] })
  for (const name of ['UPopover', 'UFormField']) app.component(name, { setup: (_: unknown, { slots }: any) => () => h('div', [slots.default?.(), slots.content?.()]) })
  app.component('UInput', { setup: () => () => h('input', { type: 'search' }) })
  app.component('USelect', { setup: (_: unknown, { attrs }: any) => () => h('select', { 'aria-label': attrs['aria-label'] }) })
  for (const name of ['UButton', 'UBadge', 'UCheckbox', 'AgentTargetSelect']) app.component(name, { setup: (_: unknown, { slots }: any) => () => h('span', slots.default?.()) })
  const html = await renderToString(app)
  expect(html.match(/type="search"/g)).toHaveLength(1)
  expect(html).toContain('aria-label="Origin"')
  vi.unstubAllGlobals()
})
