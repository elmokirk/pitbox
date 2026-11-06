import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import SelectionBar from '../../app/components/skills/SelectionBar.vue'

afterEach(() => vi.unstubAllGlobals())

async function renderSelection(names, skills = names.map(name => ({ name, lifecycle: 'active' }))) {
  vi.stubGlobal('computed', computed)
  const app = createSSRApp(SelectionBar, {
    names, missing: [], skills, ctx: { openPackWizard: vi.fn(), preview: vi.fn(), installOpen: vi.fn() }
  })
  app.component('UButton', defineComponent({ props: ['label'], setup: (props, { attrs }) => () => h('button', attrs, props.label) }))
  app.component('UIcon', defineComponent({ setup: () => () => h('span', { 'aria-hidden': 'true' }) }))
  app.component('UDropdownMenu', defineComponent({
    props: ['items', 'ui'], setup: (props, { slots }) => () => h('div', { 'data-item-ui': props.ui?.item }, [
      slots.default?.(), ...props.items.flat().map(item => h('section', slots.action?.({ item })))
    ])
  }))
  return await renderToString(app)
}

describe('real selection component rendering', () => {
  it('renders the nested action component, trigger and descriptive catalog entries', async () => {
    const html = await renderSelection(['example-a', 'example-b'])
    expect(html).toContain('aria-label="Actions for selected skills"')
    for (const title of ['Save as Pack', 'Manage in agents']) expect(html).toContain(title)
    expect(html).not.toContain('Ask Agent')
    expect(html).not.toContain('Turn off in all agents')
    expect(html).toContain('Membership without installation')
    expect(html).not.toMatch(/<actionmenu\b/i)
  })
  it('does not expose selection actions for an empty selection', async () => {
    expect(await renderSelection([])).not.toContain('Actions for selected skills')
  })
  it('left-aligns every action entry across the full item width', async () => {
    const html = await renderSelection(['example-a'])
    expect(html).toContain('data-item-ui="items-start text-left justify-start"')
    const entries = html.match(/<div class="action-entry[^"]*"/g) || []
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) {
      expect(entry).toContain('w-full')
      expect(entry).toContain('text-left')
    }
    const disabled = await renderSelection(['ghost-skill'], [])
    expect(disabled).toContain('class="action-entry w-full text-left disabled"')
    expect(disabled).toContain('action-reason')
  })
})
