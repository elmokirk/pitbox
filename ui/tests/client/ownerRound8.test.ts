import { afterEach, expect, it, vi } from 'vitest'
import { computed, createRenderer, createSSRApp, h, nextTick, ref, ssrContextKey, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import SkillScanBlock from '../../app/components/skills/SkillScanBlock.vue'
import ManageAgentsDialog from '../../app/components/skills/ManageAgentsDialog.vue'
import TagEditorDialog from '../../app/components/skills/TagEditorDialog.vue'
import AuditMatrix from '../../app/components/installations/AuditMatrix.vue'
import { clientComponent } from '../setup/clientComponent'

vi.mock('../../app/components/LoadingSkeleton.vue', () => ({ default: { render: () => h('div') } }))
vi.mock('../../app/components/LifecycleBadge.vue', () => ({ default: { props: ['lifecycle'], setup: (props: any) => () => h('span', props.lifecycle) } }))
vi.mock('../../app/components/actions/ActionPlanDialog.vue', () => ({ default: { render: () => h('div') } }))
vi.mock('../../app/composables/useActionPlan', () => ({ useActionPlan: () => ({ phase: ref('idle'), preview: vi.fn(), cancel: vi.fn() }) }))
const tagFields = new Map<string, any>()
vi.mock('../../app/components/skills/TagInput.vue', () => ({ default: {
  props: ['inputLabel', 'modelValue', 'vocabulary'],
  setup: (props: any, { emit }: any) => () => {
    tagFields.set(props.inputLabel, { props, update: (values: string[]) => emit('update:modelValue', values) })
    return h('input')
  }
} }))

afterEach(() => vi.unstubAllGlobals())

it('renders inline scan formatting and escapes untrusted HTML while keeping file:line', async () => {
  vi.stubGlobal('computed', computed)
  const app = createSSRApp(SkillScanBlock, { name: 'demo', scan: {
    summary: { high: 1, medium: 0, low: 0 },
    findings: [{ severity: 'high', rule: 'test', file: 'SKILL.md', line: 4, message: '**URL:** <img src=x onerror=alert(1)> *text* `code`' }]
  } })
  app.component('UBadge', { setup: (_: unknown, { slots }: any) => () => h('span', slots.default?.()) })
  const html = await renderToString(app)
  expect(html).toContain('<strong>URL:</strong> &lt;img src=x onerror=alert(1)&gt; <em>text</em> <code>code</code>')
  expect(html).toContain('SKILL.md:4')
  expect(html).not.toContain('<img')
})

const renderer = createRenderer<any, any>({
  createElement: () => ({ children: [] }), createText: () => ({}), createComment: () => ({}),
  setText() {}, setElementText() {}, patchProp() {}, insert(node, parent, anchor) {
    if (node.parent) node.parent.children = node.parent.children.filter((child: any) => child !== node)
    node.parent = parent
    const index = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
  },
  remove(node) { if (node.parent) node.parent.children = node.parent.children.filter((child: any) => child !== node) },
  parentNode: node => node.parent, nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null
})

it('shows every activation row, disables ignored Skills and previews only checked staged Skills', async () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useLazyFetch', () => ({ error: ref(null), data: ref(null) }))
  Object.assign(SkillScanBlock, { render: clientComponent(SkillScanBlock, new URL('../../app/components/skills/SkillScanBlock.vue', import.meta.url)).render })
  const fetch = vi.fn(async (url: string, options?: any) => url === '/api/manage-state' ? {
    install_targets: [], skills: [
      { name: 'one', registry: { lifecycle: 'inbox' } },
      { name: 'two', registry: { lifecycle: 'inbox' } },
      { name: 'active', registry: { lifecycle: 'active' } },
      { name: 'retired', registry: { lifecycle: 'deprecated' } }
    ]
  } : { intent: options.body.intent, plan_ref: 'test', plan: [], warnings: [] })
  vi.stubGlobal('$fetch', fetch)
  const checkboxes = new Map<string, any>()
  const buttons = new Map<string, any>()
  const Dialog = clientComponent(ManageAgentsDialog, new URL('../../app/components/skills/ManageAgentsDialog.vue', import.meta.url))
  const app = renderer.createApp(Dialog, { open: true, activateOnly: true, names: ['one', 'two', 'active', 'retired', 'missing'] })
  app.provide(ssrContextKey, {})
  app.component('UModal', { setup: (_: unknown, { slots }: any) => () => h('div', [slots.body?.(), slots.footer?.()]) })
  app.component('UCheckbox', { setup: (_: unknown, { attrs }: any) => () => { checkboxes.set(attrs['aria-label'], attrs); return h('input') } })
  app.component('UButton', { setup: (_: unknown, { attrs }: any) => () => { buttons.set(attrs.label, attrs); return h('button') } })
  for (const name of ['UTooltip', 'UBadge', 'UAlert', 'NuxtLink']) app.component(name, { setup: (_: unknown, { slots }: any) => () => h('span', slots.default?.()) })
  app.mount({ children: [] })
  try {
    await nextTick(); await nextTick()
    expect(checkboxes.size).toBe(5)
    expect(checkboxes.get('Activate one')['model-value']).toBe(true)
    for (const name of ['active', 'retired', 'missing']) expect(checkboxes.get(`Activate ${name}`).disabled).toBe(true)
    checkboxes.get('Activate one')['onUpdate:modelValue'](false)
    checkboxes.get('Activate two')['onUpdate:modelValue'](false)
    await nextTick()
    expect(buttons.get('Review changes').disabled).toBe(true)
    checkboxes.get('Activate two')['onUpdate:modelValue'](true)
    await nextTick()
    expect(buttons.get('Review changes').disabled).toBe(false)
    await buttons.get('Review changes').onClick()
    expect(fetch.mock.calls.filter(([url]) => url === '/api/actions/preview').map(([, options]) => options.body.intent)).toEqual([{ kind: 'activate', name: 'two' }])
  } finally { app.unmount() }
})

