import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

let root: string
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: vi.fn((binary, args, options) => actual.spawn(binary, [path.join(root, 'scripts', 'skillctl.mjs'), ...args.slice(1)], options)) }
})
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'ui-utf8-'))
  await mkdir(path.join(root, 'scripts'), { recursive: true })
  // Emit one multi-byte character split across two stdout writes.
  await writeFile(path.join(root, 'scripts/skillctl.mjs'), `
const body = Buffer.from(JSON.stringify({ schema_version: 1, command: 'search', ok: true, plan: [], actions: [], errors: [], warnings: [], data: { text: 'caf\u00e9 \u65e5\u672c' } }))
const cut = body.indexOf(0xc3) + 1
if (process.env.TEST_CLI_ERROR) {
  console.log(JSON.stringify({ schema_version: 1, command: process.argv.slice(2).filter(a => !a.startsWith('--')).join(' '), ok: false, plan: [], actions: [], warnings: [], errors: [{ message: process.env.TEST_CLI_ERROR }] }))
  process.exit(1)
}
if (process.env.TEST_CLI_HINT) {
  console.log(JSON.stringify({ schema_version: 1, command: 'search', ok: false, plan: [], actions: [], warnings: [], errors: [{
    code: 'legacy-layout',
    message: 'Legacy workspace layout found.',
    hint: '<b>Move</b> ' + process.env.PITBOX_ROOT + '/skills.\\u0000\\n' + 'x'.repeat(1300)
  }] }))
  process.exit(1)
}
if (process.env.TEST_FAIL_PATH) {
  const message = 'cannot read ' + process.env.PITBOX_ROOT + '/x and ' + process.env.TEST_HOME + '/y'
  console.log(JSON.stringify({ schema_version: 1, command: 'search', ok: false, plan: [], actions: [], warnings: [], data: null, errors: [{ message }] }))
  process.exit(1)
}
process.stdout.write(body.subarray(0, cut))
setTimeout(() => process.stdout.write(body.subarray(cut)), 50)
`)
  await mkdir(path.join(root, 'registry'), { recursive: true })
  await writeFile(path.join(root, 'registry/skills.yaml'), 'product: pitbox\nskills: []\n')
  process.env.PITBOX_ROOT = root
  vi.stubGlobal('createError', ({ statusCode, statusMessage, data }: { statusCode: number; statusMessage: string; data?: unknown }) => Object.assign(new Error(statusMessage), { statusCode, data }))
  vi.resetModules()
})
afterAll(async () => { delete process.env.PITBOX_ROOT; vi.unstubAllGlobals(); if (root) await rm(root, { recursive: true, force: true }) })

describe('runSkillctl stdout decoding', () => {
  it('keeps multi-byte characters intact when a chunk boundary splits them', async () => {
    const { runSkillctl } = await import('../server/utils/pitbox')
    const response = await runSkillctl(['search', 'x', '--json'])
    expect(response.data?.text).toBe('café 日本')
  })
})

describe('runSkillctl error messages', () => {
  it('forwards a bounded plain-text CLI repair hint with the reason and code', async () => {
    vi.stubEnv('TEST_CLI_HINT', '1')
    try {
      const { runSkillctl } = await import('../server/utils/pitbox')
      await expect(runSkillctl(['search', 'x', '--json'])).rejects.toMatchObject({
        data: { errors: [{
          code: 'legacy-layout',
          message: 'Legacy workspace layout found.',
          hint: ('Move workspace/skills. ' + 'x'.repeat(1300)).slice(0, 1200)
        }] }
      })
    } finally { vi.unstubAllEnvs() }
  })

  it('redacts workspace and home prefixes before forwarding', async () => {
    const { homedir } = await import('node:os')
    process.env.TEST_FAIL_PATH = '1'
    process.env.TEST_HOME = homedir()
    try {
      const { runSkillctl } = await import('../server/utils/pitbox')
      const failure = await runSkillctl(['search', 'x', '--json']).catch(error => error)
      expect(failure.data.errors[0].message).toBe('cannot read <workspace>/x and ~/y')
    } finally {
      delete process.env.TEST_FAIL_PATH
      delete process.env.TEST_HOME
    }
  })
})

describe('argument-bearing CLI failure envelopes', () => {
  it.each([
    { args: ['activate', 'pitbox', '--json'], message: 'Only an existing governed inbox Skill can be activated', statusCode: 422 },
    { args: ['sync', 'nope', '--json'], message: 'Unknown skill: nope', statusCode: 422 },
    { args: ['sync', 'demo', '--yes', '--expect', 'b'.repeat(64), '--json'], message: 'Plan changed; request a fresh JSON preview', statusCode: 409 }
  ])('forwards $message', async ({ args, message, statusCode }) => {
    process.env.TEST_CLI_ERROR = message
    try {
      const { runSkillctl } = await import('../server/utils/pitbox')
      await expect(runSkillctl(args)).rejects.toMatchObject({ statusCode, message: expect.stringContaining('refresh and preview again'), data: { errors: [{ message }] } })
    } finally { delete process.env.TEST_CLI_ERROR }
  })
})
