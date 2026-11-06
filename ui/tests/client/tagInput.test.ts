import { afterEach, expect, it, vi } from 'vitest'
import { computed, createRenderer, h, nextTick, ref, ssrContextKey } from 'vue'
import TagInput from '../../app/components/skills/TagInput.vue'
import { clientComponent } from '../setup/clientComponent'

afterEach(() => vi.unstubAllGlobals())
const renderer = createRenderer<any, any>({
  createElement: () => ({ children: [] }), createText: () => ({}), createComment: () => ({}),
  setText() {}, setElementText() {}, patchProp() {}, insert(node, parent) { node.parent = parent; parent.children?.push(node) },
  remove(node) { if (node.parent) node.parent.children = node.parent.children.filter((child: any) => child !== node) },
  parentNode: node => node.parent, nextSibling: () => null
})

it('renders a virtualized 2,000-tag menu and handles selection, creation and invalid input', async () => {
  vi.stubGlobal('ref', ref); vi.stubGlobal('computed', computed)
  const model = ref<string[]>([])
  const vocabulary = Array.from({ length: 2000 }, (_, i) => ({ label: `tag-${i}`, count: 1 }))
  let menu: any
  const Menu = { setup: (_: unknown, { attrs }: any) => () => { menu = attrs; return h('input') } }
  const Input = clientComponent(TagInput, new URL('../../app/components/skills/TagInput.vue', import.meta.url))
  const app = renderer.createApp({ setup: () => () => h(Input, { vocabulary, modelValue: model.value, inputLabel: 'Tags of example', 'onUpdate:modelValue': (value: string[]) => { model.value = value } }) })
  app.provide(ssrContextKey, {}); app.component('UInputMenu', Menu); app.mount({ children: [] })
  try {
    expect(menu.items).toHaveLength(2000)
    expect(menu.multiple).toBe(''); expect(menu['create-item']).toBe(''); expect(menu.virtualize).toBe('')
    expect(menu['open-on-click']).toBe(''); expect(menu['open-on-focus']).toBe('')
    expect(menu['aria-label']).toBe('Tags of example')
    menu['onUpdate:modelValue'](['TAG-1999']); await nextTick()
    expect(model.value).toEqual(['tag-1999'])
    menu.onCreate('cafe\u0301'); await nextTick()
    expect(model.value).toEqual(['tag-1999', 'café'])
    menu.onCreate('CAFÉ'); await nextTick()
    expect(model.value).toEqual(['tag-1999', 'café'])
    menu.onCreate('a,b'); await nextTick()
    expect(model.value).toEqual(['tag-1999', 'café'])
    expect(menu['aria-invalid']).toBe(true)
  } finally { app.unmount() }
})
