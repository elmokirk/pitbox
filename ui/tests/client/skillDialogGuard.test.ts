import { afterEach, expect, it, vi } from 'vitest'
import { createRenderer, h, nextTick, ref, ssrContextKey } from 'vue'
import Dialog from '../../app/components/skills/SkillReaderDialog.vue'
import { clientComponent } from '../setup/clientComponent'
const { confirm } = vi.hoisted(() => ({ confirm: vi.fn() }))
vi.mock('../../app/components/skills/SkillReaderContent.vue', () => ({ default: { setup: (_: unknown, { expose }: any) => { expose({ confirmClose: confirm }); return () => null } } }))
afterEach(() => vi.clearAllMocks())
const renderer = createRenderer<any, any>({
  createElement: () => ({ children: [] }), createText: () => ({}), createComment: () => ({}),
  setText() {}, setElementText() {}, patchProp() {}, insert(node, parent) { parent.children?.push(node) },
  remove() {}, parentNode: () => null, nextSibling: () => null
})
it('dialog dismissal stays open when the reader rejects discard and closes after approval', async () => {
  const open = ref(true)
  let dismiss!: () => void
  const modal = { emits: ['update:open'], setup: (_: unknown, { emit, slots }: any) => { dismiss = () => emit('update:open', false); return () => h('div', slots.body?.()) } }
  const ClientDialog = clientComponent(Dialog, new URL('../../app/components/skills/SkillReaderDialog.vue', import.meta.url))
  const app = renderer.createApp({ setup: () => () => h(ClientDialog, { name: 'demo', open: open.value, 'onUpdate:open': value => { open.value = value } }) })
  app.provide(ssrContextKey, {})
  app.component('UModal', modal);app.mount({ children: [] })
  confirm.mockReturnValue(false);dismiss();await nextTick();expect(open.value).toBe(true)
  confirm.mockReturnValue(true);dismiss();await nextTick();expect(open.value).toBe(false)
  expect(confirm).toHaveBeenCalledTimes(2);app.unmount()
})
