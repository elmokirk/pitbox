import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'

let root: string, home: string
beforeEach(() => {
  root = createWorkspaceFixture()
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'pitbox-budget-'))
  for (const [key, value] of Object.entries({ PITBOX_ROOT: root, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), CLAUDE_CONFIG_DIR: path.join(home, '.claude') })) vi.stubEnv(key, value)
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  vi.resetModules()
})
afterEach(() => {
  vi.unstubAllGlobals(); vi.unstubAllEnvs()
  for (const dir of [root, home]) fs.rmSync(dir, { recursive: true, force: true })
})
const ids = (count: number) => Array.from({ length: count }, (_, index) => index.toString(16).padStart(64, '0'))

it('rejects above the full confirmation budget in actionArgs before any CLI scan', async () => {
  const { actionArgs, adoptionSelectionLimit } = await import('../../server/utils/pitbox')
  const limit = adoptionSelectionLimit()
  expect(limit).toBeGreaterThanOrEqual(400)
  expect(limit).toBeLessThanOrEqual(500)
  const args = await actionArgs({ kind: 'adoptSelected', sourceIds: ids(limit) })
  expect(args.args).toEqual(['adopt', '--all', '--sources', ids(limit).join(','), '--strict'])
  if (limit < 500) await expect(actionArgs({ kind: 'adoptSelected', sourceIds: ids(limit + 1) })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(new RegExp(`${limit}.*smaller batch`, 'i')) })
  expect(fs.existsSync(path.join(root, 'skills/inbox'))).toBe(false)
})

it.skipIf(process.platform !== 'win32')('launches preview and confirmation at the native Windows boundary for short and long spaced owned paths', async () => {
  const { adoptionSelectionLimit, adoptionSelectionArgs } = await import('../../server/utils/pitbox')
  const limits: number[] = []
  for (const folder of ['short', 'long spaced directory '.repeat(5)]) {
    const probe = path.join(home, folder, 'owned cli probe.mjs')
    fs.mkdirSync(path.dirname(probe), { recursive: true })
    fs.writeFileSync(probe, 'console.log(JSON.stringify({ids:process.argv[process.argv.indexOf("--sources")+1].split(",").length,confirmed:process.argv.includes("--yes"),accepted:process.argv.includes("--accept-findings")}))')
    const limit = adoptionSelectionLimit(probe, process.execPath, 'win32')
    limits.push(limit)
    const confirmation = ['--require-plan', '--expect', 'a'.repeat(64), '--yes', '--json']
    const fullCommand = [process.execPath, probe, ...adoptionSelectionArgs(ids(limit), true), ...confirmation]
    const reservedLength = fullCommand.map(token => `"${token}"`).join(' ').length + 1
    expect(reservedLength).toBeLessThanOrEqual(32767)
    if (limit < 500) expect(reservedLength + 65).toBeGreaterThan(32767)
    for (const accepted of [false, true]) {
      for (const suffix of [['--json'], confirmation]) {
        const args = adoptionSelectionArgs(ids(limit), accepted)
        const result = spawnSync(process.execPath, [probe, ...args, ...suffix], { env: process.env, encoding: 'utf8', windowsHide: true, timeout: 10000 })
        expect(result.error).toBeUndefined()
        expect(result.status).toBe(0)
        expect(JSON.parse(result.stdout)).toEqual({ ids: limit, confirmed: suffix === confirmation, accepted })
      }
    }
    expect(adoptionSelectionLimit(probe + 'x'.repeat(65), process.execPath, 'win32')).toBeLessThan(limit)
  }
  expect(limits[1]).toBeLessThan(limits[0]!)
})
