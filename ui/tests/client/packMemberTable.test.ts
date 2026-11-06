import { expect, it, vi } from 'vitest'
import { computed, ref, createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import PackMemberTable from '../../app/components/packs/PackMemberTable.vue'
it('member table checkbox emits selection', async () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  const checks: Record<string, any> = {}
  const selected = vi.fn()
  const app = createSSRApp(PackMemberTable, { skills: [{ name: 'demo', lifecycle: 'in-progress', description: 'Review code' }], modelValue: [], 'onUpdate:modelValue': selected })
  app.component('UInput', defineComponent({ setup: () => () => h('input') }))
  app.component('UTooltip', defineComponent({ setup: (_, { slots }) => () => slots.default?.() }))
  app.component('UBadge', defineComponent({ props: ['color'], setup: (props, { slots }) => () => h('span', { 'data-color': props.color }, slots.default?.()) }))
  app.component('UCheckbox', defineComponent({ setup: (_, { attrs }) => { checks[String(attrs['aria-label'] || attrs.label)] = attrs; return () => h('input', { type: 'checkbox' }) } }))
  try {
    const html = await renderToString(app)
    expect(html).toContain('<span data-color="info"')
    expect(html).toContain('Staged for review')
    expect(html).toContain('Review code')
    expect(html.indexOf('type="checkbox"', html.indexOf('<tbody>'))).toBeLessThan(html.indexOf('demo</td>'))
    checks.demo['onUpdate:modelValue'](true)
    expect(selected).toHaveBeenCalledWith(['demo'])
  } finally { vi.unstubAllGlobals() }
})
