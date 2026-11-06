import { expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'
import { stagedInstallPreview } from '../../server/utils/stagedInstall'
it('binds a future installation to source bytes and destination, allowing only the reviewed lifecycle transition', () => {
  const root = createWorkspaceFixture()
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pitbox-staged-target-'))
  const target = { id: 'agents', destination: home, available: true, visible_to: ['codex'] }
  const intent = { kind: 'manageInstall', names: ['sample-skill'], targets: ['agents'], activateFirst: true } as const
  const dir = path.join(root, 'skills/active/meta/sample-skill')
  const manifest = path.join(dir, 'skill.yaml')
  try {
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('lifecycle: active', 'lifecycle: in-progress'))
    const before = stagedInstallPreview(root, intent as any, [target])
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('lifecycle: in-progress', 'lifecycle: active'))
    expect(stagedInstallPreview(root, intent as any, [target]).plan_ref).toBe(before.plan_ref)
    fs.appendFileSync(path.join(dir, 'SKILL.md'), '\nChanged')
    expect(stagedInstallPreview(root, intent as any, [target]).plan_ref).not.toBe(before.plan_ref)
    fs.mkdirSync(path.join(home, 'sample-skill'))
    expect(() => stagedInstallPreview(root, intent as any, [target])).toThrow('changed')
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }) }
})
