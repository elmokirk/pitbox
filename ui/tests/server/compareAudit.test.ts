import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createWorkspaceFixture } from '../../../tests/fixtures/workspace.mjs'
let root: string
const event: any = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } }
beforeEach(() => {
  root = createWorkspaceFixture()
  const home = path.join(root, 'home')
  fs.mkdirSync(home)
  vi.stubEnv('PITBOX_ROOT', root)
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubEnv('CLAUDE_CONFIG_DIR', path.join(home, '.claude'))
  vi.stubEnv('XDG_CONFIG_HOME', path.join(home, '.config'))
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getQuery', () => ({ name: 'sample-skill' }))
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => key === 'host' ? '127.0.0.1:4341' : undefined)
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  vi.resetModules()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
})
it('Compare audits only one of 200 Skills and never writes the global snapshot', async () => {
  const canonical = path.join(root, 'skills/active/meta/sample-skill')
  const manifest = path.join(canonical, 'skill.yaml')
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('dependencies: []', 'dependencies: [{skill: other-0}]'))
  const targets = path.join(root, 'home/.agents/skills')
  fs.mkdirSync(targets, { recursive: true })
  fs.cpSync(canonical, path.join(targets, 'sample-skill'), { recursive: true })
  for (let i = 0; i < 199; i++) {
    const name = 'other-' + i, dir = path.join(root, 'skills/active/meta', name)
    fs.cpSync(canonical, dir, { recursive: true })
    for (const file of ['SKILL.md', 'skill.yaml']) fs.writeFileSync(path.join(dir, file), fs.readFileSync(path.join(dir, file), 'utf8').replaceAll('sample-skill', name))
    fs.cpSync(dir, path.join(targets, name), { recursive: true })
  }
  fs.rmSync(path.join(root, 'skills/active/meta/sample-helper'), { recursive: true })
  const hook = path.join(root, 'guard.mjs')
  fs.writeFileSync(hook, [
    "import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module';",
    "const read=fs.readFileSync;",
    "fs.readFileSync=function(file,...args){ const p=String(file).split(String.fromCharCode(92)).join('/'); if(p.includes('/other-')&&!p.endsWith('/skill.yaml')) throw new Error('Unrelated Skill scanned: '+p); return read(file,...args); };",
    "syncBuiltinESMExports();"
  ].join('\n'))
  vi.stubEnv('NODE_OPTIONS', '--import=' + pathToFileURL(hook).href)
  const file = path.join(root, 'registry/harness-audit.json'), sentinel = '{"previous":"snapshot"}'
  fs.writeFileSync(file, sentinel)
  const before = fs.statSync(file).mtimeMs
  const handler = (await import('../../server/api/harness-audit.get')).default
  const start = performance.now(), result = await handler(event)
  process.stdout.write('Compare 1 of 200 Skills: ' + (performance.now() - start).toFixed(1) + ' ms\n')
  expect(result.skills.map((skill: any) => skill.name)).toEqual(['sample-skill'])
  expect(result.skills[0].copies).toHaveLength(1)
  const api = await import('../../server/utils/pitbox')
  const diff = await api.readCopyDiff({ name: 'sample-skill', path: result.skills[0].copies[0].path })
  expect(diff.skill).toBe('sample-skill')
  expect(diff.counts.changed).toBe(0)
  expect(fs.readFileSync(file, 'utf8')).toBe(sentinel)
  expect(fs.statSync(file).mtimeMs).toBe(before)
  fs.rmSync(file)
  await handler(event)
  expect(fs.existsSync(file)).toBe(false)
}, 30000)
it('refuses invalid Compare names before running an audit', async () => {
  vi.stubGlobal('getQuery', () => ({ name: '../outside' }))
  const handler = (await import('../../server/api/harness-audit.get')).default
  await expect(handler(event)).rejects.toMatchObject({ statusCode: 400 })
  expect(fs.existsSync(path.join(root, 'registry/harness-audit.json'))).toBe(false)
})

it.each(['malformed', 'missing', 'version', 'mirror', 'targets'])('selected %s metadata blocks the real handler and diff with repair guidance', async kind => {
  const canonical = path.join(root, 'skills/active/meta/sample-skill')
  const installed = path.join(root, 'home/.agents/skills/sample-skill')
  fs.cpSync(canonical, installed, { recursive: true })
  const manifest = path.join(canonical, 'skill.yaml'), original = fs.readFileSync(manifest, 'utf8')
  if (kind === 'missing') fs.rmSync(manifest)
  else fs.writeFileSync(manifest, kind === 'malformed' ? 'name: [broken\n' : original.replace(kind === 'version' ? 'version: 1.0.0' : kind === 'targets' ? 'targets: [codex, opencode]' : 'author: example', kind === 'version' ? 'version: invalid' : kind === 'targets' ? 'targets: wrong' : 'author: changed'))
  const file = path.join(root, 'registry/harness-audit.json'), sentinel = '{"previous":"snapshot"}'
  fs.writeFileSync(file, sentinel)
  const before = fs.statSync(file).mtimeMs
  const handler = (await import('../../server/api/harness-audit.get')).default
  const { readCopyDiff } = await import('../../server/utils/pitbox')
  const failure = { statusCode: 422, data: { errors: [expect.objectContaining({ message: expect.stringMatching(/Invalid workspace Skill "sample-skill".*Repair.*pitbox validate/) })] } }
  await expect(handler(event)).rejects.toMatchObject(failure)
  await expect(readCopyDiff({ name: 'sample-skill', path: installed })).rejects.toMatchObject(failure)
  await expect(readCopyDiff({ name: 'sample-skill', path: installed, base: installed })).rejects.toMatchObject(failure)
  expect(fs.readFileSync(file, 'utf8')).toBe(sentinel)
  expect(fs.statSync(file).mtimeMs).toBe(before)
  fs.rmSync(file)
  await expect(handler(event)).rejects.toMatchObject(failure)
  expect(fs.existsSync(file)).toBe(false)
})

it('unrelated invalid metadata and dependencies outside the selection do not break Compare', async () => {
  const canonical = path.join(root, 'skills/active/meta/sample-skill')
  fs.cpSync(canonical, path.join(root, 'home/.agents/skills/sample-skill'), { recursive: true })
  const manifest = path.join(canonical, 'skill.yaml')
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('dependencies: []', 'dependencies: [{skill: sample-helper}]'))
  fs.writeFileSync(path.join(root, 'skills/active/meta/sample-helper/skill.yaml'), 'name: [broken\n')
  const handler = (await import('../../server/api/harness-audit.get')).default
  const result = await handler(event)
  expect(result.skills[0].registry.path).toBe('skills/active/meta/sample-skill')
  const { readCopyDiff } = await import('../../server/utils/pitbox')
  const diff = await readCopyDiff({ name: 'sample-skill', path: result.skills[0].copies[0].path })
  expect(diff.workspace.path).not.toBeNull()
  expect(diff.counts.changed).toBe(0)
  expect(fs.existsSync(path.join(root, 'registry/harness-audit.json'))).toBe(false)
})
