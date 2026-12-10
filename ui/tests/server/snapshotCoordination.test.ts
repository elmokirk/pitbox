import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { operationBusy } from '../../../scripts/lib/operations.mjs'
import { createProcessOwner } from './processOwner'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'

// Exercise the real bridge and handlers with a deterministic, lock-taking CLI.
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: (binary: string, args: string[], options: any) => {
    if (args[0] === '-e') return owner.spawn(() => actual.spawn(binary, args, options))
    if (fs.existsSync(file('spawn-failure'))) {
      const child = owner.spawn(() => actual.spawn(file('missing-executable'), [], options))
      owner.track(new Promise<void>(resolve => child.once('close', () => setImmediate(() => { signalPause(); resolve() }))))
      return child
    }
    const pausing = fs.existsSync(file('pause-' + args.slice(1, 3).join(' ')))
    const child = owner.spawn(() => actual.spawn(binary, [path.join(root, 'display-cli.mjs'), ...args.slice(1)], { ...options, ...(pausing ? { stdio: ['pipe', 'pipe', 'pipe'], timeout: 4000 } : {}) }))
    if (pausing) {
      resume = () => { if (!child.stdin?.writableEnded) child.stdin?.end('x') }
      child.stderr?.on('data', chunk => { if (String(chunk).includes('DISPLAY_PAUSED')) signalPause() })
    }
    return child
  } }
})
let owner: ReturnType<typeof createProcessOwner>
let root: string
let paused: Promise<void>, signalPause: () => void, resume: () => void
const event: any = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } }
const file = (name: string) => path.join(root, name)
const calls = () => fs.readFileSync(file('calls'), 'utf8').trim().split('\n')
beforeEach(() => {
  owner = createProcessOwner()
  paused = new Promise(resolve => { signalPause = resolve })
  resume = () => {}
  owner.onClose(() => resume())
  root = createWorkspaceFixture()
  const home = file('home')
  fs.mkdirSync(home)
  for (const [key, value] of Object.entries({ PITBOX_ROOT: root, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), XDG_CONFIG_HOME: path.join(home, '.config') })) vi.stubEnv(key, value)
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getQuery', () => ({ names: 'sample-skill' }))
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => key === 'host' ? '127.0.0.1:4341' : undefined)
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  fs.writeFileSync(file('revision'), 'old')
  fs.writeFileSync(file('calls'), '')
  fs.writeFileSync(file('display-cli.mjs'), `
    import fs from 'node:fs'; import path from 'node:path';
    const root = process.env.PITBOX_ROOT, at = name => path.join(root, name);
    const command = process.argv[2] + ' ' + process.argv[3], started = new Date().toISOString();
    const envelope = (ok, data, errors = []) => console.log(JSON.stringify({schema_version:1, command, ok, data, errors, plan:[], actions:[], warnings:[]}));
    fs.appendFileSync(at('calls'), command + '\\n');
    if (fs.existsSync(at('busy-envelope'))) { envelope(false, null, [JSON.parse(fs.readFileSync(at('busy-envelope'), 'utf8'))]); process.exit(1); }
    let lock;
    try { lock = fs.openSync(at('display.lock'), 'wx'); }
    catch { envelope(false, null, [{code:'workspace-busy',message:'Another Pitbox operation is using the workspace'}]); process.exit(1); }
    try {
      if (fs.existsSync(at('failure'))) { const code = fs.readFileSync(at('failure'),'utf8'); envelope(false, null, [{code,message:'Fixture refusal'}]); process.exitCode = 1; }
      else {
        const revision = fs.readFileSync(at('revision'), 'utf8');
        if (fs.existsSync(at('pause-' + command))) {
          fs.unlinkSync(at('pause-' + command)); fs.writeSync(2, 'DISPLAY_PAUSED\\n');
          if (fs.readSync(0, Buffer.alloc(1), 0, 1, null) !== 1) throw new Error('Fixture barrier closed');
        }
        const generated = new Date().toISOString();
        const skills = [{name:'sample-skill', author:'Example', description:revision, kind:{}, registry:{lifecycle:'active',targets:['pi']}, targets:{pi:{kind:revision === 'old' ? 'missing' : 'copy'}}}];
        const data = {started,generated,skills,install_targets:[{id:'pi',label:'Pi',destination:at('home/.pi/agent/skills'),available:true,visible_to:['pi']}]};
        fs.writeFileSync(at(command === 'registry report' ? 'registry/install-status.json' : 'registry/harness-audit.json'), JSON.stringify(data));
        envelope(true, command === 'registry report' ? {wrote:'registry/install-status.json'} : data);
      }
    } finally { fs.closeSync(lock); fs.unlinkSync(at('display.lock')); }
  `)
  vi.resetModules()
})
function waitForPause(task: Promise<unknown>, signal = paused) {
  return Promise.race([signal, task.then(() => { throw new Error('CLI completed before the fixture barrier') })])
}

async function cleanup() {
  await owner.close()
  vi.restoreAllMocks()
  vi.unstubAllGlobals(); vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
}
afterEach(cleanup)

