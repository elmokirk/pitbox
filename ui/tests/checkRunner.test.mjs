import { describe, expect, it } from 'vitest'
import { runBounded } from '../scripts/check.mjs'

describe('frontend check deadlines', () => {
  it('returns the real exit status without waiting for the deadline', async () => {
    const result = await runBounded(process.execPath, ['-e', 'process.exit(7)'], { timeoutMs: 2000 })
    expect(result).toMatchObject({ code: 7, reason: 'exit' })
    expect(result.elapsedMs).toBeLessThan(2000)
  })
  it('stops a silent process', async () => {
    const result = await runBounded(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeoutMs: 150 })
    expect(result).toMatchObject({ code: 124, reason: 'timeout' })
    expect(result.elapsedMs).toBeLessThan(6000)
  })
  it('bounds inherited child streams as well as the direct child', async () => {
    const code = `require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});setInterval(()=>{},1000)`
    const result = await runBounded(process.execPath, ['-e', code], { timeoutMs: 250 })
    expect(result).toMatchObject({ code: 124, reason: 'timeout' })
    expect(result.elapsedMs).toBeLessThan(6000)
  })
  it('fails promptly if the executable is absent', async () => {
    expect(await runBounded('missing-synthetic-executable', [], { timeoutMs: 2000 })).toMatchObject({ code: 127, reason: 'unavailable' })
  })
  it('caps output instead of retaining an unbounded stream', async () => {
    const result = await runBounded(process.execPath, ['-e', 'process.stdout.write("x".repeat(4096));setInterval(()=>{},1000)'], { timeoutMs: 2000, maxBytes: 128 })
    expect(result).toMatchObject({ code: 125, reason: 'output-limit' })
  })
})
