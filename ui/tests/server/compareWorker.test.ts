import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ workers: [] as any[] }))
vi.mock('node:worker_threads', () => ({ Worker: class extends EventEmitter {
  terminate = vi.fn(async () => { this.emit('exit', 1); return 1 })
  constructor(_code: string, public options: any) { super(); state.workers.push(this) }
} }))
vi.mock('../../server/utils/pitbox', () => ({ PACKAGE_ROOT: process.cwd() }))
beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); state.workers = []; vi.stubGlobal('createError', (e: any) => Object.assign(new Error(e.statusMessage), e)) })
afterEach(() => { state.workers.forEach(w => w.emit('exit', 0)); vi.useRealTimers(); vi.restoreAllMocks() })
const tick = async () => { await Promise.resolve(); await Promise.resolve() }
it('times out queued comparisons before admission and removes them', async () => {
 const { compareWorker } = await import('../../server/utils/compare-worker')
 const first = compareWorker([], undefined).catch(e => e); await tick()
 state.workers[0].terminate.mockImplementation(async () => 1)
 await vi.advanceTimersByTimeAsync(1000)
 const queued = compareWorker([], undefined).catch(e => e); await tick()
 await vi.advanceTimersByTimeAsync(59000); expect((await first).statusCode).toBe(504)
 await vi.advanceTimersByTimeAsync(1000); expect((await queued).statusCode).toBe(504)
 expect(state.workers).toHaveLength(1)
 state.workers[0].emit('exit',1)
 const next=compareWorker([],undefined,undefined,true); await tick()
 expect(state.workers).toHaveLength(2)
 state.workers[1].emit('message',{verified:true}); await next
})
it.each([['changed', 409], ['failed', 500], ['malformed', 500]])('maps %s safely', async (kind, code) => {
 vi.spyOn(console, 'error').mockImplementation(() => {})
 const { compareWorker } = await import('../../server/utils/compare-worker')
 const result = compareWorker([], undefined).catch(e => e); await tick()
 state.workers[0].emit('message', kind === 'malformed' ? { files: 'bad' } : { error: kind })
 expect((await result).statusCode).toBe(code)
 expect(state.workers[0].options.resourceLimits.maxOldGenerationSizeMb).toBeGreaterThan(0)
})
it('returns cancellation separately from timeout and releases only at worker exit', async () => {
 const { compareWorker } = await import('../../server/utils/compare-worker')
 const controller = new AbortController()
 const result = compareWorker([],undefined,controller.signal).catch(e=>e); await tick()
 controller.abort(); expect((await result).statusCode).toBe(499)
 expect(state.workers[0].terminate).toHaveBeenCalledTimes(1)
})

it.each([{hunks:[{}]}, {hunks:['x'.repeat(524289)]}, {binary:'yes'}, {lines_added:-1}, {mtime_compared:[]}])('rejects malformed consumed file fields',async fields=>{
 const {compareWorker}=await import('../../server/utils/compare-worker')
 const result=compareWorker([],undefined).catch(e=>e); await tick()
 state.workers[0].emit('message',{files:[{path:'SKILL.md',status:'changed',...fields}],counts:{added:0,removed:0,changed:1,same:0},truncated:false,hunks_omitted:false,total_changed_lines:0,newer:null})
 expect((await result).statusCode).toBe(500)
})
