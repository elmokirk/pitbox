import fs from 'node:fs'
import path from 'node:path'
import { createServer, request } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, getQuery, getRequestHeader, readBody, setResponseStatus, toNodeListener } from 'h3'
import { isolatedCli } from '../../../tests/fixtures/isolated-cli.mjs'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'

vi.mock('node:child_process', async original => {
  const real = await original<typeof import('node:child_process')>()
  return { ...real, spawn: vi.fn(real.spawn) }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it.each(['disconnect', 'deadline'])('releases the lock and saves the result after a request %s', async mode => {
  const f = isolatedCli(), seed = createWorkspaceFixture()
  const app = createApp(), server = createServer(toNodeListener(app))
  try {
    fs.cpSync(seed, f.root, { recursive: true })
    const inbox = path.join(f.root, 'skills/inbox/meta')
    fs.mkdirSync(inbox, { recursive: true })
    for (const name of ['sample-skill', 'sample-helper']) {
      const dir = path.join(inbox, name)
      fs.renameSync(path.join(f.root, 'skills/active/meta', name), dir)
      const manifest = path.join(dir, 'skill.yaml')
      fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('lifecycle: active', 'lifecycle: inbox'))
    }
    const preview = f.run(['activate', 'sample-helper', 'sample-skill'])
    const marker = path.join(f.base, 'applied')
    if (mode === 'deadline') {
      const schedule = globalThis.setTimeout
      vi.spyOn(globalThis, 'setTimeout').mockImplementation((callback, delay, ...args) => {
        if (delay !== 240000) return schedule(callback, delay, ...args)
        const timer = setInterval(() => {
          if (fs.existsSync(marker)) { clearInterval(timer); callback(...args) }
        }, 10)
        return timer
      })
    }
    const preload = path.join(f.base, 'delay.mjs')
    fs.writeFileSync(preload, `
      import fs from 'node:fs';
      const rename=fs.renameSync;
      fs.renameSync=function(from,to){
        rename.call(fs,from,to);
        if(String(to).includes('sync-runs')&&!fs.existsSync(${JSON.stringify(marker)})&&
            JSON.parse(fs.readFileSync(to,'utf8')).outcomes[0]?.status==='succeeded'){
          fs.writeFileSync(${JSON.stringify(marker)},'applied');
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,3500);
        }
      };
    `)
    for (const key of ['PITBOX_ROOT', 'HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME']) vi.stubEnv(key, f.env[key])
    vi.stubEnv('NODE_OPTIONS', f.env.NODE_OPTIONS + ' --import=' + pathToFileURL(preload).href)
    for (const [key, value] of Object.entries({ getQuery, getRequestHeader, readBody, setResponseStatus })) vi.stubGlobal(key, value)
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
    vi.resetModules()
    app.use('/execute', (await import('../../server/api/actions/execute.post')).default)
    app.use('/api/harness-audit', (await import('../../server/api/harness-audit.get')).default)
    app.use('/api/registry', (await import('../../server/api/registry.get')).default)
    app.use('/api/skill-detail', (await import('../../server/api/skill-detail.get')).default)
    app.use('/search', (await import('../../server/api/search.get')).default)
    app.use('/status', (await import('../../server/api/actions/activation-status.get')).default)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Test server did not bind')
    const base = 'http://127.0.0.1:' + address.port
    const body = JSON.stringify({ intent: { kind: 'activateBatch', names: ['sample-helper', 'sample-skill'] }, plan_ref: preview.data.plan_ref })
    const client = request(base + '/execute', { method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } })
    const response = mode === 'deadline' ? once(client, 'response') : null
    client.on('error', () => {})
    client.end(body)
    await vi.waitFor(() => expect(fs.existsSync(marker)).toBe(true), { timeout: 5000, interval: 10 })
    const child = vi.mocked(spawn).mock.results[0]?.value
    expect(child?.exitCode).toBeNull()
    expect(fs.existsSync(path.join(f.root, 'private/local/ui-actions.lock'))).toBe(true)
    const closed = once(child!, 'close')
    if (mode === 'disconnect') {
      const paths = ['/search?q=sample-helper', '/api/registry', '/api/harness-audit', '/api/skill-detail?name=sample-helper']
      const [search, ...reads] = await Promise.all(paths.map(route => fetch(base + route)))
      for (const response of reads) {
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ operation_running: true })
      }
      expect(search!.status).toBe(200)
      expect(await search!.json()).toMatchObject({
        operation_running: true,
        current_operation: { kind: 'activate', status: 'running' },
        results: expect.arrayContaining([expect.objectContaining({ name: 'sample-helper' })])
      })
      expect(child?.exitCode).toBeNull()
      client.destroy()
    }
    else {
      const [reply] = await response!
      expect(reply.statusCode).toBe(202)
      const chunks: Buffer[] = []
      for await (const chunk of reply) chunks.push(chunk)
      const { data } = JSON.parse(Buffer.concat(chunks).toString())
      expect(data.pending).toBe(true)
      const running = await fetch(base + '/status?id=' + data.run_id)
      expect(await running.json()).toMatchObject({ data: { pending: true, items: [{ skill: 'sample-helper', status: 'succeeded' }] } })
    }
    await closed
    const receipts = path.join(f.root, 'private/local/sync-runs')
    const [file] = fs.readdirSync(receipts)
    const saved = JSON.parse(fs.readFileSync(path.join(receipts, file!), 'utf8'))
    expect(saved.outcomes).toEqual([
      { skill: 'sample-helper', status: 'succeeded' },
      mode === 'disconnect' ? { skill: 'sample-skill', status: 'succeeded' }
        : expect.objectContaining({ skill: 'sample-skill', status: 'skipped', error: expect.objectContaining({ code: 'not-run' }) })
    ])
    expect(fs.existsSync(path.join(f.root, 'private/local/ui-actions.lock'))).toBe(false)
    expect(f.run(['registry', 'check']).ok).toBe(true)
    const data = mode === 'disconnect' ? { items: saved.outcomes } : {
      cancelled: true,
      items: [saved.outcomes[0], { ...saved.outcomes[1], status: 'not-run' }]
    }
    expect(f.run(['activate', '--status', saved.id]).data).toMatchObject(data)
    const status = await fetch(base + '/status?id=' + saved.id)
    expect(await status.json()).toMatchObject({ data })
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    for (const { value: child } of vi.mocked(spawn).mock.results) {
      if (child?.exitCode === null && child.signalCode === null) await once(child, 'close')
    }
    fs.rmSync(seed, { recursive: true, force: true })
    f.cleanup()
  }
}, 16000)

