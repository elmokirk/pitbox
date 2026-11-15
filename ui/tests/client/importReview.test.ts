import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, createRenderer, h, nextTick, ref, shallowRef, ssrContextKey, watch } from 'vue'
import { useActionPlan } from '../../app/composables/useActionPlan'
import SourceIntake from '../../app/components/inbox/SourceIntake.vue'
import { importSelection } from '../../app/utils/importSelection'
import { MAX_UPLOAD } from '../../shared/constants'
import ActionPlanDialog from '../../app/components/actions/ActionPlanDialog.vue'
import { clientComponent } from '../setup/clientComponent'

vi.mock('../../app/components/inbox/ImportOptions.vue', async original => {
  const module = await original<any>()
  const { clientComponent } = await import('../setup/clientComponent')
  return { default: clientComponent(module.default, new URL('../../app/components/inbox/ImportOptions.vue', import.meta.url)) }
})
vi.mock('../../app/components/inbox/ImportReview.vue', async original => {
  const module = await original<any>()
  const { clientComponent } = await import('../setup/clientComponent')
  return { default: clientComponent(module.default, new URL('../../app/components/inbox/ImportReview.vue', import.meta.url)) }
})

const renderer = createRenderer<any, any>({
  createElement: (tag: string) => ({ tag, children: [], props: {} }), createText: (text: string) => ({ text }), createComment: () => ({}),
  setText(node, text) { node.text = text }, setElementText(node, text) { node.text = text }, patchProp(node, key, _old, value) { node.props[key] = value },
  insert(node, parent, anchor) {
    if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
    node.parent = parent
    const index = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
  },
  remove(node) { if (node?.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
  parentNode: node => node.parent, nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null
})
const intent = { kind: 'ingest', source: 'https://github.com/example/source', skill: 'upstream-tool', rename: 'team-upstream-tool' } as const
const conflicts = { unit_count: 1, name_count: 1, items: [{ unit_name: 'new-library', name: 'existing-tool', role: 'member', existing_name: 'existing-tool' }], omitted: 0 }
const settle = async () => { for (let i = 0; i < 6; i++) await nextTick() }
beforeEach(() => {
  for (const [key, value] of Object.entries({ ref, computed, shallowRef, watch })) vi.stubGlobal(key, value)
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} })
})
afterEach(() => vi.unstubAllGlobals())
function mount(component: any, file: string, props: any) {
  const root: any = { children: [] }, inputs: any[] = [], buttons: any[] = [], uploads: any[] = []
  const app = renderer.createApp(clientComponent(component, new URL(file, import.meta.url)), props)
  app.provide(ssrContextKey, {})
  app.component('UInput', { inheritAttrs: false, props: ['modelValue'], emits: ['update:modelValue'], setup: (props: any, { attrs, emit }: any) => { const input = { get label() { return attrs['aria-label'] }, type: (value: string) => emit('update:modelValue', value) };inputs.push(input);return () => h('input', { value: props.modelValue }) } })
  app.component('UButton', { props: ['label', 'disabled'], setup: (props: any, { attrs }: any) => { buttons.push({ get label() { return props.label }, click: () => { if (!props.disabled) attrs.onClick?.({ preventDefault() {} }) } });return () => h('button', { disabled: props.disabled }, props.label) } })
  app.component('UTabs', { setup: (_: unknown, { slots }: any) => () => h('div', slots.source?.()) })
  app.component('UFileUpload', { props: ['modelValue', 'accept', 'multiple', 'dropzone', 'description', 'layout', 'position'], setup: (props: any, { emit, slots }: any) => {
    uploads.push({ props, select: (file: File) => emit('update:modelValue', file), reject: () => emit('reject', []) })
    return () => h('div', [props.description, props.modelValue && slots['file-name']?.({ file: props.modelValue })])
  } })
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots }: any) => () => h('a', { href: p.to }, slots.default?.()) })
  for (const name of ['UFormField', 'UBadge', 'UAlert', 'UIcon', 'UModal', 'UTooltip']) app.component(name, { props: ['title', 'description', 'text', 'error'], setup: (p: any, { slots }: any) => () => h('div', { 'data-tooltip': p.text }, [p.title, p.description, p.text, p.error, slots.label?.(), slots.default?.(), slots.body?.(), slots.footer?.()]) })
  app.mount(root)
  const nodes = (node: any): any[] => [node, ...(node.children || []).flatMap(nodes)]
  return { app, root, inputs, buttons, uploads, nodes: () => nodes(root), text: () => nodes(root).map(node => node.text || '').join(' ') }
}

