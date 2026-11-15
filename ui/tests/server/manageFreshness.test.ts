import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'
import { hashTree } from '../../../scripts/lib/hashing.mjs'

let root: string
const event: any = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } }
beforeEach(() => {
  root = createWorkspaceFixture()
  const home = path.join(root, 'test-home')
  fs.mkdirSync(path.join(home, '.pi'), { recursive: true })
  fs.appendFileSync(path.join(root, 'registry/harnesses.yaml'), '  pi: {enabled: true}\n')
  const manifest = path.join(root, 'skills/active/meta/sample-skill/skill.yaml')
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('targets: [codex, opencode]', 'targets: [codex, opencode, pi]'))
  vi.stubEnv('PITBOX_ROOT', root)
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubEnv('CLAUDE_CONFIG_DIR', path.join(home, '.claude'))
  vi.stubEnv('XDG_CONFIG_HOME', path.join(home, '.config'))
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  const headers: Record<string, string> = { host: '127.0.0.1:4341', origin: 'http://127.0.0.1:4341', 'content-type': 'application/json', 'content-length': '200' }
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => headers[key])
  vi.stubGlobal('getQuery', () => ({ names: 'sample-skill' }))
  vi.resetModules()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
})
const stored = () => fs.readFileSync(path.join(root, 'registry/harness-audit.json'), 'utf8')

it('reopens Manage with the new installation immediately after a shared UI execute', async () => {
  const manage = (await import('../../server/api/manage-state.get')).default
  const preview = (await import('../../server/api/actions/preview.post')).default
  const execute = (await import('../../server/api/actions/execute.post')).default
  expect((await manage(event)).skills[0].targets.pi.kind).toBe('missing')
  const before = stored()
  const intent = { kind: 'manageInstall', names: ['sample-skill'], targets: ['pi'] }
  vi.stubGlobal('readBody', async () => ({ intent }))
  const plan = await preview(event)
  expect(stored()).toBe(before)
  vi.stubGlobal('readBody', async () => ({ intent, plan_ref: plan.plan_ref }))
  expect((await execute(event)).errors).toEqual([])
  expect((await manage(event)).skills[0].targets.pi.kind).toBe('copy')
  const rebuilt = stored()
  expect(rebuilt).not.toBe(before)
  await manage(event)
  expect(stored()).toBe(rebuilt)
}, 30000)

it('keeps the fresh Manage snapshot after a read-only action and rejected execution', async () => {
  const api = await import('../../server/utils/pitbox')
  const manage = (await import('../../server/api/manage-state.get')).default
  const execute = (await import('../../server/api/actions/execute.post')).default
  await manage(event)
  const before = stored()
  await api.runSkillctl(['search', 'sample', '--json'])
  vi.stubGlobal('readBody', async () => ({ intent: { kind: 'manageInstall', names: ['sample-skill'], targets: ['pi'] }, plan_ref: '0'.repeat(64) }))
  await expect(execute(event)).rejects.toThrow()
  await manage(event)
  expect(stored()).toBe(before)
}, 30000)

