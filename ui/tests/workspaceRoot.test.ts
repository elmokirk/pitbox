import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
const roots: string[] = []
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
it('refuses an explicit invalid root before the UI can use it', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ui-root-')); roots.push(root)
  vi.stubEnv('PITBOX_ROOT', root)
  await expect(import('../server/utils/pitbox')).rejects.toThrow(`PITBOX_ROOT=${root} is not a Pitbox workspace (run pitbox init ${root})`)
})
it('accepts a marked root', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ui-root-')); roots.push(root)
  mkdirSync(path.join(root, 'registry')); writeFileSync(path.join(root, 'registry', 'skills.yaml'), 'product: pitbox\n')
  vi.stubEnv('PITBOX_ROOT', root)
  expect((await import('../server/utils/pitbox')).WORKSPACE).toBe(root)
})
