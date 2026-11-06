import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'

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

it.each(['manageInstall', 'manageRemove'] as const)('rejects an audit overlapping %s and reuses only the post-write snapshot', async kind => {
  const api = await import('../../server/utils/pitbox')
  const manage = (await import('../../server/api/manage-state.get')).default
  const preview = (await import('../../server/api/actions/preview.post')).default
  const execute = (await import('../../server/api/actions/execute.post')).default
  async function apply(action: 'manageInstall' | 'manageRemove') {
    const intent = { kind: action, names: ['sample-skill'], targets: ['pi'] }
    vi.stubGlobal('readBody', async () => ({ intent }))
    const plan = await preview(event)
    vi.stubGlobal('readBody', async () => ({ intent, plan_ref: plan.plan_ref }))
    expect((await execute(event)).errors).toEqual([])
  }
  if (kind === 'manageRemove') await apply('manageInstall')
  const hook = path.join(root, 'pause.mjs')
  const ready = path.join(root, 'ready'), resume = path.join(root, 'resume')
  // Pause publication after every read, without holding the UI mutation lock.
  fs.writeFileSync(hook, `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    let readSkill = false;
    const read = fs.readFileSync, RealDate = Date;
    fs.readFileSync = function(file, ...args) {
      if (String(file).replaceAll('\\\\', '/').endsWith('/sample-skill/SKILL.md')) readSkill = true;
      return read(file, ...args);
    };
    syncBuiltinESMExports();
    globalThis.Date = class extends RealDate {
      constructor(...args) {
        if (readSkill && new Error().stack.includes('harnessAuditCommand')) {
          fs.writeFileSync(process.env.AUDIT_READY, 'ready');
          const start = Date.now();
          while (!fs.existsSync(process.env.AUDIT_RESUME)) {
            if (Date.now() - start > 20000) throw new Error('Audit barrier timed out');
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
          }
        }
        super(...args);
      }
    };
  `)
  const child = spawn(process.execPath, [path.join(api.PACKAGE_ROOT, 'scripts/skillctl.mjs'), 'harness', 'audit', '--json'], {
    cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_OPTIONS: '--import=' + pathToFileURL(hook).href, AUDIT_READY: ready, AUDIT_RESUME: resume }
  })
  let stdout = '', stderr = ''
  child.stdout.on('data', chunk => { stdout += chunk })
  child.stderr.on('data', chunk => { stderr += chunk })
  const done = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  try {
    const start = Date.now()
    while (!fs.existsSync(ready)) {
      if (Date.now() - start > 15000) throw new Error('Audit not ready: ' + stderr)
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    await apply(kind)
    fs.writeFileSync(resume, 'resume')
    expect(await done, stderr).toBe(0)
    const old = JSON.parse(stdout).data
    expect(old.skills.find((row: any) => row.name === 'sample-skill').targets.pi.kind).toBe(kind === 'manageInstall' ? 'missing' : 'copy')
    expect(fs.existsSync(path.join(root, 'test-home/.pi/agent/skills/sample-skill/SKILL.md'))).toBe(kind === 'manageInstall')
    expect((await manage(event)).skills[0].targets.pi.kind).toBe(kind === 'manageInstall' ? 'copy' : 'missing')
    expect(api.auditSnapshotInvalidated(old.started)).toBe(true)
    const rebuilt = stored()
    expect(rebuilt).not.toBe(JSON.stringify(old, null, 2))
    await manage(event)
    expect(stored()).toBe(rebuilt)
  } finally {
    fs.writeFileSync(resume, 'resume')
    await done
    child.kill()
  }
}, 45000)
