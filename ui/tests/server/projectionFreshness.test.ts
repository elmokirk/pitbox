import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, readFile, writeFile, stat, utimes, rm, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createProcessOwner } from './processOwner'
import fs from 'node:fs'

vi.mock('node:child_process', async original => {
  const actual = await original<typeof import('node:child_process')>()
  return { ...actual, spawn: (...args: Parameters<typeof actual.spawn>) => owner.spawn(() => actual.spawn(...args)) }
})

let owner: ReturnType<typeof createProcessOwner>
let root: string
beforeEach(async () => {
  owner = createProcessOwner()
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'projection-freshness-')))
  await mkdir(path.join(root, 'registry'))
  await writeFile(path.join(root, 'registry/skills.yaml'), `product: pitbox
skills: []
`)
  vi.stubEnv('PITBOX_ROOT', root)
  const home = path.join(root, 'home')
  await mkdir(home)
  for (const [key, value] of Object.entries({ HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), XDG_CONFIG_HOME: path.join(home, '.config') })) vi.stubEnv(key, value)
  vi.resetModules()
  vi.stubGlobal('createError', (options: { statusMessage: string }) => Object.assign(new Error(options.statusMessage), options))
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getRequestHeader', (_event: unknown, key: string) => key === 'host' ? 'localhost:4370' : undefined)
  vi.stubGlobal('getQuery', () => ({}))
})
async function cleanup() {
  await owner.close()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
}
afterEach(cleanup)

it('preserves registry load failures for the Skills banner on disk reads and refresh', async () => {
  const failures = { total: 1, items: [{ name: 'broken', path: 'skills/active/meta/broken', code: 'invalid-manifest', message: 'Invalid YAML in skill.yaml.' }], truncated: false }
  await mkdir(path.join(root, 'skills/active/meta/broken'), { recursive: true })
  await writeFile(path.join(root, 'skills/active/meta/broken/skill.yaml'), 'name: [\n')
  await writeFile(path.join(root, 'registry/install-status.json'), JSON.stringify({ generated: new Date().toISOString(), skills: [], load_failures: failures }))
  const { registry } = await import('../../server/utils/pitbox')
  expect(await owner.track(registry())).toMatchObject({ load_failures: failures })
  await writeFile(path.join(root, 'registry/install-status.json'), JSON.stringify({ generated: new Date().toISOString(), skills: [], load_failures: failures }))
  expect(await owner.track(registry())).toMatchObject({ load_failures: failures })
  expect(await owner.track(registry(true))).toMatchObject({ load_failures: failures })
  await rm(path.join(root, 'skills'), { recursive: true })
  expect(await owner.track(registry(true))).toMatchObject({ load_failures: { total: 0, items: [], truncated: false } })
})

it('omits old upstream paths from cold and warm /api/registry responses', async () => {
  const { registry } = await import('../../server/utils/pitbox')
  await owner.track(registry())
  await writeFile(path.join(root, 'registry/install-status.json'), JSON.stringify({
    generated: new Date(Date.now() - 600_000).toISOString(),
    skills: [{ name: 'alpha', author: 'Example', description: 'Example skill', source_owner: 'Example', upstream_path: 'packages/example' }],
  }))
  const read = (await import('../../server/api/registry.get')).default
  const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
  for (const phase of ['cold stored read', 'warm cached read']) {
    const response = await owner.track(read(event))
    expect(response).toMatchObject({ stale: true, skills: [{ name: 'alpha', source_owner: 'Example' }] })
    expect.soft(response.skills[0], phase).not.toHaveProperty('upstream_path')
  }
})

it.each(['mtime', 'size'] as const)('serves external projection changes through /api/registry without refresh (%s)', async change => {
  const file = path.join(root, 'registry/install-status.json')
  const generated = new Date(Date.now() - 600_000).toISOString()
  const projection = (name: string) => JSON.stringify({ generated, skills: [{ name, author: 'Example', description: 'Example skill' }] })
  await writeFile(file, projection('alpha'))
  const timestamp = new Date(Date.now() - 1000)
  await utimes(file, timestamp, timestamp)
  const { registry } = await import('../../server/utils/pitbox')
  await owner.track(registry())
  await writeFile(file, projection('alpha'))
  await utimes(file, timestamp, timestamp)
  const read = (await import('../../server/api/registry.get')).default
  const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
  expect(await owner.track(read(event))).toMatchObject({ stale: true, skills: [{ name: 'alpha' }] })
  const before = await stat(file)
  const name = change === 'mtime' ? 'bravo' : 'longer-name'
  await writeFile(file, projection(name))
  await utimes(file, before.atime, change === 'mtime' ? new Date(before.mtimeMs + 5000) : before.mtime)
  const after = await stat(file)
  if (change === 'mtime') expect(after.size).toBe(before.size)
  else expect(after.mtimeMs).toBe(before.mtimeMs)
  expect(await owner.track(read(event))).toMatchObject({ stale: true, skills: [{ name }] })
  expect(await owner.track(read(event))).toMatchObject({ skills: [{ name }] })
})

