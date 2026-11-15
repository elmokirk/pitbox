import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'
import { isolatedCli, writeSkill } from '../../../tests/fixtures/isolated-cli.mjs'
import { hashTree } from '../../../scripts/lib/hashing.mjs'
import { acquireLock, ACTION_LOCK_STALE_MS } from '../../../scripts/lib/concurrency.mjs'

const processes = vi.hoisted(() => ({ children: new Set<ChildProcess>(), closing: false }))
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: vi.fn((...args: Parameters<typeof actual.spawn>) => {
    if (processes.closing) throw new Error('CLI fixture is closing')
    const child = actual.spawn(...args)
    processes.children.add(child)
    child.once('close', () => processes.children.delete(child))
    return child
  }) }
})

let root: string, installed: string, canonical: string, fixture: ReturnType<typeof isolatedCli>
const event: any = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } }
const reports = ['registry/install-status.json', 'registry/harness-audit.json']
const reportBytes = () => reports.map(relative => fs.readFileSync(path.join(root, relative), 'utf8'))
const row = (data: any) => data.skills.find((skill: any) => skill.name === 'sample-skill')

function setup() {
  processes.closing = false
  fixture = isolatedCli()
  root = fixture.root
  const seed = createWorkspaceFixture()
  try { fs.cpSync(seed, root, { recursive: true }) } finally { fs.rmSync(seed, { recursive: true, force: true }) }
  canonical = path.join(root, 'skills/active/meta/sample-skill')
  installed = path.join(fixture.home, '.agents/skills/sample-skill')
  fs.cpSync(canonical, installed, { recursive: true })
  for (const key of ['PITBOX_ROOT', 'HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'NODE_OPTIONS', 'PITBOX_DEBUG', 'PITBOX_NPM_CLI_DIR']) vi.stubEnv(key, fixture.env[key])
  vi.mocked(spawn).mockClear()
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => key === 'host' ? '127.0.0.1:4341' : undefined)
  vi.stubGlobal('getQuery', () => ({}))
  vi.resetModules()
}

// A Vitest timeout does not cancel runSkillctl. Close only children owned by
// this fixture, and wait for their handles before removing their cwd on Windows.
async function closeChildren() {
  processes.closing = true
  await Promise.all([...processes.children].map(child => new Promise<void>(resolve => {
    child.once('close', () => resolve())
    child.kill()
  })))
  expect(processes.children.size).toBe(0)
}
async function cleanup() {
  try { await closeChildren() }
  finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); fixture.cleanup() }
}
afterEach(async () => {
  // Keep a failed/timed-out case from leaving a child behind for the next case.
  if (processes.children.size) await closeChildren()
})

describe.sequential('reviewed CLI edit', () => {
  let copyHash: string, sourceHash: string
  beforeAll(async () => {
    setup()
    copyHash = hashTree(installed)
    const api = await import('../../server/utils/pitbox')
    const args = ['edit', 'sample-skill', '--description', 'Changed through the terminal', '--json']
    const preview = await api.runSkillctl(args)
    expect(preview.data?.plan_ref).toMatch(/^[a-f0-9]{64}$/)
    expect((await api.runSkillctl([...args, '--yes', '--expect', preview.data!.plan_ref])).ok).toBe(true)
    sourceHash = hashTree(canonical)
  }, 5000)
  afterEach(() => {
    expect(hashTree(installed)).toBe(copyHash)
    expect(hashTree(canonical)).toBe(sourceHash)
    expect(fs.existsSync(path.join(root, 'private/local/ui-actions.lock'))).toBe(false)
  })
  afterAll(cleanup, 5000)

  it('shows the reviewed edit after UI refresh', async () => {
    const api = await import('../../server/utils/pitbox')
    const callsBefore = vi.mocked(spawn).mock.calls.length
    const [registry, audit] = await Promise.all([api.registry(true), api.audit(true)])
    expect(row(registry)).toMatchObject({ description: 'Changed through the terminal', version: '1.0.1' })
    expect(row(audit)).toMatchObject({ registry: { version: '1.0.1' }, targets: { agents: { state: 'older_copy' } } })
    expect(vi.mocked(spawn).mock.calls.length - callsBefore).toBe(2)
  })

  it('preserves the reviewed edit through server restart', async () => {
    const disk = fs.existsSync(path.join(root, reports[1]!)) ? fs.readFileSync(path.join(root, reports[1]!), 'utf8') : undefined
    vi.resetModules()
    const api = await import('../../server/utils/pitbox')
    const callsBefore = vi.mocked(spawn).mock.calls.length
    const [registry, audit] = await Promise.all([api.registry(), api.audit()])
    expect(row(registry)).toMatchObject({ description: 'Changed through the terminal', version: '1.0.1' })
    expect(row(audit)).toMatchObject({ registry: { version: '1.0.1' }, targets: { agents: { state: 'older_copy' } } })
    expect(fs.readFileSync(path.join(root, reports[1]!), 'utf8')).not.toBe(disk)
    expect(vi.mocked(spawn).mock.calls.length - callsBefore).toBe(2)
  })
})