it.each([
  [{ kind: 'activateBatch', names: ['sample-skill', 'bad.name'] }, 'invalid-selection', 'bad.name'],
  [{ kind: 'activateBatch', names: ['sample-skill', 'sample-skill'] }, 'duplicate-name', 'sample-skill'],
  [{ kind: 'activateBatch', inbox: 'pending' }, 'invalid-selection', 'pending'],
  [{ kind: 'activateBatch', names: ['sample-skill'], acceptFindings: 'yes' }, 'invalid-selection', 'acceptance'],
  [{ kind: 'otherAction' }, 'unknown-action', 'otherAction'],
  [{ kind: 'activate' }, 'invalid-intent', 'activate'],
] as const)('returns a specific activation input diagnostic for %j', async (intent, code, value) => {
  const fixture = isolatedCli(), seed = createWorkspaceFixture()
  try {
    fs.cpSync(seed, fixture.root, { recursive: true })
    vi.stubEnv('PITBOX_ROOT', fixture.root)
    vi.stubGlobal('createError', (error: object) => Object.assign(new Error(), error))
    vi.resetModules()
    const { actionArgs } = await import('../../server/utils/pitbox')
    await expect(actionArgs(intent)).rejects.toMatchObject({
      statusCode: 400,
      data: { code, message: expect.stringContaining(value) }
    })
  } finally {
    fs.rmSync(seed, { recursive: true, force: true })
    fixture.cleanup()
  }
})

it('passes a reviewed findings acceptance only for named Skills', async () => {
  vi.stubGlobal('createError', (error: object) => Object.assign(new Error(), error))
  vi.resetModules()
  const { actionArgs } = await import('../../server/utils/pitbox')
  expect((await actionArgs({ kind: 'activateBatch', names: ['sample-skill'], acceptFindings: true })).args).toEqual(['activate', '--selection-stdin', '--accept-findings'])
  await expect(actionArgs({ kind: 'activateBatch', library: 'sample-library', acceptFindings: true })).rejects.toMatchObject({ statusCode: 400 })
})
