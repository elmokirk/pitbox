import { afterEach, expect, it, vi } from 'vitest'
import { computed, createRenderer, h, ref, ssrContextKey } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import Reader from '../../app/components/skills/SkillReaderContent.vue'
import { clientComponent } from '../setup/clientComponent'

vi.mock('vue-router', () => ({ onBeforeRouteLeave: vi.fn() }))
vi.mock('../../app/composables/useActionPlan', () => ({ useActionPlan: () => ({ phase: ref('idle') }) }))
vi.mock('../../app/components/actions/ActionPlanDialog.vue', () => ({ default: { render: () => null } }))
vi.mock('../../app/components/skills/SkillBundleViewer.vue', () => ({ default: { setup: (_: unknown, { emit }: any) => { emit('dirty', true); return () => null } } }))
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

// A minimal Vue host exercises lifecycle hooks and emitted events without a DOM dependency.
const renderer = createRenderer<any, any>({
  createElement: () => ({ children: [], style: {} }), createText: () => ({}), createComment: () => ({}),
  setText() {}, setElementText() {}, patchProp() {}, insert(node, parent) { parent.children?.push(node) },
  remove() {}, parentNode: () => null, nextSibling: () => null
})
it('dirty route leave and tab close warn, cancellation keeps the editor alive, and unmount removes the listener', () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useLazyFetch', (url: string) => ({ data: ref(url === '/api/skill-detail' ? { name: 'demo', skill_md: '# Demo' } : null), pending: ref(false), error: ref(null), refresh() {} }))
  const ask = vi.fn().mockReturnValue(false), add = vi.fn(), remove = vi.fn()
  vi.stubGlobal('window', { confirm: ask, addEventListener: add, removeEventListener: remove })
  const app = renderer.createApp(clientComponent(Reader, new URL('../../app/components/skills/SkillReaderContent.vue', import.meta.url)), { name: 'demo', standalone: true })
  app.provide(ssrContextKey, {})
  const stub = { setup: (_: unknown, { slots }: any) => () => h('div', [slots.default?.(), slots.content?.()]) }
  for (const name of ['UButton', 'UAlert', 'UBadge', 'UCollapsible', 'NuxtLink']) app.component(name, stub)
  app.mount({ children: [] })
  const leave = vi.mocked(onBeforeRouteLeave).mock.calls[0]![0] as () => boolean
  expect(leave()).toBe(false);expect(ask).toHaveBeenCalledWith('Discard your unsaved changes?')
  ask.mockReturnValue(true);expect(leave()).toBe(true)
  const unload = add.mock.calls.find(call => call[0] === 'beforeunload')![1]
  const event = { preventDefault: vi.fn(), returnValue: undefined }
  unload(event);expect(event.preventDefault).toHaveBeenCalled();expect(event.returnValue).toBe('')
  app.unmount();expect(remove).toHaveBeenCalledWith('beforeunload', unload)
})
