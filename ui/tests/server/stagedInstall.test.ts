import { expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'
import { stagedInstallPreview } from '../../server/utils/stagedInstall'
it('binds a future installation to source bytes and destination, allowing only the reviewed lifecycle transition', () => {
  const root = createWorkspaceFixture()
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pitbox-staged-target-'))
  const target = { id: 'pi', destination: home, available: true, visible_to: ['pi'] }
  const intent = { kind: 'manageInstall', names: ['sample-skill'], targets: ['pi'], activateFirst: true } as const
  const dir = path.join(root, 'skills/active/meta/sample-skill')
  const manifest = path.join(dir, 'skill.yaml')
  try {
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('lifecycle: active', 'lifecycle: inbox').replace('targets: [codex, opencode]', 'targets: [codex, opencode, pi]'))
    const before = stagedInstallPreview(root, intent as any, [target])
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('lifecycle: inbox', 'lifecycle: active'))
    expect(stagedInstallPreview(root, intent as any, [target]).plan_ref).toBe(before.plan_ref)
    const skillFile = path.join(dir, 'SKILL.md')
    const skill = fs.readFileSync(skillFile, 'utf8').replaceAll('\r\n', '\n')
    fs.writeFileSync(skillFile, skill.replace('\n', '\r\n'))
    expect(stagedInstallPreview(root, intent as any, [target]).plan_ref).not.toBe(before.plan_ref)
    fs.writeFileSync(skillFile, skill + '\nChanged')
    expect(stagedInstallPreview(root, intent as any, [target]).plan_ref).not.toBe(before.plan_ref)
    fs.writeFileSync(skillFile, skill)
    const files = ['.gitkeep', 'cache.pyc', 'example/skill.yaml', '__pycache__/sample.bin']
    for (const file of files) {
      const full = path.join(dir, file)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, 'reviewed')
    }
    const withAssets = stagedInstallPreview(root, intent as any, [target]).plan_ref
    for (const file of files) {
      const full = path.join(dir, file)
      fs.writeFileSync(full, 'modified')
      expect.soft(stagedInstallPreview(root, intent as any, [target]).plan_ref, file).not.toBe(withAssets)
      fs.writeFileSync(full, 'reviewed')
    }
    fs.mkdirSync(path.join(home, 'sample-skill'))
    expect(() => stagedInstallPreview(root, intent as any, [target])).toThrow('changed')
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }) }
})
