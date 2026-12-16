// Plan 0.1.1 D1 in the UI, end to end in a browser: only the window that pitbox ui opened can confirm High findings.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test as browserTest } from '@playwright/test'
import { startUi } from '../../../../scripts/lib/ui-launcher.mjs'
import { fixtureWorkspace } from '../../visual/server.mjs'
import { expect, open, test } from '../fixture.mjs'

const packageDir = fileURLToPath(new URL('../../../..', import.meta.url))
const operations = root => {
  const file = path.join(root, 'registry', 'operations.jsonl')
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
}
const tokens = root => {
  const dir = path.join(root, 'private', 'local', 'confirmations')
  return fs.existsSync(dir) ? fs.readdirSync(dir).length : 0
}
// From the grouped Inbox review to the acceptance of the risky Skill's High finding.
async function acceptRisks(page) {
  await page.getByRole('link', { name: 'Review 6 Skills', exact: true }).click()
  await page.getByRole('region', { name: 'Selected skills' }).getByRole('button', { name: 'Activate 6 Skills', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Review the risks', exact: true }).click()
  await dialog.getByRole('button', { name: /^Accept risks and activate \d+ Skills$/ }).click()
  return dialog
}

browserTest('RISK-I2 the window pitbox ui opens confirms High findings as via ui', async ({ page }) => {
  browserTest.setTimeout(180_000)
  const { fixture, env } = await fixtureWorkspace('source-review')
  const saved = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
  const printed = []
  let opened = '', running
  try {
    Object.assign(process.env, env)
    running = await startUi({ workspace: fixture.root, packageDir, print: line => printed.push(line), opener: url => { opened = url } })
    expect(opened).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#pitbox-session=[0-9a-f]{64}$/)
    const secret = opened.split('#pitbox-session=')[1]
    expect(printed.join('\n')).not.toContain(secret)
    const hydrated = () => page.waitForFunction(() => document.getElementById('__nuxt')?.__vue_app__?.$nuxt?.isHydrating === false)
    await page.goto(opened, { waitUntil: 'domcontentloaded' })
    await hydrated()
    await expect.poll(() => new URL(page.url()).hash).toBe('')
    // The same tab keeps the session for the next page, as the owner's window does.
    await page.goto(new URL('/ingest', opened).href, { waitUntil: 'domcontentloaded' })
    await hydrated()
    const dialog = await acceptRisks(page)
    await expect(dialog.getByRole('heading', { name: 'Activation results', exact: true })).toBeVisible({ timeout: 120_000 })
    expect(operations(fixture.root).filter(entry => entry.command === 'activate').at(-1)).toMatchObject({ via: 'ui', inherited: true })
    expect(tokens(fixture.root)).toBe(0)
  } finally {
    await running?.stop()
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value
    await fixture.dispose()
  }
})

test.describe('a window without the session', () => {
  test.use({ fixtureProfile: 'source-review', fixtureSession: false })
  test('RISK-I2 refuses the High-findings decision, says where to confirm, and writes nothing', async ({ page, fixtureUi }) => {
    test.setTimeout(180_000)
    await open(page, '/ingest')
    const dialog = await acceptRisks(page)
    await expect(dialog.getByText(/This window cannot confirm High findings/)).toBeVisible({ timeout: 60_000 })
    await expect(dialog.getByRole('heading', { name: 'Activation results', exact: true })).toHaveCount(0)
    expect(operations(fixtureUi.root).some(entry => entry.command === 'activate')).toBe(false)
  })
})
