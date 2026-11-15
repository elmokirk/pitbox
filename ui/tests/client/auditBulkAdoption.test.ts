import { afterEach, expect, it, vi } from 'vitest'
import { computed, createRenderer, h, nextTick, ref, shallowRef, ssrContextKey, watch } from 'vue'
import Audit from '../../app/pages/audit/index.vue'
import { clientComponent } from '../setup/clientComponent'

vi.mock('../../app/components/skills/AdoptionSelectionDialog.vue', () => ({ default: {
  props: ['open'], setup: (p: any) => () => h('section', { 'data-adoption-open': p.open }, 'Select conflict-free units')
} }))
vi.mock('../../app/components/installations/AuditMatrix.vue', () => ({ default: { setup: () => () => h('div') } }))
vi.mock('../../app/components/installations/DoctorHealth.vue', () => ({ default: { setup: () => () => h('div') } }))
afterEach(() => vi.unstubAllGlobals())

it('opens the existing selection dialog from the foreign filter without applying or previewing', async () => {
  const preview = vi.fn(), execute = vi.fn(), fetch = vi.fn()
  for (const [key, value] of Object.entries({ ref, shallowRef, computed, watch, useRoute: () => ({ query: {} }), $fetch: fetch })) vi.stubGlobal(key, value)
  vi.stubGlobal('useActionPlan', () => ({ phase: ref('idle'), plan: ref(null), receipt: ref(null), error: ref(''), preview, execute }))
  vi.stubGlobal('useLazyFetch', (url: string) => ({ data: ref(url === '/api/doctor' ? null : {
    skills: [{ name: 'foreign-one', status: 'ungoverned', kind: {}, targets: { pi: { kind: 'copy', state: 'foreign' } } }],
    install_targets: [{ id: 'pi', label: 'Pi', available: true, destination: '', visible_to: ['pi'] }]
  }), pending: ref(false), error: ref(null), refresh() {} }))
  const renderer = createRenderer<any, any>({
    createElement: tag => ({ tag, props: {}, children: [] }), createText: text => ({ text }), createComment: () => ({}),
    setText(node, text) { node.text = text }, setElementText(node, text) { node.text = text }, patchProp(node, key, _old, value) { node.props[key] = value },
    insert(node, parent) { node.parent = parent;parent.children.push(node) }, remove(node) { node.parent?.children.splice(node.parent.children.indexOf(node), 1) },
    parentNode: node => node.parent, nextSibling: () => null
  })
  const root: any = { children: [] }, buttons: any[] = []
  const app = renderer.createApp(clientComponent(Audit, new URL('../../app/pages/audit/index.vue', import.meta.url)))
  app.provide(ssrContextKey, {})
  app.component('UButton', { props: ['label', 'disabled', 'color'], setup: (p: any, { attrs }: any) => {
    buttons.push({ get label() { return p.label }, get color() { return p.color }, click() { if (!p.disabled) attrs.onClick?.() } })
    return () => h('button', p.label)
  } })
  for (const name of ['UTooltip', 'UInput', 'USelect', 'UBadge', 'UIcon']) app.component(name, { props: ['text'], setup: (p: any, { slots }: any) => () => h('div', { 'data-hint': p.text }, slots.default?.()) })
  const nodes = (node: any): any[] => [node, ...(node.children || []).flatMap(nodes)]
  app.mount(root)
  expect(buttons.some(button => button.label === 'Bring installed Skills…')).toBe(false)
  buttons.find(button => button.label === 'Not in workspace (1)').click();await nextTick()
  const bulk = buttons.find(button => button.label === 'Bring installed Skills…')
  expect(bulk).toBeDefined();expect(bulk.color).toBe('primary')
  expect(nodes(root).some(node => node.props?.['data-hint'] === 'List filters do not carry over. The dialog starts with nothing selected.')).toBe(true)
  bulk.click();await nextTick()
  expect(nodes(root).some(node => node.props?.['data-adoption-open'] === true)).toBe(true)
  expect(preview).not.toHaveBeenCalled();expect(execute).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled()
  app.unmount()
})
