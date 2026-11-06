import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref } from 'vue'
import { renderToString } from '@vue/server-renderer'
import RequestQueue from '../../app/components/inbox/RequestQueue.vue'

afterEach(() => vi.unstubAllGlobals())
async function render(targets?: string[]) {
  const request = { id: 'req-test', skill: 'your-skill', action: 'unsync', targets }
  let first = true
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', (value: unknown) => {
    if (first) { first = false; return ref(request) }
    return ref(value)
  })
  const app = createSSRApp(RequestQueue, { pending: [request], busy: false })
  for (const name of ['UModal', 'UAlert', 'UTooltip']) app.component(name, {
    setup: (_: unknown, { slots }: any) => () => h('div', [slots.default?.(), slots.body?.(), slots.footer?.()])
  })
  app.component('UButton', { props: ['label', 'disabled'], setup: (props: any) => () => h('button', { disabled: props.disabled }, props.label) })
  app.component('UIcon', { props: ['name'], setup: (props: any) => () => h('i', { 'data-icon': props.name }) })
  return renderToString(app)
}
it('shows every removal target with its brand and offers a separate approval review', async () => {
  const html = await render(['pi', 'opencode'])
  expect(html).toContain('aria-label="Pi"')
  expect(html).toContain('aria-label="OpenCode"')
  expect(html).toContain('Review approval')
  expect(html).not.toContain('General agents')
})
it('explains an old unscoped removal, offers rejection and hides approval', async () => {
  const html = await render()
  expect(html).toContain('Ask the agent to re-request with targets')
  expect(html).toContain('Reject request')
  expect(html).not.toContain('Review approval')
})

it('shows exactly one separate follow-up button for each approved actionable request', async () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  const requests = ['activate', 'sync', 'unsync', 'propose'].map(action => ({ id: 'req-' + action, skill: 'your-skill', action, status: 'approved', targets: ['pi', 'claude-code'] }))
  const selected: unknown[] = []
  const clicks: Array<() => void> = []
  const app = createSSRApp(RequestQueue, { pending: [], approved: requests, busy: false, onFollowUp: (intent: unknown) => selected.push(intent) })
  app.component('UButton', { props: ['label'], setup: (props: any, { attrs }: any) => { if (attrs.onClick) clicks.push(attrs.onClick); return () => h('button', props.label) } })
  app.component('UModal', { setup: () => () => null })
  app.component('UIcon', { setup: () => () => h('i') })
  const html = await renderToString(app)
  expect(html).toContain('Approved, waiting for you')
  expect(html.match(/Review activation/g)).toHaveLength(1)
  expect(html.match(/Review installation/g)).toHaveLength(1)
  expect(html.match(/Review removal/g)).toHaveLength(1)
  expect(selected).toEqual([])
  clicks[2]!()
  expect(selected).toEqual([{ kind: 'manageRemove', names: ['your-skill'], targets: ['pi', 'claude-code'] }])
})

it('forwards the optional bounded denial reason from the review field', async () => {
  const request = { id: 'req-deny', skill: 'your-skill', action: 'sync', targets: ['pi'] }
  let first = true
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', (value: unknown) => { if (first) { first = false; return ref(request) }; return ref(value) })
  const decide = vi.fn()
  let deny: (() => void) | undefined
  const app = createSSRApp(RequestQueue, { pending: [], busy: false, onDecide: decide })
  app.component('UModal', { setup: (_: unknown, { slots }: any) => () => h('div', [slots.body?.(), slots.footer?.()]) })
  app.component('UFormField', { props: ['label'], setup: (p: any, { slots }: any) => () => h('label', [p.label, slots.default?.()]) })
  app.component('UTextarea', { props: ['maxlength'], setup: (p: any, { attrs }: any) => { expect(p.maxlength).toBe(1024); attrs['onUpdate:modelValue']('Please narrow the scope'); return () => h('textarea', { maxlength: p.maxlength }) } })
  app.component('UButton', { props: ['label'], setup: (p: any, { attrs }: any) => { if (p.label === 'Review denial') deny = attrs.onClick; return () => h('button', p.label) } })
  const html = await renderToString(app)
  expect(html).toContain('Reason for denial (optional)')
  deny!()
  expect(decide).toHaveBeenCalledWith('req-deny', 'deny', [], 'Please narrow the scope')
})
