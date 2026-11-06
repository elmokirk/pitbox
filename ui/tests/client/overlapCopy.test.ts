import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { computed, ref, createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import TriggerOverlap from '../../app/components/skills/TriggerOverlap.vue'
beforeAll(() => vi.stubGlobal('computed', computed))
afterAll(() => vi.unstubAllGlobals())
async function render(conflicts: unknown[], pack = false) {
  vi.stubGlobal('useLazyFetch', () => ({ data: ref({ scope: { lifecycle: 'all', scanned: 13, top: 50 }, conflicts }), pending: ref(false), error: ref(null) }))
  const app = createSSRApp(TriggerOverlap, { members: ['alpha', 'beta'], pack })
  app.component('NuxtLink', { props: ['to'], setup: (_: any, { slots }: any) => () => h('a', slots.default?.()) })
  return renderToString(app)
}
it('explains an empty limited check before its coverage details', async () => {
  const html = await render([])
  expect(html).toContain('No similar descriptions found in this limited check. This does not test your coding agent.')
  expect(html.indexOf('No similar descriptions')).toBeLessThan(html.indexOf('Check limits'))
  expect(html).toContain('50')
})
it('explains what to do with a similar pair and links both Skills', async () => {
  const html = await render([{ a: 'alpha', b: 'beta', score: .6, sharedTokens: ['test'] }])
  expect(html).toContain('These Skills have similar descriptions. Read both and clarify when each should be used.')
  expect(html).toContain('alpha')
  expect(html).toContain('beta')
})

it('shows one plain limits sentence for Pack overlap without a nested disclosure', async () => {
  const html = await render([], true)
  expect(html).toContain('No two Skills in this Pack have similar descriptions, so agents are unlikely to confuse them.')
  expect(html).toContain('Checks the most similar pairs by shared description words. It does not run your agents.')
  expect(html).not.toContain('<details')
})
