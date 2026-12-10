import { createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { expect, it } from 'vitest'
import AuditStatus from '../../app/components/installations/AuditStatus.vue'

it.each([
  ['loading', 'Checking installations…'],
  ['refreshing', 'Refreshing'],
  ['busy', 'Temporarily unavailable'],
  ['error', 'Check failed'],
  ['stale', 'Older snapshot'],
  ['unknown', 'Unknown / unchecked'],
  ['ready', 'No agent folders detected']
] as const)('renders one audit announcement for %s', async (state, label) => {
  const app = createSSRApp(AuditStatus, { state, hasTargets: false })
  app.component('UBadge', { setup: (_, { slots }) => () => h('span', slots.default?.()) })
  const html = await renderToString(app)
  expect(html.match(/role="status"/g)).toHaveLength(1)
  expect(html).toContain(label)
})