it('reloads an externally changed audit projection without a CLI refresh', async () => {
  const file = path.join(root, 'registry/harness-audit.json')
  const projection = (name: string) => { const generated = new Date().toISOString(); return JSON.stringify({ started: generated, generated, install_targets: [], skills: [{ name, targets: {}, realpaths: [] }] }) }
  const { audit } = await import('../../server/utils/pitbox')
  await owner.track(audit())
  await writeFile(file, projection('alpha'))
  expect((await owner.track(audit())).skills[0].name).toBe('alpha')
  await writeFile(file, projection('external-skill'))
  expect((await owner.track(audit())).skills[0].name).toBe('external-skill')
})

it.each([
  { install_targets: [{ id: 'github-copilot' }] },
  { storage_groups: [{ id: 'github-copilot', members: ['github-copilot'] }] },
  { storage_groups: [{ id: 'agents', members: ['codex', 'github-copilot'] }] }
])('rechecks an installation snapshot with obsolete targets (%j)', async obsolete => {
  const file = path.join(root, 'registry/harness-audit.json')
  const read = (await import('../../server/api/harness-audit.get')).default
  const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
  await owner.track(read(event))
  const report = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...report, ...obsolete }))

  const response = await owner.track(read(event))
  expect(response.stale).toBe(false)
  expect(response.install_targets.map((target: { id: string }) => target.id)).toEqual(['claude-code', 'agents', 'pi', 'opencode', 'cursor'])
  expect(await readFile(file, 'utf8')).not.toContain('github-copilot')
})

it.each([
  {
    scenario: 'obsolete targets',
    replace: (report: Record<string, any>) => report.storage_groups[0].members.push('github-copilot'),
    error: { statusCode: 503, data: { code: 'harness-audit-incompatible', hint: 'Retry to run a fresh installation check.' } }
  },
  {
    scenario: 'another generation',
    replace: (report: Record<string, any>) => { report.generated = new Date(Date.parse(report.generated) + 1).toISOString() },
    error: { statusCode: 502, statusMessage: 'Audit projection changed during refresh' }
  },
  {
    scenario: 'a malformed target list',
    replace: (report: Record<string, any>) => { report.install_targets = {} },
    error: { statusCode: 502, statusMessage: 'Audit projection requires a current installation check' }
  }
])('recovers when a freshly written snapshot is replaced by $scenario', async ({ replace, error }) => {
  const file = path.join(root, 'registry/harness-audit.json')
  const read = (await import('../../server/api/harness-audit.get')).default
  const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
  const load = fs.promises.readFile
  const replacement = vi.spyOn(fs.promises, 'readFile').mockImplementation(async (...args) => {
    const bytes = await load(...args)
    if (args[0] !== file) return bytes
    const report = JSON.parse(String(bytes))
    replace(report)
    return JSON.stringify(report)
  })
  try {
    await expect(owner.track(read(event))).rejects.toMatchObject(error)
  } finally { replacement.mockRestore() }

  vi.stubGlobal('getQuery', () => ({ refresh: '1' }))
  const response = await owner.track(read(event))
  expect(response.stale).toBe(false)
  expect(JSON.stringify(response)).not.toContain('github-copilot')
})

it('cancels an owned child before removing its fixture', async () => {
  const child = spawn(process.execPath, ['-e', 'process.send("ready"); setInterval(() => {}, 1000)'], { cwd: root, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true })
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()))
  let settled = false
  const task = owner.track(closed.then(async () => {
    await new Promise<void>(resolve => setImmediate(resolve))
    expect(process.env.PITBOX_ROOT).toBe(root)
    expect(fs.existsSync(root)).toBe(true)
    expect(() => spawn(process.execPath, ['-e', ''])).toThrow('CLI fixture is closing')
    settled = true
  }))
  try {
    await new Promise<void>((resolve, reject) => { child.once('message', () => resolve()); child.once('error', reject) })
    if (process.platform === 'win32') expect(() => fs.rmdirSync(root)).toThrow(expect.objectContaining({ code: 'EBUSY' }))
    await cleanup()
    await task
    expect(settled).toBe(true)
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
    expect(fs.existsSync(root)).toBe(false)
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await closed
  }
})
