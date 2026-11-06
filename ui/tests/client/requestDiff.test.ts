import { afterEach, expect, it, vi } from 'vitest'
import { computed, ref, createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'
import RequestChanges from '../../app/components/inbox/RequestChanges.vue'
afterEach(() => vi.unstubAllGlobals())
it('renders the proposal diff before scan findings by severity', async () => {
  vi.stubGlobal('computed', computed); vi.stubGlobal('ref', ref)
  const html = await renderToString(createSSRApp(RequestChanges, { name: 'demo', diff: { skill: 'demo', workspace: { path: null }, compared: { request: 'prop-demo' }, files: [{ path: 'SKILL.md', status: 'added', hunks: ['@@ -0,0 +1,1 @@\n+new draft'] }], counts: { added: 1, changed: 0, removed: 0, same: 0 }, total_changed_lines: 1, newer: null }, scan: { summary: { high: 1, medium: 0, low: 0 }, findings: [{ severity: 'high', rule: 'shell', file: 'SKILL.md', line: 1, message: 'Review command' }] } }))
  expect(html).toContain('new draft'); expect(html).toContain('high'); expect(html).toContain('Review command'); expect(html.indexOf('File differences')).toBeLessThan(html.indexOf('Skill scan'))
})
