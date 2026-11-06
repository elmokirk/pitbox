import { afterEach, expect, it, vi } from 'vitest'
import { createRenderer, h, nextTick, shallowRef, ssrContextKey } from 'vue'
import Editor from '../../app/components/skills/SkillTextEditor.vue'
import { clientComponent } from '../setup/clientComponent'

vi.mock('../../app/components/actions/ActionPlanDialog.vue', () => ({ default: { props: ['action'], setup: (props: any) => { review.action = props.action; return () => null } } }))
const { markdown, review } = vi.hoisted(() => ({ markdown: vi.fn(), review: { action: null as any } }))
vi.mock('../../app/components/skills/SkillMarkdown.vue', () => ({ default: { props: ['source'], setup: (props: any) => { markdown(props.source); return () => h('div') } } }))
afterEach(() => vi.unstubAllGlobals())
const renderer = createRenderer<any, any>({
  createElement: () => ({ children: [] }), createText: () => ({}), createComment: () => ({}),
  setText() {}, setElementText() {}, patchProp() {},
  insert(node, parent, anchor) {
    if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
    node.parent = parent
    const index = anchor ? parent.children.indexOf(anchor) : -1
    if (index < 0) parent.children.push(node)
    else parent.children.splice(index, 0, node)
  },
  remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = null },
  parentNode: node => node.parent,
  nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null
})
it('text editing marks dirty, previews Markdown and sends the selected file or Description for review', async () => {
  vi.stubGlobal('shallowRef', shallowRef)
  const fetch = vi.fn().mockImplementation((_url, options) => Promise.resolve({ intent: options.body.intent, plan: [], warnings: [], plan_ref: 'a'.repeat(64) }))
  vi.stubGlobal('$fetch', fetch)
  const component = clientComponent(Editor, new URL('../../app/components/skills/SkillTextEditor.vue', import.meta.url))
  for (const descriptionOnly of [false, true]) {
    const clicks: Record<string, () => void> = {}
    let type!: (text: string) => void
    const dirty = vi.fn(), app = renderer.createApp(component, { name: 'demo', file: 'references/guide.md', content: 'Original', descriptionOnly, onDirty: dirty })
    app.provide(ssrContextKey, {})
    app.component('UButton', { props: ['label'], setup: (props: any, { attrs }: any) => () => { clicks[props.label] = attrs.onClick; return h('button') } })
    app.component('UTextarea', { emits: ['update:modelValue'], setup: (_: unknown, { emit }: any) => { type = text => emit('update:modelValue', text); return () => h('textarea') } })
    app.mount({ children: [] });type('# Changed');await nextTick()
    expect(dirty).toHaveBeenLastCalledWith(true)
    clicks.Preview!();await nextTick();expect(clicks.Text).toBeTypeOf('function');expect(markdown).toHaveBeenLastCalledWith('# Changed')
    clicks['Review save']!();await nextTick()
    expect(fetch.mock.calls.at(-1)![1].body.intent).toEqual(descriptionOnly
      ? { kind: 'editDescription', name: 'demo', description: '# Changed' }
      : { kind: 'edit', name: 'demo', file: 'references/guide.md', content: '# Changed' })
    const reviewed = fetch.mock.calls.at(-1)![1].body.intent
    review.action.cancel()
    await nextTick()
    clicks['Review save']!()
    await nextTick()
    expect(fetch.mock.calls.at(-1)![1].body.intent).toEqual(reviewed)
    expect(dirty).toHaveBeenLastCalledWith(true)
    app.unmount()
  }
})
