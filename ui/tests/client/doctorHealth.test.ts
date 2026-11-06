import { afterEach, expect, it, vi } from 'vitest'
import { createSSRApp, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import DoctorHealth from '../../app/components/installations/DoctorHealth.vue'
import type { DoctorResponse } from '../../shared/types/pitbox'

afterEach(() => vi.unstubAllGlobals())
async function render(counts = { pass: 5, info: 0, warn: 0, fail: 0 }, extra = {}) {
  vi.stubGlobal('ref', ref)
  const checks = [
    { id: 'workspace', status: 'pass', message: 'Workspace valid', hint: 'Run pitbox validate for details.', command: 'pitbox validate' },
    { id: 'folder', status: 'warn', message: 'Folder linked', hint: 'Review the link' },
    { id: 'registry', status: 'fail', message: 'Registry unreadable', hint: 'Repair the registry' },
    { id: 'optional', status: 'info', message: 'Agent not installed', hint: 'Install when needed' }
  ].filter(check => counts[check.status as keyof typeof counts])
  const app = createSSRApp(DoctorHealth, { data: { counts, checks, generated: '2026-01-01' } as DoctorResponse, pending: false, error: null, ...extra })
  app.component('UButton', { props: ['label'], setup: (props: { label: string }) => () => h('button', props.label) })
  app.component('UBadge', { setup: (_, { slots }: any) => () => h('span', slots.default?.()) })
  return renderToString(app)
}

it('shows passing counts with details collapsed by default', async () => {
  const html = await render()
  expect(html).toContain('Setup checks: all passed')
  expect(html).toContain('Show all checks (5 passed)')
  expect(html).not.toMatch(/<details[^>]*\sopen/)
  expect(html).toContain('Re-check')
})
it('shows warning and failure counts with expandable hints and separate notes', async () => {
  const html = await render({ pass: 3, info: 4, warn: 2, fail: 1 })
  expect(html).toContain('Setup checks: 2 warnings, 1 failure')
  expect(html).toMatch(/<details[^>]*>[\s\S]*Review the link/)
  expect(html).toContain('Repair the registry')
  expect(html).toContain('Show 4 notes')
  expect(html).not.toMatch(/<details[^>]*\sopen/)
})
it('shows loading and error states', async () => {
  expect(await render(undefined, { data: null, pending: true })).toContain('Checking setup...')
  expect(await render(undefined, { data: null, error: { message: 'Unavailable' } })).toContain('Setup checks unavailable: Unavailable')
})

it('shows passed check details and a copyable command without expanding by default', async () => {
  const html = await render()
  expect(html).toContain('Workspace valid')
  expect(html).toContain('pitbox validate')
  expect(html).toContain('Copy command for workspace')
  expect(html).not.toMatch(/<details[^>]*\sopen/)
})
it('separates passed setup checks from installation problems and links to their findings', async () => {
  const html = await render(undefined, { installations: '8 invalid, 3 differ' })
  expect(html).toContain('Setup checks: all passed')
  expect(html).toContain('Installations: 8 invalid, 3 differ')
  expect(html).toContain('href="#installation-findings"')
  expect(html).toContain('see below')
})
