import { expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'

it('activates a staged bundle then installs the same reviewed bytes through the real CLI and native target', async () => {
  const root = createWorkspaceFixture()
  const home = path.join(root, 'test-home')
  fs.mkdirSync(path.join(home, '.pi'), { recursive: true })
  fs.appendFileSync(path.join(root, 'registry/harnesses.yaml'), '  pi: {enabled: true}\n')
  const dir = path.join(root, 'skills/active/meta/sample-skill')
  const staged = path.join(root, 'skills/in-progress/meta/sample-skill')
  fs.writeFileSync(path.join(dir, 'skill.yaml'), fs.readFileSync(path.join(dir, 'skill.yaml'), 'utf8').replace('lifecycle: active', 'lifecycle: in-progress').replace('targets: [codex, opencode]', 'targets: [codex, opencode, pi]'))
  fs.mkdirSync(path.dirname(staged), { recursive: true })
  fs.renameSync(dir, staged)
  vi.stubEnv('PITBOX_ROOT', root)
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('createError', (error: any) => new Error(error.statusMessage))
  const headers: Record<string, string> = { host: '127.0.0.1:4341', origin: 'http://127.0.0.1:4341', 'content-type': 'application/json', 'content-length': '200' }
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => headers[key])
  const event: any = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } }
  try {
    const preview = (await import('../../server/api/actions/preview.post')).default
    const execute = (await import('../../server/api/actions/execute.post')).default
    const activate = { kind: 'activate', name: 'sample-skill' }
    const install = { kind: 'manageInstall', names: ['sample-skill'], targets: ['pi'], activateFirst: true }
    vi.stubGlobal('readBody', async () => ({ intent: activate }))
    const activation: any = await preview(event)
    vi.stubGlobal('readBody', async () => ({ intent: install }))
    const installation: any = await preview(event)
    vi.stubGlobal('readBody', async () => ({ intent: activate, plan_ref: activation.plan_ref }))
    expect((await execute(event)).errors).toEqual([])
    expect(fs.existsSync(staged)).toBe(false)
    vi.stubGlobal('readBody', async () => ({ intent: install, plan_ref: installation.plan_ref }))
    expect((await execute(event)).errors).toEqual([])
    expect(fs.readFileSync(path.join(home, '.pi/agent/skills/sample-skill/SKILL.md'), 'utf8')).toBe(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'))
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    fs.rmSync(root, { recursive: true, force: true })
  }
}, 30000)
