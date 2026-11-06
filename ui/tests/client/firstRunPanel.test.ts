import { afterEach, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick } from 'vue'
import { renderToString } from 'vue/server-renderer'
import FirstRunPanel from '../../app/components/skills/FirstRunPanel.vue'

const focus = vi.hoisted(() => vi.fn())
vi.mock('vue', async importOriginal => {
  const vue = await importOriginal<typeof import('vue')>()
  return { ...vue, onMounted: (callback: () => void) => callback(), useTemplateRef: () => vue.shallowRef({ focus }) }
})
afterEach(() => { vi.unstubAllGlobals(); focus.mockClear() })

async function render(dismissed: boolean) {
  const onAdopt = vi.fn()
  let bringIn: (() => void) | undefined
  vi.stubGlobal('localStorage', { getItem: vi.fn(() => dismissed ? '1' : null) })
  const app = createSSRApp(FirstRunPanel, { skills: [{ name: 'pitbox' }], audit: [{ name: 'external', status: 'ungoverned', kind: {} }], onAdopt })
  app.component('UButton', defineComponent({ setup: (_, { attrs }) => { bringIn = attrs.onClick as () => void; return () => h('button', String(attrs.label)) } }))
  const html = await renderToString(app)
  await nextTick()
  return { html, bringIn, onAdopt }
}

it('offers staged adoption and focuses Later by default', async () => {
  const { html, bringIn, onAdopt } = await render(false)
  expect(html).toContain('Pitbox found 1 Skills installed in your agents.')
  expect(html).toContain('Installed files stay untouched')
  expect(html).toContain('Later')
  expect(focus).toHaveBeenCalled()
  bringIn!()
  expect(onAdopt).toHaveBeenCalledTimes(1)
})

it('honors the remembered Later dismissal', async () => {
  const { html } = await render(true)
  expect(html).not.toContain('Bring them in as staged Skills')
  expect(focus).not.toHaveBeenCalled()
})
