import { afterEach, expect, it, vi } from 'vitest'
import { computed, ref, createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'
import DiffViewer from '../../app/components/diff/DiffViewer.vue'
import ResolveHeader from '../../app/components/installations/ResolveHeader.vue'
import type { CopyDiff } from '../../shared/types/pitbox'
export const fixture: CopyDiff = { skill: 'demo', workspace: { path: 'workspace/demo' }, compared: { path: 'installed/demo', target: 'agents' }, newer: 'compared', counts: { added: 0, removed: 0, changed: 1, same: 1 }, total_changed_lines: 2, truncated: true, hunks_omitted: true, files: [{ path: 'SKILL.md', status: 'changed', mtime_workspace: '2026-10-01', mtime_compared: '2026-10-02', hunks: ['@@ -1,2 +1,2 @@\n context\n-old <script>\n+new'], hunks_truncated: true }, { path: 'image.bin', status: 'changed', binary: true }, { path: 'same.txt', status: 'same', line_endings_differ: true }] }
afterEach(() => vi.unstubAllGlobals())
it('renders side-by-side numbered escaped hunks, binary and bounded-output notes', async () => {
  vi.stubGlobal('computed', computed); vi.stubGlobal('ref', ref)
  const html = await renderToString(createSSRApp(DiffViewer, { diff: fixture }))
  expect(html).toContain('Workspace'); expect(html).toContain('Compared copy'); expect(html).toContain('diff-removed'); expect(html).toContain('diff-added'); expect(html).toContain('2</td>')
  expect(html).toContain('&lt;script&gt;'); expect(html).toContain('Partial comparison'); expect(html).toContain('Hunks omitted'); expect(html).toContain('Binary'); expect(html).toContain('Line endings differ only')
})
it('renders Resolve locations, newer side, changed files, lines and modification times', async () => {
  const html = await renderToString(createSSRApp(ResolveHeader, { diff: fixture, locations: [{ tool: 'General agents', path: 'installed/demo' }, { tool: 'Pi', path: 'pi/demo' }] }))
  for (const text of ['demo', 'workspace/demo', 'installed/demo', 'pi/demo', 'Compared copy is newer', '1 changed file', '2 changed lines', '2026-10-02']) expect(html).toContain(text)
})