it.each(['manageInstall', 'manageRemove'] as const)('refuses %s during audit publication, then explicitly applies and checks the new snapshot', async kind => {
  const api = await import('../../server/utils/pitbox')
  const manage = (await import('../../server/api/manage-state.get')).default
  const preview = (await import('../../server/api/actions/preview.post')).default
  const execute = (await import('../../server/api/actions/execute.post')).default
  async function prepare(action: 'manageInstall' | 'manageRemove') {
    const intent = { kind: action, names: ['sample-skill'], targets: ['pi'] }
    vi.stubGlobal('readBody', async () => ({ intent }))
    const plan = await preview(event)
    return { intent, plan_ref: plan.plan_ref }
  }
  async function apply(action: 'manageInstall' | 'manageRemove') {
    const body = await prepare(action)
    vi.stubGlobal('readBody', async () => body)
    expect((await execute(event)).errors).toEqual([])
  }
  if (kind === 'manageRemove') await apply('manageInstall')
  const body = await prepare(kind)
  const canonical = path.join(root, 'skills/active/meta/sample-skill')
  const installation = path.join(root, 'test-home/.pi/agent/skills/sample-skill')
  const canonicalHash = hashTree(canonical), installedHash = kind === 'manageRemove' ? hashTree(installation) : null
  const logFile = path.join(root, 'registry/operations.jsonl')
  const logBefore = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : ''
  const hook = path.join(root, 'pause.mjs')
  const barrier = path.join(root, 'barrier.cjs')
  // readSync on a nonblocking stdin pipe can throw EAGAIN after signalling ready.
  // Let an event loop await the release byte while spawnSync holds the real CLI.
  // The parent releases it only after checking the confirmed writer's refusal.
  fs.writeFileSync(barrier, `
    process.stdin.once('data', chunk => process.exit(chunk.toString() === 'x' ? 0 : 1));
    process.stdin.once('end', () => process.exit(1));
    process.stderr.write('AUDIT_PAUSED\\n');
  `)
  fs.writeFileSync(hook, `
    import fs from 'node:fs';
    import { spawnSync } from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.renameSync;
    fs.renameSync = function(from, to) {
      if (String(to).replaceAll('\\\\', '/').endsWith('/registry/harness-audit.json')) {
        const released = spawnSync(process.execPath, [${JSON.stringify(barrier)}], {
          windowsHide: true, stdio: ['inherit', 'ignore', 'inherit'],
          env: { ...process.env, NODE_OPTIONS: '' }
        });
        if (released.error || released.status !== 0) throw new Error('Audit barrier closed', { cause: released.error });
      }
      return rename(from, to);
    };
    syncBuiltinESMExports();
  `)
  const child = spawn(process.execPath, [path.join(api.PACKAGE_ROOT, 'scripts/skillctl.mjs'), 'harness', 'audit', '--json'], {
    cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], timeout: 20000,
    env: { ...process.env, NODE_OPTIONS: (process.env.NODE_OPTIONS || '') + ' --import=' + pathToFileURL(hook).href }
  })
  let stdout = '', stderr = ''
  child.stdout.on('data', chunk => { stdout += chunk })
  child.stderr.on('data', chunk => { stderr += chunk })
  const done = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  const ready = new Promise<void>((resolve, reject) => {
    child.stderr.on('data', () => { if (stderr.includes('AUDIT_PAUSED')) resolve() })
    void done.then(code => reject(new Error('Audit exited before barrier: ' + code + ' ' + stderr)), reject)
  })
  try {
    await ready
    expect(JSON.parse(fs.readFileSync(path.join(root, 'private/local/ui-actions.lock'), 'utf8')).pid).toBe(child.pid)
    vi.stubGlobal('readBody', async () => body)
    await expect(execute(event)).rejects.toMatchObject({ statusCode: 503, data: { errors: [expect.objectContaining({ code: 'workspace-busy' })] } })
    expect(hashTree(canonical)).toBe(canonicalHash)
    expect(kind === 'manageRemove' ? hashTree(installation) : null).toBe(installedHash)
    expect(fs.existsSync(installation)).toBe(kind === 'manageRemove')
    expect(fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '').toBe(logBefore)
    child.stdin.end('x')
    expect(await done, stderr).toBe(0)
    const old = JSON.parse(stdout).data
    expect(old.skills.find((row: any) => row.name === 'sample-skill').targets.pi.kind).toBe(kind === 'manageInstall' ? 'missing' : 'copy')
    expect(fs.existsSync(path.join(root, 'private/local/ui-actions.lock'))).toBe(false)
    // Only an explicit new preview and confirmation can change installations.
    await apply(kind)
    expect(fs.existsSync(path.join(root, 'test-home/.pi/agent/skills/sample-skill/SKILL.md'))).toBe(kind === 'manageInstall')
    expect(hashTree(canonical)).toBe(canonicalHash)
    if (kind === 'manageInstall') expect(hashTree(installation)).toBe(canonicalHash)
    expect((await manage(event)).skills[0].targets.pi.kind).toBe(kind === 'manageInstall' ? 'copy' : 'missing')
    expect(api.auditSnapshotInvalidated(old.started)).toBe(true)
    const rebuilt = stored()
    expect(rebuilt).not.toBe(JSON.stringify(old, null, 2))
    await manage(event)
    expect(stored()).toBe(rebuilt)
  } finally {
    if (!child.stdin.writableEnded) child.stdin.end('x')
    await done
    child.kill()
  }
}, 45000)