it('starts Advanced closed, opens for values/errors and explains the optional stacked fields', async () => {
  const ui = mount(SourceIntake, '../../app/components/inbox/SourceIntake.vue', { raw: [], candidates: [], busy: false })
  expect(ui.nodes().find(node => node.tag === 'details')?.props.open).toBe(false)
  expect(ui.text()).toContain('Advanced')
  expect(ui.text()).toContain('Optional full workspace name')
  ui.inputs.find(input => input.label === 'Target name')!.type('Bad--name');await settle()
  expect(ui.nodes().find(node => node.tag === 'details')?.props.open).toBe(true)
  expect(ui.text()).toContain('up to 128 characters')
  ui.app.unmount()
})

it('shows the selected archive name in the built-in inside list with a full-name tooltip', async () => {
  const ui = mount(SourceIntake, '../../app/components/inbox/SourceIntake.vue', { raw: [], candidates: [], busy: false })
  const name = 'a-very-long-archive-name-'.repeat(8) + '.skill'
  ui.uploads[0].select(new File([new Uint8Array(2048)], name));await settle()
  expect(ui.uploads[0].props).toMatchObject({ layout: 'list', position: 'inside' })
  expect(ui.text()).toContain(name)
  expect(ui.nodes().some(node => node.props?.class?.includes('truncate') && node.text === name)).toBe(true)
  expect(ui.nodes().some(node => node.props?.['data-tooltip'] === name)).toBe(true)
  // FileUpload supplies the size and removal control; only its name slot is customized.
  expect(ui.text()).not.toContain('fakepath')
  ui.uploads[0].select(null as any);await settle()
  expect(ui.text()).not.toContain(name)
  ui.app.unmount()
})

it.each(['Bad', 'bad--name', '-bad', 'bad-', 'a'.repeat(129), 'bad/name', 'name\n'])('rejects invalid target name %j before import', name => {
  expect(() => importSelection('ingest/raw/demo.zip', '', name)).toThrow('up to 128 characters')
})
it('accepts the CLI name boundary', () => {
  expect(importSelection('source', '', 'a'.repeat(128)).rename).toHaveLength(128)
  expect(importSelection('source', '', 'team-42').rename).toBe('team-42')
})

