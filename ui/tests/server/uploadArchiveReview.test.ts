import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { isolatedCli, writeSkill } from '../../../tests/fixtures/isolated-cli.mjs'
import { buildZip } from '../../../tests/fixtures/zip.mjs'
import { MAX_UPLOAD } from '../../shared/constants'

let fixture: ReturnType<typeof isolatedCli>
let upload: (event: any) => Promise<{ staged: string[] }>
let preview: (event: any) => Promise<any>
let parts: any[], body: any, contentType = 'multipart/form-data; boundary=fixture', length = '200'
const event: any = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } }
const skill = (name: string) => `---\nname: ${name}\ndescription: Synthetic archive fixture.\n---\n# Instructions\nUse this fixture.\n`

beforeAll(async () => {
  fixture = isolatedCli();fixture.apply(['init', fixture.root])
  const existing = path.join(fixture.base, 'existing');writeSkill(existing, 'existing-tool')
  fixture.apply(['ingest-from', existing])
  for (const [key, value] of Object.entries(fixture.env)) if (value !== undefined) vi.stubEnv(key, value)
  vi.resetModules()
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  vi.stubGlobal('getRequestHeader', (_event: unknown, key: string) => ({ host: '127.0.0.1:4370', origin: 'http://127.0.0.1:4370', 'content-type': contentType, 'content-length': length })[key as 'host'])
  vi.stubGlobal('readMultipartFormData', async () => parts)
  vi.stubGlobal('readBody', async () => body)
  upload = (await import('../../server/api/ingest/upload.post')).default
  preview = (await import('../../server/api/actions/preview.post')).default
}, 30000)
afterAll(() => { vi.unstubAllGlobals();vi.unstubAllEnvs();fixture?.cleanup() })

async function stage(filename: string, data: Buffer) {
  contentType = 'multipart/form-data; boundary=fixture';length = String(data.length + 200)
  parts = [{ name: 'file', filename, data, type: 'application/zip' }]
  return upload(event)
}
async function review(filename: string, rename?: string) {
  contentType = 'application/json';length = '200'
  body = { intent: { kind: 'ingest', source: `ingest/raw/${filename}`, ...(rename ? { rename } : {}) } }
  return preview(event)
}

it('passes a staged .skill through the actual CLI to concrete workspace-name conflicts, then reviews a fresh name', async () => {
  const registry = fs.readFileSync(path.join(fixture.root, 'registry/skills.yaml'))
  expect(await stage('collision.skill', buildZip([{ name: 'SKILL.md', data: skill('existing-tool') }]))).toEqual({ staged: ['collision.skill'] })
  await expect(review('collision.skill')).rejects.toMatchObject({ statusCode: 422, data: { conflicts: { items: [expect.objectContaining({ existing_name: 'existing-tool', role: 'root' })] } } })
  const result = await review('collision.skill', 'fresh-tool')
  expect(result.intent.rename).toBe('fresh-tool');expect(result.plan_ref).toMatch(/^[a-f0-9]{64}$/)
  expect(fs.readFileSync(path.join(fixture.root, 'registry/skills.yaml'))).toEqual(registry)
  expect(fs.existsSync(path.join(fixture.root, 'skills/in-progress/knowledge/fresh-tool'))).toBe(false)
}, 30000)

it.each([
  ['traversal', () => [{ name: '../escape.txt', data: 'escape' }], /unsafe ZIP entry/],
  ['symlink', () => [{ name: 'SKILL.md', data: 'outside', symlink: true }], /symlink/],
  ['entries', () => Array.from({ length: 2001 }, (_, index) => ({ name: `f${index}.txt`, data: 'x' })), /2001 entries \(cap 2000\)/],
  ['bomb', () => [{ name: 'SKILL.md', data: Buffer.alloc(50 * 1024 * 1024 + 1), deflate: true }], /decompressed size exceeds cap 52428800/]
] as const)('refuses %s archives at import review after upload without changing governed files', async (name, entries, message) => {
  const registry = fs.readFileSync(path.join(fixture.root, 'registry/skills.yaml'))
  const filename = `${name}.zip`
  const bytes = buildZip(entries())
  expect(bytes.length).toBeLessThan(MAX_UPLOAD)
  await stage(filename, bytes)
  const error = await review(filename).catch(error => error)
  expect(error.statusCode).toBe(422)
  expect(error.data.errors[0].message).toMatch(message)
  expect(fs.readFileSync(path.join(fixture.root, 'registry/skills.yaml'))).toEqual(registry)
  expect(fs.existsSync(path.join(fixture.root, 'ingest/escape.txt'))).toBe(false)
}, 30000)

it('refuses an upload request above 10 MiB before staging', async () => {
  await expect(stage('oversized.zip', Buffer.alloc(MAX_UPLOAD + 1))).rejects.toMatchObject({ statusCode: 413 })
  expect(fs.existsSync(path.join(fixture.root, 'ingest/raw/oversized.zip'))).toBe(false)
})
