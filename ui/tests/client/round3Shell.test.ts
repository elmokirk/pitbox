import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { computed, createRenderer, createSSRApp, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import SourceIntake from '../../app/components/inbox/SourceIntake.vue'
import SkillScanBlock from '../../app/components/skills/SkillScanBlock.vue'
import { useSidebarState } from '../../app/composables/useSidebarState'
import { severityColor } from '../../app/utils/severity'

const source = (file: string) => readFileSync(new URL(`../../app/${file}`, import.meta.url), 'utf8')
const renderer = () => createRenderer<any, any>({
  createElement: (tag: string) => ({ tag }), insert() {}, remove() {}, createText: () => ({}), createComment: () => ({}),
  setText() {}, setElementText() {}, parentNode: () => null, nextSibling: () => null,
  patchProp(node: any, key: string, _old: unknown, value: unknown) { node[key] = value }
})
afterEach(() => vi.unstubAllGlobals())

it('centres a 1920px shell and gives main its full width at all requested sizes', () => {
  const css = source('assets/css/sidebar.css'), main = source('assets/css/main.css')
  expect(css).toMatch(/\.sb-shell\s*\{[^}]*max-width: 1920px/)
  expect(css).toMatch(/\.sb-shell\s*\{[^}]*margin-inline: auto/)
  expect(main).not.toContain('1600px')
  expect(main).toMatch(/\.sb-page-container\s*\{[^}]*width: 100%/)
})

it('collapses below 1280, toggles at any size and remembers the manual choice', () => {
  const storage = new Map<string, string>()
  let resize = () => {}
  const media = { matches: true, addEventListener: vi.fn((_: string, cb: () => void) => { resize = cb }), removeEventListener: vi.fn() }
  vi.stubGlobal('window', { matchMedia: vi.fn(() => media), localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) } })
  let state!: ReturnType<typeof useSidebarState>
  const mount = () => { const app = renderer().createApp({ setup() { state = useSidebarState(); return () => h('div') } }); app.mount({}); return app }
  let app = mount()
  expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 1279px)')
  expect(state.collapsed.value).toBe(true)
  media.matches = false; resize()
  expect(state.collapsed.value).toBe(false)
  state.toggle()
  expect(state.collapsed.value).toBe(true)
  app.unmount(); app = mount()
  expect(state.collapsed.value).toBe(true)
  state.toggle()
  expect(state.collapsed.value).toBe(false)
  media.matches = true; resize()
  expect(state.collapsed.value).toBe(false)
  app.unmount(); app = mount()
  expect(state.collapsed.value).toBe(false)
  state.toggle()
  expect(state.collapsed.value).toBe(true)
  app.unmount()
  expect(media.removeEventListener).toHaveBeenCalled()
  const layout = source('layouts/default.vue')
  expect(layout).toContain('Guide and legend')
  expect(layout).not.toContain('What the statuses mean')
  expect(layout).toContain('UTooltip')
  expect(layout).toContain(':aria-expanded="!collapsed"')
})

it('themes select and dropdown affordances centrally', async () => {
  vi.stubGlobal('defineAppConfig', (config: unknown) => config)
  const { default: config } = await import('../../app/app.config')
  expect(config.ui.icons.chevronDown).toBe('i-lucide-chevrons-up-down')
  for (const theme of [config.ui.select, config.ui.selectMenu]) {
    expect(theme.slots.base).toContain('data-[state=open]')
    expect(theme.slots.trailingIcon).toContain('text-primary')
  }
  expect(config.ui.button.slots.base).toContain('data-[state=open]')
  expect(source('components/skills/ActionMenu.vue')).not.toContain('i-lucide-chevron-down')
})