it('orders Registry against Audit and coalesces Manage with the full audit', async () => {
  const api = await import('../../server/utils/pitbox')
  const manage = (await import('../../server/api/manage-state.get')).default
  fs.writeFileSync(file('pause-registry report'), '')
  const registry = owner.track(api.registry())
  await waitForPause(registry)
  const reads = Promise.all([owner.track(api.audit()), owner.track(manage(event)), owner.track(manage(event))])
  const completed = Promise.allSettled([registry, reads])
  const beforeRelease = calls()
  resume()
  const results = await completed
  expect(beforeRelease).toEqual(['registry report'])
  expect(results.every(result => result.status === 'fulfilled')).toBe(true)
  expect(calls()).toEqual(['registry report', 'harness audit'])
  const [, selection] = await reads
  expect(selection.skills).toHaveLength(1)
  expect(selection.skills[0].registry.targets).toEqual(['pi'])
  expect(JSON.stringify(selection)).not.toContain('skills/active')
})

it('shares a bounded 200-Skill disk snapshot after the initial server check without another CLI process', async () => {
  const api = await import('../../server/utils/pitbox')
  const manage = (await import('../../server/api/manage-state.get')).default
  await owner.track(api.audit())
  const generated = new Date().toISOString()
  fs.writeFileSync(file('registry/harness-audit.json'), JSON.stringify({ started: generated, generated, notes: 'x'.repeat(1024 * 1024), install_targets: [], skills: Array.from({ length: 200 }, (_, index) => ({ name: index ? 'other-' + index : 'sample-skill', kind: {}, registry: { targets: ['pi'] } })) }))
  const [view, selected] = await Promise.all([owner.track(api.audit()), owner.track(manage(event))])
  expect(view.skills).toHaveLength(200)
  expect(selected.skills.map((row: any) => row.name)).toEqual(['sample-skill'])
  expect(selected.skills[0].registry.targets).toEqual(['pi'])
  expect(calls()).toEqual(['harness audit'])
})

it('does not satisfy an explicit refresh with an overlapping stored-snapshot read', async () => {
  const api = await import('../../server/utils/pitbox')
  await owner.track(api.audit())
  const generated = new Date().toISOString()
  fs.writeFileSync(file('registry/harness-audit.json'), JSON.stringify({ started: generated, generated, install_targets: [], skills: [{ name: 'sample-skill', kind: {}, targets: { pi: { kind: 'missing' } } }] }))
  fs.writeFileSync(file('revision'), 'new')
  let entered!: () => void, release!: () => void
  const ready = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  owner.onClose(() => release())
  const original = fs.promises.readFile.bind(fs.promises)
  vi.spyOn(fs.promises, 'readFile').mockImplementation((async (location: any, options: any) => {
    const bytes = await original(location, options)
    if (location === file('registry/harness-audit.json')) { entered(); await gate }
    return bytes
  }) as typeof fs.promises.readFile)
  const ordinary = owner.track(api.audit())
  await waitForPause(ordinary, ready)
  const forced = owner.track(api.audit(true))
  release()
  const results = await Promise.all([ordinary, forced])
  expect(results.map(result => result.skills[0].targets.pi.kind)).toEqual(['copy', 'copy'])
  expect(calls()).toEqual(['harness audit', 'harness audit'])
})

it.each(['stale', 'corrupt', 'oversize', 'missing-start', 'invalid-start', 'future-start'])('Manage rebuilds an unusable %s disk snapshot through the shared loader', async mode => {
  const api = await import('../../server/utils/pitbox')
  await owner.track(api.audit())
  const generated = new Date().toISOString()
  const data: any = { generated, started: generated, install_targets: [], skills: [] }
  if (mode === 'stale') data.generated = data.started = '2020-01-01'
  if (mode === 'oversize') data.notes = 'x'.repeat(4 * 1024 * 1024)
  if (mode === 'missing-start') delete data.started
  if (mode === 'invalid-start') data.started = 'invalid'
  if (mode === 'future-start') data.started = '2999-01-01'
  fs.writeFileSync(file('registry/harness-audit.json'), mode === 'corrupt' ? '{broken' : JSON.stringify(data))
  const manage = (await import('../../server/api/manage-state.get')).default
  expect((await owner.track(manage(event))).skills).toHaveLength(1)
  expect(calls()).toEqual(['harness audit', 'harness audit'])
})

it('keeps a pending audit joined across invalidations and returns only the final generation', async () => {
  const api = await import('../../server/utils/pitbox')
  const manage = (await import('../../server/api/manage-state.get')).default
  fs.writeFileSync(file('pause-harness audit'), '')
  const first = owner.track(api.audit())
  await waitForPause(first)
  fs.writeFileSync(file('revision'), 'new')
  api.refreshAfterAction('manageInstall')
  api.refreshAfterAction('edit')
  const following = Promise.all([owner.track(api.audit(true)), owner.track(manage(event))])
  const completed = Promise.allSettled([first, following])
  resume()
  const outcomes = await completed
  expect(outcomes.every(result => result.status === 'fulfilled')).toBe(true)
  const [audit, managed] = await following
  for (const result of [await first, audit, managed]) expect(result.skills[0].targets.pi.kind).toBe('copy')
  expect(calls()).toEqual(['harness audit', 'harness audit'])
  expect(JSON.parse(fs.readFileSync(file('registry/harness-audit.json'), 'utf8')).skills[0].targets.pi.kind).toBe('copy')
})

