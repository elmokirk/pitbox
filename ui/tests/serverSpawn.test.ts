import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap(entry => entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)])

describe('server routes', () => {
  it('spawn only the Node binary, never a model CLI', () => {
    const spawns: string[] = []
    for (const file of files(fileURLToPath(new URL('../server', import.meta.url)))) {
      const text = readFileSync(file, 'utf8')
      for (const [, first] of text.matchAll(/\bspawn(?:Sync)?\(\s*([^,]+),/g)) spawns.push(first!.trim())
      expect(text, file).not.toMatch(/--print|\bclaude\.(?:exe|cmd)\b/)
    }
    expect(spawns.length).toBeGreaterThan(0)
    expect(new Set(spawns)).toEqual(new Set(['process.execPath']))
  })
})

it('keeps exactly the shipped API routes, each guarded before any work', () => {
  const dir = fileURLToPath(new URL('../server/api/', import.meta.url))
  const routes = files(dir).map(file => file.slice(dir.length).replaceAll('\\', '/')).sort()
  expect(routes).toEqual([
    'actions/activation-status.get.ts', 'actions/execute.post.ts', 'actions/preview.post.ts', 'adoption/catalog.get.ts', 'adoption/compare.get.ts', 'agents/probe.post.ts', 'agents/setup.get.ts',
    'diff.get.ts', 'doctor.get.ts', 'duplicate-audit.get.ts', 'harness-audit.get.ts', 'ingest.get.ts', 'ingest/upload.post.ts',
    'manage-state.get.ts', 'operations.get.ts', 'operations/cancel.post.ts', 'packs.get.ts', 'packs/detail.get.ts', 'registry.get.ts', 'requests.get.ts', 'requests/detail.get.ts',
    'search.get.ts', 'skill-detail.get.ts', 'skill-file.get.ts', 'skill-files.get.ts', 'trigger-audit.get.ts'
  ])
  for (const route of routes) expect(readFileSync(join(dir, route), 'utf8'), route).toMatch(/defineEventHandler\((?:async )?event => \{\s*localOnly\(event(?:, true(?:, (?:256|2 \* 1024 \* 1024(?:, ACTION_SIZE_HINT)?))?)?\)/)
})
