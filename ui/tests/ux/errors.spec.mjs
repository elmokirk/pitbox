import fs from "node:fs"
import { fileURLToPath } from "node:url"
import { test as browserTest } from "@playwright/test"
import { startUi } from "../../../scripts/lib/ui-launcher.mjs"
import { isolatedCli } from "../../../tests/fixtures/isolated-cli.mjs"
import { partialSyncFixture } from '../../../tests/fixtures/54-03-partial-sync.mjs'
import { expect, open, test } from './fixture.mjs'

const codes = JSON.parse(fs.readFileSync(new URL('../../../tests/contracts/error-codes.json', import.meta.url), 'utf8'))
const guide = fs.readFileSync(new URL('../../../docs/site/reference/troubleshooting.md', import.meta.url), 'utf8')
const diagnostics = [...guide.matchAll(/^\| `([^\n`]+)` \| ([^|\n]+) \| ([^|\n]+) \|$/gm)]
  .filter(([, code]) => codes.includes(code))
  .map(([, code, message, hint]) => ({ code, message, hint, skill: 'fixture-external' }))

test('renders the item, reason, next step and code for every pinned diagnostic', async ({ page }) => {
  expect(diagnostics.map(error => error.code).sort()).toEqual([...codes].sort())
  const warning = { type: 'projection-refresh', message: 'Run pitbox registry build --yes to refresh the registry.' }
  await page.route('**/api/actions/execute', route => route.fulfill({
    json: { actions: [], warnings: [warning, warning], errors: diagnostics }
  }))
  await open(page, '/skills/fixture-external')
  await page.getByRole('button', { name: 'Turn off in all agents', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Turn off 1 Skill', exact: true }).click()
  const errors = dialog.getByTestId('action-error-details')
  await expect(errors).toHaveCount(codes.length)
  await expect(dialog.getByText(warning.message, { exact: true })).toHaveCount(1)
  for (const [index, error] of diagnostics.entries()) {
    await expect(errors.nth(index).locator('dd')).toHaveText([error.skill, error.message, error.hint, error.code])
  }
})

browserTest('J6 keeps two completed installs visible beside one failure', async ({ page }, testInfo) => {
  const fixture = isolatedCli()
  const keys = ['HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'PITBOX_DEBUG', 'PITBOX_NPM_CLI_DIR', 'PATH']
  const originalEnv = keys.map(key => [key, process.env[key]])
  let running
  try {
    partialSyncFixture(fixture)
    for (const key of keys) process.env[key] = fixture.env[key]
    running = await startUi({
      workspace: fixture.root, packageDir: fileURLToPath(new URL('../../..', import.meta.url)),
      noOpen: true, print: () => {}
    })
    await open(page, new URL('/packs', running.url).href)
    await page.getByRole('button', { name: 'Actions for fixture-batch', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Manage in agents', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('checkbox', { name: 'fixture-batch: Claude Code', exact: true }).check()
    await dialog.getByRole('button', { name: 'Review changes', exact: true }).click()
    const executed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/actions/execute')
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
    const response = await executed
    expect(response.ok()).toBe(true)
    expect((await response.json()).data.items).toHaveLength(3)
    await expect(dialog).toHaveAccessibleName('Installation results')
    const items = dialog.getByTestId('batch-receipt-item')
    await expect(items).toHaveCount(3)
    const done = items.filter({ has: page.getByText('Done', { exact: true }) })
    await expect(done).toHaveCount(2)
    await expect(dialog.getByText('Some agent changes completed. 1 needs attention.', { exact: true })).toBeVisible()
    await expect(items.getByTestId('install-state-label')).toHaveCount(3)
    await expect(done.getByTestId('lifecycle-badge').first()).toHaveText('Done')
    await expect(done.getByTestId('lifecycle-badge').first()).toHaveClass(/text-success/)
    await expect(done.filter({ hasText: 'fixture-first' })).toBeVisible()
    await expect(done.filter({ hasText: 'fixture-second' })).toBeVisible()
    const failed = items.filter({ hasText: 'Needs attention' })
    await expect(failed.getByTestId('lifecycle-badge')).toHaveText('Needs attention')
    await expect(failed.getByTestId('lifecycle-badge')).toHaveClass(/text-error/)
    await expect(failed.getByText('fixture-missing', { exact: true })).toBeVisible()
    await expect(failed.getByText('Claude Code', { exact: true })).toBeVisible()
    await expect(failed.getByTestId('action-error-details').locator('dd')).toHaveText([
      'The installer did not complete a verified copy.',
      'Open Installations, check the affected agent copy, then preview sync again.',
      'sync-batch-failed'
    ])
    await expect(dialog.getByRole('button', { name: 'Close', exact: true }).filter({ hasText: 'Close' })).toBeEnabled()
    await expect(dialog.getByText('Installations verified', { exact: true })).toHaveCount(0)
    await expect(dialog.getByText(/have no security scan yet/)).toHaveCount(1)
    for (const name of ['fixture-first', 'fixture-missing', 'fixture-second']) {
      await expect(dialog.getByText(/have no security scan yet/)).toContainText(name)
    }
    await expect(items.getByText(/have no security scan yet/)).toHaveCount(0)
    await expect(dialog.getByText(/pitbox scan|Review exact paths/)).toHaveCount(0)
    const columns = await items.evaluateAll(rows => rows.map(row => row.querySelector('[data-testid="install-state-label"]').getBoundingClientRect().left))
    expect(new Set(columns).size).toBe(1)
    const offset = await failed.evaluate(row => row.querySelector('dd').getBoundingClientRect().left - row.querySelector('strong').getBoundingClientRect().left)
    expect(offset).toBeGreaterThanOrEqual(16)
    await captureReceipt(page, dialog, testInfo, 'J6-receipt')
  } finally {
    await running?.stop()
    for (const [key, value] of originalEnv) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    fixture.cleanup()
  }
})

test('shows the mixed update receipt in the update dialog', async ({ page }, testInfo) => {
  const skill = 'fixture-external'
  const diagnostic = {
    skill: 'unavailable-skill', code: 'clone-failed',
    message: 'The source repository could not be read.', hint: 'Check repository access, then check for updates again.'
  }
  const intent = { kind: 'updateAll' }
  const plan_ref = 'a'.repeat(64)
  await page.route(url => url.pathname === '/api/registry', async route => {
    const response = await route.fetch()
    const registry = await response.json()
    registry.skills.find(entry => entry.name === skill).origin_url = 'https://github.com/example/fixture-skills'
    await route.fulfill({ response, json: registry })
  })
  await page.route('**/api/actions/preview', route => route.fulfill({ json: {
    intent, plan_ref, plan: [{ target: skill, changed: true }], warnings: [],
    update: { total: 2, checked: 1, repos: [], errors: [diagnostic] },
    items: [{ skill: diagnostic.skill, status: 'failed', error: diagnostic }]
  } }))
  await page.route('**/api/actions/execute', route => {
    expect(route.request().postDataJSON()).toEqual({ intent, plan_ref })
    return route.fulfill({ json: {
      actions: [{ type: 'update', target: skill, result: 'updated' }], errors: [diagnostic], warnings: [],
      data: { items: [{ skill, status: 'succeeded' }, { skill: diagnostic.skill, status: 'failed', error: diagnostic }] }
    } })
  })
  await open(page, '/')
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Skills refreshed' })).toBeVisible()
  await page.getByRole('button', { name: 'Check for updates' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Check sources' }).click()
  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/registry' && response.ok())
  await dialog.getByRole('button', { name: 'Update & install Active' }).click()
  await refreshed
  await expect(dialog).toHaveAccessibleName('Update results')
  await expect(dialog.getByText(/2 results.*1 error.*0 warnings/)).toHaveCount(0)
  await expect(dialog.getByText('Some Skills were updated. 1 needs attention.', { exact: true })).toBeVisible()
  const items = dialog.getByTestId('batch-receipt-item')
  await expect(items.filter({ hasText: skill }).getByTestId('lifecycle-badge')).toHaveText('Done')
  await expect(items.filter({ hasText: diagnostic.skill }).getByTestId('action-error-details').locator('dd')).toHaveText([
    diagnostic.message, diagnostic.hint, diagnostic.code
  ])
  await expect(dialog.getByRole('button', { name: 'Close', exact: true }).filter({ hasText: 'Close' })).toHaveCount(1)
  await expect(dialog.getByText(/Refreshing your Skills list/)).toHaveCount(0)
  await expect(dialog.getByText(/Check sources, review changes/)).toHaveCount(0)
  await captureReceipt(page, dialog, testInfo, 'update-mixed')
})

async function captureReceipt(page, dialog, testInfo, name) {
  const close = dialog.getByRole('button', { name: 'Close', exact: true }).filter({ hasText: 'Close' })
  await expect(close).toBeEnabled()
  for (const [width, height] of [[1280, 800], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    await expect(close).toBeInViewport()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const image = testInfo.outputPath(`${name}-${width}x${height}.png`)
    await page.screenshot({ path: image, animations: 'disabled' })
    await testInfo.attach(`${name}-${width}x${height}`, { path: image, contentType: 'image/png' })
  }
}