it('applies the started fence to the general audit even if publication is recent', async () => {
  const api = await import('../../server/utils/pitbox')
  const started = new Date(Date.now() - 1000).toISOString()
  api.refreshAfterAction('edit')
  fs.writeFileSync(file('revision'), 'new')
  await owner.track(api.audit())
  fs.writeFileSync(file('registry/harness-audit.json'), JSON.stringify({ started, generated: new Date().toISOString(), install_targets: [], skills: [{ name: 'sample-skill', kind: {}, targets: { pi: { kind: 'missing' } } }] }))
  expect((await owner.track(api.audit())).skills[0].targets.pi.kind).toBe('copy')
  expect(calls()).toEqual(['harness audit', 'harness audit'])
})

it.each(['workspace-busy', 'recovery-required', 'io-error'])('preserves %s and clears pending after refusal without retrying', async code => {
  const api = await import('../../server/utils/pitbox')
  fs.writeFileSync(file('failure'), code)
  await expect(owner.track(api.audit())).rejects.toMatchObject({ statusCode: code === 'workspace-busy' ? 503 : 422, data: { errors: [expect.objectContaining({ code })] } })
  expect(calls()).toEqual(['harness audit'])
  fs.unlinkSync(file('failure'))
  expect((await owner.track(api.audit())).skills).toHaveLength(1)
  expect(calls()).toEqual(['harness audit', 'harness audit'])
})

// A late pause signal makes the old wait resolve; the early CLI failure must win.
it('propagates synthetic early spawn failure before the pause signal', async () => {
  const api = await import('../../server/utils/pitbox')
  fs.writeFileSync(file('spawn-failure'), '')
  const registry = owner.track(api.registry())
  await expect(waitForPause(registry)).rejects.toMatchObject({ statusCode: 503, message: 'CLI unavailable' })
  await expect(registry).rejects.toMatchObject({ statusCode: 503 })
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

it('cancels paused projection work and fences its queued CLI before teardown', async () => {
  const api = await import('../../server/utils/pitbox')
  fs.writeFileSync(file('pause-registry report'), '')
  const registry = owner.track(api.registry())
  await waitForPause(registry)
  const audit = owner.track(api.audit())
  expect(owner.track(registry)).toBe(registry)
  await owner.close()
  await expect(registry).rejects.toMatchObject({ statusCode: 502 })
  await expect(audit).rejects.toThrow('CLI fixture is closing')
  expect(calls()).toEqual(['registry report'])
  expect(fs.existsSync(root)).toBe(true)
})

it('exposes the CLI busy message and operation through the UI API without a build', async () => {
  const operation = { id: 'test-operation', label: 'Update Skills', done: 1, total: 2, eta_seconds: 10, source: 'ui', started_at: new Date().toISOString() }
  const { code, message, hint, current_operation } = operationBusy(operation)
  fs.writeFileSync(file('busy-envelope'), JSON.stringify({ code, message, hint, current_operation }))
  const api = await import('../../server/utils/pitbox')
  const expected = { code, message, hint: 'Follow it in Operations.', current_operation: operation }
  await expect(owner.track(api.runSkillctl(['harness', 'audit', '--json']))).rejects.toMatchObject({
    statusCode: 503,
    data: { ...expected, errors: [expected] }
  })
})

it('accepts cancellation only for the current operation from the local UI', async () => {
  const { acquireLock } = await import('../../../scripts/lib/concurrency.mjs')
  const { readOperations, startOperation, trackOperation, operationShouldStop } = await import('../../../scripts/lib/operations.mjs')
  const cancel = (await import('../../server/api/operations/cancel.post')).default
  const headers: Record<string, string> = {
    host: '127.0.0.1:4341', origin: 'http://127.0.0.1:4341',
    'content-type': 'application/json', 'content-length': '45'
  }
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => headers[key])
  const lock = acquireLock(path.join(root, 'private/local/ui-actions.lock'))
  await trackOperation(async () => {
    startOperation(root, 'update --all', 'Update Skills', 2, {}, lock)
    const { id } = readOperations(root).current_operation!
    vi.stubGlobal('readBody', async () => ({ id: '00000000-0000-4000-8000-000000000001' }))
    await expect(cancel(event)).rejects.toMatchObject({ statusCode: 409 })
    vi.stubGlobal('readBody', async () => ({ id }))
    headers.origin = 'http://example.invalid'
    await expect(cancel(event)).rejects.toMatchObject({ statusCode: 403 })
    expect(operationShouldStop()).toBe(false)
    headers.origin = 'http://127.0.0.1:4341'
    await expect(cancel(event)).resolves.toEqual({ requested: true })
    expect(readOperations(root).current_operation).toMatchObject({ cancel_requested: true })
    expect(operationShouldStop()).toBe(true)
  })()
})