it.each([[false, false], [true, false], [false, true]])('keeps Manage busy through verification (refresh failure=%s, mixed=%s)', async (failure, mixed) => {
  vi.stubGlobal('computed', computed)
  const auditError = ref<any>(null)
  vi.stubGlobal('useLazyFetch', (url: string) => ({ error: url === '/api/harness-audit' ? auditError : ref(null), data: ref({ stale: false }) }))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let entered!: () => void
  const refreshing = new Promise<void>(resolve => { entered = resolve })
  vi.stubGlobal('refreshNuxtData', async () => { entered(); await gate; if (failure) auditError.value = new Error('Read failed') })
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  const fetch = vi.fn(async (url: string, options?: any) => url === '/api/manage-state' ? {
    install_targets: [], skills: [{ name: 'one', registry: { lifecycle: 'inbox' } }]
  } : url === '/api/actions/preview' ? { intent: options.body.intent, plan_ref: 'test', plan: [], warnings: [] } : {
    actions: [{}], errors: [],
    warnings: mixed ? ['one', 'other', 'one'].map(skill => ({ type: 'scan-missing', skill, message: `${skill}: never scanned, run pitbox scan ${skill} before sync.` })) : [],
    data: { items: [
      { skill: 'one', status: 'succeeded' },
      ...(mixed ? [{ skill: 'other', status: 'failed' }, { skill: 'clean', status: 'succeeded' }] : [])
    ] }
  })
  vi.stubGlobal('$fetch', fetch)
  const buttons = new Map<string, any>()
  let description: unknown
  const badges = new Map<string, unknown>()
  const Dialog = clientComponent(ManageAgentsDialog, new URL('../../app/components/skills/ManageAgentsDialog.vue', import.meta.url))
  const app = renderer.createApp(Dialog, { open: true, activateOnly: true, names: ['one'] })
  app.provide(ssrContextKey, {})
  app.component('UModal', { setup: (_: unknown, { attrs, slots }: any) => () => {
    description = attrs.description
    return h('div', [slots.body?.(), slots.footer?.()])
  } })
  app.component('UBadge', { setup: (_: unknown, { attrs, slots }: any) => () => {
    const children = slots.default?.()
    badges.set(children?.[0]?.children, attrs.color)
    return h('span', children)
  } })
  app.component('UButton', { setup: (_: unknown, { attrs }: any) => () => { buttons.set(attrs.label, attrs); return h('button') } })
  for (const name of ['UCheckbox', 'UTooltip', 'UAlert', 'NuxtLink']) app.component(name, { setup: (_: unknown, { slots }: any) => () => h('span', slots.default?.()) })
  app.mount({ children: [] })
  let confirmed: Promise<void> | undefined
  try {
    await nextTick(); await nextTick()
    await buttons.get('Review changes').onClick()
    await nextTick()
    confirmed = buttons.get('Confirm').onClick()
    await refreshing; await nextTick()
    expect(buttons.get('Close').disabled).toBe(true)
    expect(add.mock.calls.some(([toast]) => toast.title === 'Installations verified')).toBe(false)
    badges.clear()
    release(); await confirmed; await nextTick()
    expect(buttons.get('Close').disabled).toBe(false)
    expect(fetch.mock.calls.filter(([url]) => url === '/api/actions/execute')).toHaveLength(1)
    expect(add.mock.calls.some(([toast]) => toast.title === 'Installations verified')).toBe(!failure && !mixed)
    expect(description || '').not.toMatch(/choose|confirm|path/i)
    if (mixed) {
      expect(badges.get('Some Skills were activated. 1 needs attention.')).toBe('warning')
      expect(badges.has('Installations verified')).toBe(false)
    }
    if (failure) {
      expect(add.mock.calls.some(([toast]) => toast.description.includes('Read failed'))).toBe(true)
      expect(buttons.get('Refresh installed copies').disabled).toBe(false)
      vi.stubGlobal('refreshNuxtData', async () => { auditError.value = null })
      await buttons.get('Refresh installed copies').onClick()
      expect(add.mock.calls.some(([toast]) => toast.title === 'Installations verified')).toBe(true)
      expect(fetch.mock.calls.filter(([url]) => url === '/api/actions/execute')).toHaveLength(1)
    }
  } finally { release(); await confirmed; app.unmount() }
})

