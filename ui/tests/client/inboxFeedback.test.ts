import { afterEach, expect, it, vi } from 'vitest'
import { computed, createSSRApp, h, ref, shallowRef, watch } from 'vue'
import { renderToString } from '@vue/server-renderer'
import RequestQueue from '../../app/components/inbox/RequestQueue.vue'
import SourceIntake from '../../app/components/inbox/SourceIntake.vue'

const stub = { props: ['label', 'ui'], setup: (props: { label?: string }, { slots }: any) => () => h('div', { 'data-ui': JSON.stringify((props as any).ui) }, [props.label, ...Object.values(slots).map((slot: any) => slot())]) }
afterEach(() => vi.unstubAllGlobals())
async function render(component: any, props: any) {
  for (const [name, value] of Object.entries({ computed, ref, shallowRef, watch })) vi.stubGlobal(name, value)
  const app = createSSRApp(component, props)
  for (const name of ['UBadge', 'UTextarea', 'UButton', 'UIcon', 'UModal', 'UAlert', 'UInput', 'UFormField', 'UTabs', 'NuxtLink']) app.component(name, stub)
  return renderToString(app)
}
it('shows the requester and the next step for both recorded decisions', async () => {
  const request = { id: 'req-demo', skill: 'demo', action: 'sync', requested_by: 'claude-code' }
  const html = await render(RequestQueue, { busy: false, pending: [request], decided: [{ ...request, status: 'approved' }, { ...request, id: 'req-denied', status: 'denied' }] })
  expect(html).toContain('Requested by Claude Code')
  expect(html).toMatch(/<summary[^>]*>Done today<\/summary>/)
  expect(html).toMatch(/<details[^>]*aria-label="Done today"/)
  expect(html).toContain('Approved')
  expect(html).toContain('Denied')
  // A record approved before approvals applied the change (Pitbox 0.1.0) still offers its review.
  expect(html).toContain('Approved without applying the change. Review and run it now.')
  expect(html).toContain('No action will run')
})
it('shows durable Imported links instead of another import button', async () => {
  const html = await render(SourceIntake, { busy: false, raw: [{ name: 'demo.zip', size: 5, isDir: false, importedAs: ['demo'] }] })
  expect(html).toMatch(/color="success"[^>]*>.*Imported/)
  expect(html).toContain('In your workspace as')
  expect(html).toContain('/skills/demo')
  expect(html).not.toContain('not imported yet')
})

it('ends empty Inbox tabs with a useful next step', async () => {
  const requests = await render(RequestQueue, { pending: [], busy: false })
  expect(requests).toContain('Connect your agent')
  const sources = await render(SourceIntake, { raw: [], busy: false })
  expect(sources).toContain('Open Add a source')
})

it('keeps all source tab labels readable by wrapping the tab list', async () => {
  const html = await render(SourceIntake, { raw: [], busy: false })
  expect(html).toContain('flex-wrap h-auto')
  expect(html).toContain('whitespace-normal')
})