describe.sequential('external path adoption', () => {
  let registryGet: typeof import('../../server/api/registry.get').default
  let auditGet: typeof import('../../server/api/harness-audit.get').default
  let saved: string[], external: string, sourceHash: string, canonicalHash: string, installedHash: string
  beforeAll(async () => {
    setup()
    fs.rmSync(path.join(root, 'skills/active/meta/sample-helper'), { recursive: true })
    registryGet = (await import('../../server/api/registry.get')).default
    auditGet = (await import('../../server/api/harness-audit.get')).default
    const before = await Promise.all([registryGet(event), auditGet(event)])
    expect(before.map(view => view.skills.map((skill: any) => skill.name))).toEqual([['sample-skill'], ['sample-skill']])
    expect(row(before[1]).targets.agents.state).toBe('in_sync')
    expect(vi.mocked(spawn)).toHaveBeenCalledTimes(2)
    // Recent dates defeat age-based rebuilding. Both flows must discover the
    // adoption despite valid, recent but incomplete saved reports.
    saved = reports.map(relative => {
      const file = path.join(root, relative), data = JSON.parse(fs.readFileSync(file, 'utf8'))
      data.generated = new Date().toISOString()
      if (relative.includes('audit')) data.started = data.generated
      const bytes = JSON.stringify(data)
      fs.writeFileSync(file, bytes)
      const now = new Date(); fs.utimesSync(file, now, now)
      return bytes
    })
    external = path.join(fixture.base, 'external/sample-helper')
    writeSkill(external, 'sample-helper')
    sourceHash = hashTree(external); canonicalHash = hashTree(canonical); installedHash = hashTree(installed)
    // This is a real external CLI (no UI bridge), invoked once for both flows.
    const args = ['adopt', '--path', external]
    const preview = fixture.run(args, { timeout: 5000 })
    expect(preview.data.plan_ref).toMatch(/^[a-f0-9]{64}$/)
    expect(fixture.run([...args, '--yes', '--expect', preview.data.plan_ref], { timeout: 5000 }).ok).toBe(true)
    expect(reportBytes()).toEqual(saved)
  }, 5000)
  afterEach(() => {
    expect(hashTree(external)).toBe(sourceHash)
    expect(hashTree(canonical)).toBe(canonicalHash)
    expect(hashTree(installed)).toBe(installedHash)
    expect(fs.existsSync(path.join(root, 'private/local/ui-actions.lock'))).toBe(false)
  })
  afterAll(cleanup, 5000)

  it.each(['warm refresh', 'server restart'])('observes the adoption on %s without a manual report', async flow => {
    // Replay the pre-adoption projections, not the successful previous refresh.
    reports.forEach((relative, index) => fs.writeFileSync(path.join(root, relative), saved[index]!))
    if (flow === 'server restart') {
      vi.resetModules()
      registryGet = (await import('../../server/api/registry.get')).default
      auditGet = (await import('../../server/api/harness-audit.get')).default
    }
    const callsBefore = vi.mocked(spawn).mock.calls.length
    vi.stubGlobal('getQuery', () => flow === 'warm refresh' ? { refresh: '1' } : {})
    const result = await Promise.all([registryGet(event), auditGet(event)])
    expect(result.map(view => view.skills.map((skill: any) => skill.name))).toEqual([['sample-helper', 'sample-skill'], ['sample-helper', 'sample-skill']])
    expect(result.every(view => !view.stale)).toBe(true)
    expect(vi.mocked(spawn).mock.calls.length - callsBefore).toBe(2)
    const fresh = reportBytes()
    vi.stubGlobal('getQuery', () => ({}))
    await Promise.all([registryGet(event), registryGet(event), auditGet(event), auditGet(event)])
    expect(vi.mocked(spawn).mock.calls.length - callsBefore).toBe(2)
    expect(reportBytes()).toEqual(fresh)
  })
})

describe('external process ownership', () => {
  beforeAll(setup, 5000)
  afterAll(cleanup, 5000)
  it('preserves a live old external lock, returns structured Busy and recovers after its owner releases it', async () => {
    const api = await import('../../server/utils/pitbox')
    const lockFile = path.join(root, 'private/local/ui-actions.lock')
    const lock = acquireLock(lockFile)
    expect(lock.locked).toBe(false)
    const old = new Date(Date.now() - ACTION_LOCK_STALE_MS - 1000)
    fs.utimesSync(lockFile, old, old)
    const bytes = fs.readFileSync(lockFile, 'utf8'), sourceHash = hashTree(canonical), copyHash = hashTree(installed)
    try {
      await expect(api.audit(true)).rejects.toMatchObject({ statusCode: 503, data: { errors: [expect.objectContaining({ code: 'workspace-busy' })] } })
      expect(fs.readFileSync(lockFile, 'utf8')).toBe(bytes)
      expect(fs.statSync(lockFile).mtimeMs).toBeCloseTo(old.getTime(), 0)
      expect(hashTree(canonical)).toBe(sourceHash)
      expect(hashTree(installed)).toBe(copyHash)
    } finally { lock.release?.() }
    expect((await api.audit()).stale).toBe(false)
    expect(fs.existsSync(lockFile)).toBe(false)
  })

  it('closes an owned running child before deleting its workspace', async () => {
    const childCwd = path.join(root, 'owned-child-cwd')
    fs.mkdirSync(childCwd)
    const child = spawn(process.execPath, ['-e', 'process.send("ready"); setInterval(() => {}, 1000)'], { cwd: childCwd, env: fixture.env, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true })
    await new Promise<void>((resolve, reject) => { child.once('message', () => resolve()); child.once('error', reject) })
    expect(processes.children.has(child)).toBe(true)
    // Reproduce the Windows EBUSY signature without damaging the workspace.
    if (process.platform === 'win32') expect(() => fs.rmdirSync(childCwd)).toThrow(expect.objectContaining({ code: 'EBUSY' }))
    await closeChildren()
    expect(processes.children.has(child)).toBe(false)
    fs.rmdirSync(childCwd)
    expect(fs.existsSync(childCwd)).toBe(false)
    expect(fs.existsSync(root)).toBe(true)
  })
})