it('uploads before opening the import preview and keeps failures retryable', async () => {
  for (const [key, value] of Object.entries({ ref, shallowRef, computed, watch })) vi.stubGlobal(key, value)
  let upload!: () => Promise<void>, selectFile!: (file: File) => void
  const events: string[] = [], ingest = vi.fn(() => events.push('preview'))
  const toast = { add: vi.fn() }
  vi.stubGlobal('useToast', () => toast)
  let rejection: unknown
  let empty = false
  vi.stubGlobal('$fetch', vi.fn(async (_url: string, options: { body: FormData }) => {
    expect(options.body.get('file')).toBeInstanceOf(File)
    events.push('upload')
    if (rejection) throw rejection
    return { staged: empty ? [] : ['demo.skill'] }
  }))
  const app = createSSRApp(SourceIntake, { raw: [], candidates: [], busy: false, onIngest: ingest })
  app.component('UTabs', { setup: (_: unknown, { slots }: any) => () => h('div', slots.source()) })
  app.component('UFormField', { setup: (_: unknown, { slots }: any) => () => h('div', slots.default()) })
  app.component('UFileUpload', { props: ['modelValue'], emits: ['update:modelValue'], setup: (_: unknown, { emit }: any) => {
    selectFile = file => emit('update:modelValue', file)
    return () => h('div')
  } })
  for (const name of ['UInput', 'UTooltip', 'NuxtLink']) app.component(name, { setup: (_: unknown, { slots }: any) => () => h('div', slots.default?.()) })
  app.component('UButton', { props: ['label', 'color'], setup(p: any, { attrs }: any) {
    if (p.label === 'Upload and review') { upload = attrs.onClick; expect(p.color).toBe('primary') }
    return () => h('button', p.label)
  } })
  app.component('UIcon', { render: () => h('span') })
  await renderToString(app)
  try {
    expect(upload).toBeTypeOf('function')
    selectFile(new File(['zip'], 'demo.skill'))
    await upload()
    expect(events).toEqual(['upload', 'preview'])
    expect(ingest).toHaveBeenCalledWith({ source: 'ingest/raw/demo.skill' })
    rejection = { statusCode: 409, data: { data: { code: 'duplicate-upload', source: 'other.zip', message: 'other.zip is already uploaded.', hint: 'Open Uploaded files to review it, or rename your upload.' } } }
    selectFile(new File(['zip'], 'other.zip'))
    await upload()
    expect(ingest).toHaveBeenCalledTimes(1)
    expect(toast.add).toHaveBeenLastCalledWith({ title: 'Upload file', color: 'error', description: 'other.zip is already uploaded. Open Uploaded files to review it, or rename your upload. (duplicate-upload)' })
    rejection = new Error('Upload failed'); await upload()
    expect(ingest).toHaveBeenCalledTimes(1)
    rejection = undefined; empty = true; await upload()
    expect(ingest).toHaveBeenCalledTimes(1)
    empty = false; await upload()
    expect(ingest).toHaveBeenCalledTimes(2)
  } finally { /* No browser or server was started. */ }
})

it('maps every severity and renders coloured summary and finding badges', async () => {
  for (const [level, color] of Object.entries({ low: 'info', medium: 'warning', warning: 'warning', high: 'error', critical: 'error' })) expect(severityColor(level)).toBe(color)
  vi.stubGlobal('computed', computed)
  const colors: string[] = []
  const app = createSSRApp(SkillScanBlock, { name: 'demo', scan: { summary: { high: 1, medium: 1, low: 1 }, findings: ['high', 'medium', 'low'].map(severity => ({ severity, rule: 'example', file: 'SKILL.md', line: 1, message: 'Review this' })) } })
  app.component('UBadge', { props: ['color'], setup(p: any, { slots }: any) { colors.push(p.color); return () => h('span', slots.default()) } })
  await renderToString(app)
  expect(colors).toEqual(['error', 'warning', 'info', 'error'])
  const review = source('components/actions/ActionPlanDialog.vue')
  expect(review).toContain('reviewScans')
  expect(review).toContain('severityColor')
})
