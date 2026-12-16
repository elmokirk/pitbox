import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { createCaptureWorkspace } from '../../../tests/fixtures/workspaces/visual.mjs'
import { startFixtureUi } from './server.mjs'

async function snapshot(root) {
  const files = await readdir(root, { recursive: true, withFileTypes: true })
  return Object.fromEntries(await Promise.all(files.filter(file => file.isFile()).map(async file => {
    const absolute = path.join(file.parentPath, file.name)
    return [path.relative(root, absolute), await readFile(absolute)]
  })))
}

test('built instances use distinct ports and close their listeners', async () => {
  const first = await startFixtureUi()
  let second
  try {
    second = await startFixtureUi()
    assert.notEqual(first.baseURL, second.baseURL)
    for (const { baseURL } of [first, second]) {
      assert.notEqual(new URL(baseURL).port, '4370')
      const response = await fetch(baseURL, { signal: AbortSignal.timeout(20_000) })
      assert.equal(response.status, 200)
      assert.match(await response.text(), /fixture-(?:active|candidate)/)
    }
  } finally {
    await Promise.all([first.dispose(), second?.dispose()])
  }
  for (const { baseURL } of [first, second]) {
    await assert.rejects(fetch(baseURL, { signal: AbortSignal.timeout(3_000) }), /fetch failed/)
  }
})

for (const [profile, size] of [['standard', 105], ['large', 500]]) {
  test(`${profile} workspace has ${size} reproducible Skill manifests`, async () => {
    const first = await createCaptureWorkspace(profile)
    const second = await createCaptureWorkspace(profile)
    try {
      const files = await snapshot(first.root)
      assert.deepEqual(files, await snapshot(second.root))
      const manifests = Object.entries(files)
        .filter(([name]) => name.endsWith('skill.yaml'))
        .map(([name, bytes]) => [name, bytes.toString('utf8')])
      assert.equal(manifests.length, size)
      for (let sourceNo = 1; sourceNo <= 5; sourceNo++) {
        const members = manifests.filter(([file, data]) => file.split(path.sep).length === 5 && data.includes(`bundle: fixture-source-${sourceNo}\n`))
        assert.equal(members.length, 20)
        for (const [file, data] of members) {
          const lifecycle = file.split(path.sep)[1]
          assert.equal(lifecycle, 'inbox')
          assert.ok(data.includes(`lifecycle: ${lifecycle}\n`))
        }
      }
      assert.equal(manifests.filter(([, data]) => data.includes('enabled: false')).length, 2)
      assert.ok(manifests.some(([, data]) => data.includes('origin: first-party')))
      assert.ok(manifests.some(([, data]) => data.includes('origin_url: https://example.org/')))
      assert.ok(manifests.some(([, data]) => !data.includes('provenance_meta:')))
    } finally {
      await Promise.all([first.dispose(), second.dispose()])
    }
  })
}
