import { beforeEach, vi } from 'vitest'
vi.mock('../../app/components/actions/WorkspaceActionTooltip.vue', async original => {
  const { default: component } = await original<{ default: unknown }>()
  const { clientComponent } = await import('./clientComponent')
  return { default: clientComponent(component, new URL('../../app/components/actions/WorkspaceActionTooltip.vue', import.meta.url)) }
})
beforeEach(() => {
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useAppConfig', () => ({ ui: { icons: { chevronDown: 'i-lucide-chevrons-up-down' } } }))
})
// Server utils resolve the workspace when imported. A product checkout (CI, a fresh clone) is not a workspace,
// so give the run a throwaway one; tests that need their own still set PITBOX_ROOT themselves.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveWorkspace } from '../../../scripts/lib/workspace-root.mjs'

if (!process.env.PITBOX_ROOT && !resolveWorkspace().root) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pitbox-ui-test-'))
  fs.mkdirSync(path.join(root, 'registry'))
  fs.writeFileSync(path.join(root, 'registry', 'skills.yaml'), 'product: pitbox\nskills: []\n')
  process.env.PITBOX_ROOT = root
}