it('shares unsaved tags between dialog rows and add-all, then discards them on Cancel', async () => {
  for (const [name, value] of Object.entries({ computed, ref, watch })) vi.stubGlobal(name, value)
  const fetch = vi.fn()
  vi.stubGlobal('$fetch', fetch)
  vi.stubGlobal('useLazyFetch', () => ({ data: ref({ skills: [{ name: 'one', labels: [] }, { name: 'two', labels: [] }], tag_vocabulary: [{ label: 'Design', count: 2 }] }) }))
  const open = ref(true)
  const Dialog = clientComponent(TagEditorDialog, new URL('../../app/components/skills/TagEditorDialog.vue', import.meta.url))
  const app = renderer.createApp({ setup: () => () => h(Dialog, { names: ['one', 'two'], open: open.value, 'onUpdate:open': (value: boolean) => { open.value = value } }) })
  let cancel: (() => void) | undefined
  app.provide(ssrContextKey, {})
  app.component('UModal', { setup: (_: unknown, { slots }: any) => () => h('div', [slots.body?.(), slots.footer?.()]) })
  app.component('UFormField', { setup: (_: unknown, { slots }: any) => () => h('div', slots.default?.()) })
  app.component('UButton', { setup: (_: unknown, { attrs }: any) => () => { if (attrs.label === 'Cancel') cancel = attrs.onClick; return h('button') } })
  app.mount({ children: [] })
  try {
    tagFields.get('Tags of one').update(['Novel'])
    await nextTick()
    expect(tagFields.get('Tags of two').props.vocabulary).toContainEqual({ label: 'Novel', count: 0 })
    tagFields.get('Tags to add to all selected Skills').update(['REVIEW', 'review'])
    await nextTick()
    expect(tagFields.get('Tags of two').props.vocabulary).toEqual([{ label: 'Design', count: 2 }, { label: 'Novel', count: 0 }, { label: 'REVIEW', count: 0 }])
    tagFields.get('Tags of one').update([])
    await nextTick()
    expect(tagFields.get('Tags of two').props.vocabulary.map((tag: any) => tag.label)).not.toContain('Novel')
    cancel!()
    await nextTick()
    open.value = true
    await nextTick()
    expect(tagFields.get('Tags of one').props.vocabulary).toEqual([{ label: 'Design', count: 2 }])
    expect(tagFields.get('Tags to add to all selected Skills').props.modelValue).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  } finally { app.unmount() }
})

it('keeps the small muted matrix info button outside the sorting button with its accessible tooltip', async () => {
  vi.stubGlobal('useLazyFetch', () => ({ data: ref(null) }))
  vi.stubGlobal('computed', computed); vi.stubGlobal('ref', ref)
  const app = createSSRApp(AuditMatrix, { rows: [], harnesses: ['agents'], groups: [{ id: 'agents', destination: '/example/skills' }] })
  app.component('UButton', { props: ['icon', 'ui'], setup: (props: any, { attrs }: any) => () => h('button', attrs, h('span', { class: props.ui?.leadingIcon }, props.icon)) })
  app.component('UTooltip', { props: ['text'], setup: (props: any, { slots }: any) => () => h('span', { title: props.text }, slots.default?.()) })
  app.component('UIcon', { render: () => h('span') })
  const html = await renderToString(app)
  expect(html).toContain('inline-flex items-center gap-1 align-middle')
  expect(html).toContain('size-3.5')
  expect(html).toContain('class="text-muted"')
  expect(html).toContain('aria-label="General agents folder information"')
  expect(html).toContain('title="/example/skills"')
  expect(html).toMatch(/<\/button>\s*<span title=/)
})
