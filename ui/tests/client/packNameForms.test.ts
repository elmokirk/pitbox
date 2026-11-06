import { beforeAll, afterAll, expect, it, vi } from 'vitest'
import { computed, ref, createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import PackEditor from '../../app/components/packs/PackEditor.vue'
import PackWizard from '../../app/components/packs/PackWizard.vue'
beforeAll(() => { vi.stubGlobal('ref', ref); vi.stubGlobal('computed', computed) })
afterAll(() => vi.unstubAllGlobals())
const guidance = 'Use lowercase letters, numbers and hyphens, for example &quot;team-review&quot;'
async function render(component: any, props: any) {
  const app = createSSRApp(component, props)
  for (const name of ['UInput', 'USelectMenu', 'UFormField', 'UButton', 'UCheckbox']) app.component(name, {
    props: ['label', 'description', 'error', 'disabled', 'title'],
    setup: (p: any, { slots }: any) => () => h('div', { 'data-disabled': p.disabled, 'data-error': p.error }, [p.label, p.description, p.error, p.title, slots.default?.()])
  })
  return renderToString(app)
}
it('shows the same actionable naming guidance in both Pack forms', async () => {
  for (const [component, props] of [[PackEditor, { pack: null, initialMembers: ['demo'], skills: [{ name: 'demo' }], busy: false }], [PackWizard, { selected: ['demo'], skills: [{ name: 'demo' }], busy: false }]]) {
    expect(await render(component, props)).toContain(guidance)
  }
})
it('blocks invalid names in the Pack editor before a preview can be submitted', async () => {
  const html = await render(PackEditor, { pack: { name: 'Bad Name!', members: ['demo'] }, initialMembers: [], skills: [{ name: 'demo' }], busy: false })
  expect(html).toContain(guidance)
  expect(html).toContain('data-disabled="true"')
})

it('keeps untouched names neutral and stacks Pack fields at full width', async () => {
  const html = await render(PackEditor, { pack: { name: 'team-review', members: ['demo'] }, initialMembers: [], skills: [{ name: 'demo' }], busy: false })
  expect(html).not.toMatch(/data-error(?:[ =])/)
  expect(html).not.toContain('sm:grid-cols-2')
})
