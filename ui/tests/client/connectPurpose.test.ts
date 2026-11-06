import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import Connect from '../../app/components/agents/AgentConnectDialog.vue'
afterEach(() => vi.unstubAllGlobals())
it('leads connection setup with its purpose and keeps terminal instructions in a disclosure', async () => {
  for (const [name, value] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('$fetch', async () => ({ clients: {} }))
  const app = createSSRApp(Connect, { open: false })
  const stub = { props: ['description', 'label'], setup: (props: any, { slots }: any) => () => h('div', [props.description, props.label, slots.body?.(), slots.footer?.()]) }
  for (const name of ['UModal', 'USelect', 'UButton']) app.component(name, stub)
  expect(await renderToString(app)).toContain('Let your agent find Skills and ask you to approve changes in Pitbox.')
})

it('offers package installation and branded native plugin guidance with the two docs links', async () => {
  for (const [name, value] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, value)
  const app = createSSRApp(Connect, { open: false })
  const stub = { props: ['description', 'label'], setup: (props: any, { slots }: any) => () => h('div', [props.description, props.label, slots.body?.(), slots.footer?.(), slots.default?.()]) }
  for (const name of ['UModal', 'USelect', 'UButton', 'UIcon']) app.component(name, stub)
  const html = await renderToString(app)
  expect(html).toContain('npm install -g pitbox')
  expect(html).toContain('npm link')
  expect(html).toContain('how-to/install-plugins.md')
  expect(html).toContain('how-to/connect-hermes.md')
  for (const label of ['Claude Code', 'Codex', 'Pi', 'OpenCode', 'Hermes']) expect(html).toContain('aria-label="' + label + '"')
})