it('validates a single drop before upload and preserves import options in upload review', async () => {
  const fetch = vi.fn().mockResolvedValue({ staged: ['demo.skill'] });vi.stubGlobal('$fetch', fetch)
  const ingest = vi.fn()
  const ui = mount(SourceIntake, '../../app/components/inbox/SourceIntake.vue', { raw: [], candidates: [], busy: false, onIngest: ingest })
  expect(ui.uploads[0]?.props).toMatchObject({ accept: '.zip,.skill', multiple: false, dropzone: true })
  expect(ui.text()).toContain('10 MiB')
  for (const file of [new File(['x'], 'wrong.txt'), new File([new Uint8Array(MAX_UPLOAD + 1)], 'large.zip')]) {
    ui.uploads[0].select(file);await settle()
    ui.buttons.find(button => button.label === 'Upload and review')!.click();await settle()
    expect(fetch).not.toHaveBeenCalled()
    expect(ui.text()).toMatch(/ZIP or \.skill|10 MiB/)
  }
  ui.uploads[0].reject();await settle();expect(ui.text()).toContain('ZIP or .skill')
  ui.uploads[0].select(new File(['archive'], 'demo.skill'));await settle()
  ui.inputs.find(input => input.label === 'Skill to import')!.type(intent.skill)
  ui.inputs.find(input => input.label === 'Target name')!.type('Bad--name');await settle()
  ui.buttons.find(button => button.label === 'Upload and review')!.click();await settle()
  expect(fetch).not.toHaveBeenCalled()
  ui.inputs.find(input => input.label === 'Target name')!.type(intent.rename);await settle()
  ui.buttons.find(button => button.label === 'Upload and review')!.click();await settle()
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/ingest/upload', expect.objectContaining({ method: 'POST', body: expect.any(FormData) }))
  expect(ingest).toHaveBeenCalledExactlyOnceWith({ source: 'ingest/raw/demo.skill', skill: intent.skill, rename: intent.rename })
  expect(ui.uploads[0].props.modelValue).toBeNull()
  ui.app.unmount()
})
it('submits explicit selection and full target name from the actual intake form', async () => {
  const ingest = vi.fn()
  const ui = mount(SourceIntake, '../../app/components/inbox/SourceIntake.vue', { raw: [], candidates: [], busy: false, onIngest: ingest })
  ui.inputs[0].type(intent.source);await settle()
  ui.inputs.find(input => input.label === 'Skill to import')!.type(intent.skill)
  ui.inputs.find(input => input.label === 'Target name')!.type(intent.rename);await settle()
  ui.nodes().find(node => node.tag === 'form').props.onSubmit({ preventDefault() {} })
  expect(ingest).toHaveBeenCalledExactlyOnceWith({ source: intent.source, skill: intent.skill, rename: intent.rename })
  ui.app.unmount()
})
it.each(['https://github.com/example/source', 'ingest/raw/demo.skill'])('shows concrete workspace conflicts and re-previews %s without mutation', async source => {
  const fetch = vi.fn().mockRejectedValueOnce({ data: { statusCode: 422, data: { errors: [{ message: 'workspace name conflicts' }], conflicts } } })
    .mockImplementation((_url, options) => Promise.resolve({ intent: options.body.intent, plan: [{ name: options.body.intent.rename }], warnings: [], plan_ref: 'b'.repeat(64) }))
  vi.stubGlobal('$fetch', fetch)
  const selected = { ...intent, source }
  const action = useActionPlan();await action.preview(selected)
  const ui = mount(ActionPlanDialog, '../../app/components/actions/ActionPlanDialog.vue', { action })
  expect(ui.nodes().find(node => node.tag === 'a')?.props.href).toBe('/skills/existing-tool')
  expect(ui.text()).toContain('existing-tool')
  expect(ui.text()).toContain('Renaming the root does not rename members')
  ui.inputs.find(input => input.label === 'Target name')!.type('another-tool');await settle()
  expect(action.plan.value).toBeNull()
  ui.nodes().find(node => node.tag === 'form').props.onSubmit({ preventDefault() {} });await settle()
  expect(fetch.mock.calls[1][1].body.intent).toEqual({ ...selected, rename: 'another-tool' })
  expect(fetch.mock.calls.every(call => call[0] === '/api/actions/preview')).toBe(true)
  expect(action.plan.value?.intent).toEqual({ ...selected, rename: 'another-tool' })
  ui.app.unmount()
})
it('invalidates changed and cancelled previews, including late responses, and binds a copied intent', async () => {
  let resolve!: (value: unknown) => void
  const fetch = vi.fn<(url: string, options: any) => Promise<unknown>>(() => new Promise(r => { resolve = r }));vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan(), original = { ...intent }
  const pending = action.preview(original);original.rename = 'changed-outside' as any
  expect(fetch.mock.calls[0][1].body.intent.rename).toBe(intent.rename)
  action.reviseImport({ ...intent, rename: 'other-tool' });await action.execute()
  resolve({ intent, plan: [], warnings: [], plan_ref: 'a'.repeat(64) });await pending
  expect(action.plan.value).toBeNull();expect(fetch).toHaveBeenCalledTimes(1)
  const cancelled = action.preview(intent);action.cancel()
  resolve({ intent, plan: [], warnings: [], plan_ref: 'b'.repeat(64) });await cancelled
  expect(action.phase.value).toBe('idle');expect(action.plan.value).toBeNull()
})
it('removes the actual confirm button when the reviewed target name changes', async () => {
  const fetch = vi.fn().mockResolvedValue({ intent, plan: [{ name: intent.rename }], warnings: [], plan_ref: 'a'.repeat(64) })
  vi.stubGlobal('$fetch', fetch)
  const action = useActionPlan();await action.preview(intent)
  const ui = mount(ActionPlanDialog, '../../app/components/actions/ActionPlanDialog.vue', { action })
  expect(ui.text()).toContain('Confirm changes')
  ui.inputs.find(input => input.label === 'Target name')!.type('different-tool');await settle()
  expect(ui.text()).not.toContain('Confirm changes')
  expect(ui.text()).toContain('Review import')
  await action.execute();expect(fetch).toHaveBeenCalledTimes(1)
  ui.app.unmount()
})
