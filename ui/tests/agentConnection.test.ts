import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'
import { connectInstructions, genericStdioConfig, probeAgentServer } from '../server/utils/agentConnection'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))
let child: EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> }
beforeEach(() => {
  vi.useFakeTimers()
  child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(() => true) })
  vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>)
})
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); vi.unstubAllGlobals() })
const response = (id: number, result: unknown) => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
const handshake = () => response(1, { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fixture' } })
function cleaned() {
  expect(child.kill).toHaveBeenCalledWith('SIGKILL')
  expect(child.stdin.destroyed && child.stdout.destroyed && child.stderr.destroyed).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
}

describe('bounded server-only probe', () => {
  it('only handshakes/lists tools and never claims a client connection', async () => {
    const pending = probeAgentServer('/synthetic checkout')
    handshake()
    response(2, { tools: [{ name: 'fixture', inputSchema: { type: 'object' } }] })
    expect(await pending).toEqual({ server: 'ready', clientConnection: 'unknown', toolCount: 1 })
    const sent = child.stdin.read().toString().trim().split('\n').map((line: string) => JSON.parse(line).method)
    expect(sent).toEqual(['initialize', 'notifications/initialized', 'tools/list'])
    expect(spawn).toHaveBeenCalledWith(process.execPath, [path.join('/synthetic checkout', 'scripts', 'mcp-server.mjs')], expect.objectContaining({ shell: false, env: expect.objectContaining({ PITBOX_ROOT: '/synthetic checkout' }) }))
    cleaned()
  })
  it.each(['not JSON\n', '{"jsonrpc":"2.0","id":1,"result":{}}\n', '{"jsonrpc":"2.0","id":1,"error":{"code":1}}\n'])('rejects malformed handshake: %s', async data => {
    const pending = probeAgentServer('/fixture')
    child.stdout.write(data)
    expect(await pending).toMatchObject({ server: 'blocked', clientConnection: 'unknown' })
    cleaned()
  })
  it('keeps raw and encoded agent output out of the structured failure', async () => {
    const supplied = 'C:/fixture home/private?token=synthetic-secret'
    const pending = probeAgentServer('/fixture')
    child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { message: supplied + encodeURIComponent(supplied) } }) + '\n')
    const result = await pending
    expect(result).toMatchObject({ error: { code: 'agent-probe-protocol', message: expect.any(String), hint: expect.any(String) } })
    expect(JSON.stringify(result)).not.toContain(supplied)
    expect(JSON.stringify(result)).not.toContain(encodeURIComponent(supplied))
    cleaned()
  })
  it('rejects malformed tools', async () => {
    const pending = probeAgentServer('/fixture')
    handshake()
    response(2, { tools: [{ name: 'bad' }] })
    expect(await pending).toMatchObject({ server: 'blocked', error: { code: 'agent-probe-protocol', message: 'Invalid server tool list.', hint: expect.any(String) } })
    cleaned()
  })
  it('kills a silent or unterminated response at five seconds', async () => {
    const pending = probeAgentServer('/fixture')
    child.stdout.write('{')
    await vi.advanceTimersByTimeAsync(5000)
    expect(await pending).toMatchObject({ server: 'blocked', error: { code: 'agent-probe-timeout', message: expect.stringContaining('timed out'), hint: expect.any(String) } })
    cleaned()
  })
  it.each(['stdout', 'stderr'] as const)('bounds %s even without a newline', async stream => {
    const pending = probeAgentServer('/fixture')
    child[stream].write(Buffer.alloc(65 * 1024, 120))
    expect(await pending).toMatchObject({ server: 'blocked', error: { code: 'agent-probe-limit', message: expect.stringContaining('limit exceeded'), hint: expect.any(String) } })
    cleaned()
  })
  it.each(['error', 'close'])('cleans up on process %s', async event => {
    const pending = probeAgentServer('/fixture')
    child.emit(event, new Error('synthetic'))
    expect(await pending).toMatchObject({ server: 'blocked' })
    cleaned()
  })
})

describe('client setup', () => {
  it('builds generic stdio configuration with placeholders', () => {
    expect(JSON.parse(genericStdioConfig())).toEqual({
      mcpServers: { pitbox: { type: 'stdio', command: 'node', args: ['<pitbox-package>/scripts/mcp-server.mjs'], env: { PITBOX_ROOT: '<pitbox-workspace>' } } }
    })
  })
  it('returns one-click instructions without resolved machine paths', () => {
    const payload = connectInstructions('codex')
    expect(payload.oneLiner).toBe('pitbox connect codex --json')
    expect(payload.agentPrompt).toContain('pitbox connect codex --json')
    expect(payload.exampleJson).toContain('<pitbox-workspace>')
    expect(JSON.stringify(payload)).not.toMatch(/C:\\\\Users/)
  })
})

describe('local API guards', () => {
  it('serves placeholder generic configuration through the guarded setup API', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: 'localhost:3000' })[key as 'host'])
    const route = (await import('../server/api/agents/setup.get')).default
    const payload = route({ node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as never)
    expect(payload).toHaveProperty('genericStdioJson', genericStdioConfig())
    expect(payload).toHaveProperty('clients.codex.oneLiner', 'pitbox connect codex --json')
    expect(spawn).not.toHaveBeenCalled()
  })
  it('rejects a foreign origin before spawning a probe', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('createError', ({ statusMessage }: { statusMessage: string }) => new Error(statusMessage))
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: 'localhost:3000', origin: 'https://foreign.example', 'content-type': 'application/json', 'content-length': '2' })[key as 'host'])
    const route = (await import('../server/api/agents/probe.post')).default
    const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as never
    await expect(route(event)).rejects.toThrow('Same-origin')
    expect(spawn).not.toHaveBeenCalled()
  })
})
