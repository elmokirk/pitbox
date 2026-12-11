import { afterEach, expect, it, vi } from 'vitest'
import { computed, createRenderer, createSSRApp, h, nextTick, ref, ssrContextKey, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import Connect from '../../app/components/agents/AgentConnectDialog.vue'
import { documentationLink } from '../../app/utils/documentation'
import { existsSync } from 'node:fs'
import { clientComponent } from '../setup/clientComponent'
afterEach(() => vi.unstubAllGlobals())
it('leads connection setup with its purpose and keeps terminal instructions in a disclosure', async () => {
  for (const [name, value] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('$fetch', async () => ({ clients: {} }))
  const app = createSSRApp(Connect, { open: false })
  const stub = { props: ['description', 'label'], setup: (props: any, { slots }: any) => () => h('div', [props.description, props.label, slots.body?.(), slots.footer?.()]) }
  for (const name of ['UModal', 'USelect', 'UButton']) app.component(name, stub)
  expect(await renderToString(app)).toContain('Let your agent find Skills and ask you to approve changes in Pitbox.')
})

it('offers branded plugin guidance and collapsed links that resolve to shipped documentation', async () => {
  for (const [name, value] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, value)
  const app = createSSRApp(Connect, { open: false })
  const stub = { props: ['description', 'label'], setup: (props: any, { slots }: any) => () => h('div', [props.description, props.label, slots.body?.(), slots.footer?.(), slots.default?.()]) }
  for (const name of ['UModal', 'USelect', 'UButton', 'UIcon']) app.component(name, stub)
  const html = await renderToString(app)
  expect(html).not.toContain('npm install -g @pitbox/cli')
  expect(html).not.toContain('npm link')
  expect(html).toContain('how-to/install-plugins.md')
  expect(html).toContain('how-to/connect-hermes.md')
  expect(html).toMatch(/<details[^>]*>\s*<summary>Other agents and remote hosts<\/summary>/)
  expect(html).toContain('Docker')
  expect(html).toContain('VPS')
  expect(html).toContain('stdio-only')
  expect(html).toContain('SSH')
  expect(html).toContain('no open MCP port')
  for (const page of ['install-plugins', 'connect-hermes', 'connect-remote-agents'] as const) {
    const link = documentationLink(page)
    expect(html).toContain(link)
    expect(existsSync(new URL('../../../' + new URL(link).pathname.split('/main/')[1], import.meta.url))).toBe(true)
  }
  for (const label of ['Claude Code', 'Codex', 'Pi', 'OpenCode', 'Hermes']) expect(html).toContain('aria-label="' + label + '"')
})

it('renders the generic stdio example from the setup API only inside the closed disclosure', async () => {
  for (const [name, value] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, value)
  const example = JSON.stringify({ mcpServers: { pitbox: { command: 'node', args: ['<pitbox-package>/scripts/mcp-server.mjs'], env: { PITBOX_ROOT: '<pitbox-workspace>' } } } })
  const fetch = vi.fn().mockResolvedValue({ clients: {}, genericStdioJson: example });vi.stubGlobal('$fetch', fetch)
  const renderer = createRenderer<any, any>({
    createElement: tag => ({ tag, props: {}, children: [] }), createText: text => ({ text }), createComment: () => ({}),
    setText(node, text) { node.text = text }, setElementText(node, text) { node.text = text }, patchProp(node, key, _old, value) { node.props[key] = value },
    insert(node, parent) { node.parent = parent;parent.children.push(node) }, remove() {}, parentNode: node => node.parent, nextSibling: () => null
  })
  const root: any = { children: [] }
  const app = renderer.createApp(clientComponent(Connect, new URL('../../app/components/agents/AgentConnectDialog.vue', import.meta.url)), { open: true })
  app.provide(ssrContextKey, {})
  for (const name of ['UModal', 'USelect', 'USelectMenu', 'UButton', 'UIcon']) app.component(name, { setup: (_: any, { slots }: any) => () => h('div', [slots.default?.(), slots.body?.(), slots.footer?.()]) })
  app.mount(root)
  for (let i = 0; i < 4; i++) await nextTick()
  const nodes = (node: any): any[] => [node, ...(node.children || []).flatMap(nodes)]
  const config = nodes(root).find(node => node.props?.['aria-label'] === 'Generic stdio MCP configuration')
  expect(config?.text).toBe(example)
  const disclosure = config.parent.parent
  expect(disclosure.tag).toBe('details')
  expect(disclosure.props.open).toBeUndefined()
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/agents/setup', { timeout: 6000 })
  app.unmount()
})
