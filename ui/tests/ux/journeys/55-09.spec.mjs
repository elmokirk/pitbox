import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { acquireLock } from '../../../../scripts/lib/concurrency.mjs'
import { startOperation, trackOperation } from '../../../../scripts/lib/operations.mjs'
import { expect, open, test } from '../fixture.mjs'

test('a concurrent write leaves search usable and points blocked writes to Operations', async ({ page, fixtureUi }) => {
  await open(page, '/skills/fixture-active')
  const turnOff = page.getByRole('button', { name: 'Turn off in all agents' })
  await turnOff.click()
  const confirm = page.getByRole('dialog').getByRole('button', { name: /Turn off/ })
  await expect(confirm).toBeEnabled()
  const local = path.join(fixtureUi.root, 'private', 'local')
  await mkdir(local, { recursive: true })
  let release
  let ready
  const finish = new Promise(resolve => { release = resolve })
  const started = new Promise(resolve => { ready = resolve })
  const write = trackOperation(async () => {
    const lock = acquireLock(path.join(local, 'ui-actions.lock'), { command: 'activate' })
    if (lock.locked) throw new Error('Could not lock the fixture workspace')
    startOperation(fixtureUi.root, 'activate', 'Activating fixture Skills', 1, {}, lock)
    await writeFile(path.join(local, 'fixture-write'), 'written')
    ready()
    await finish
  })()
  try {
    await Promise.race([started, write])
    const competingWrite = page.waitForResponse(response => response.url().endsWith('/api/actions/execute'))
    await confirm.click()
    expect((await competingWrite).status()).toBe(503)
    await expect(page.locator('[data-slot="description"]').filter({ hasText: /Follow it in Operations/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(turnOff).toBeDisabled()
    const notice = page.getByRole('status').filter({ hasText: /Results may change/ })
    await expect(notice).toContainText('Activating fixture Skills')
    const reason = turnOff.locator('..')
    await page.keyboard.press('Escape')
    await page.getByRole('link', { name: 'All skills' }).focus()
    for (let step = 0; step < 30 && !await reason.evaluate(node => node === document.activeElement); step++) {
      await page.keyboard.press('Tab')
    }
    await expect(reason).toBeFocused()
    await expect(reason).toHaveAccessibleDescription(/Activating fixture Skills is running \(0\/1, estimating time left\).*Available when it finishes/)
    await turnOff.locator('..').hover()
    await expect(page.getByRole('tooltip')).toContainText('Activating fixture Skills')
    await page.getByRole('link', { name: 'All skills' }).click()
    const searchResponse = page.waitForResponse(response => response.url().includes('/api/search?'))
    await page.getByRole('searchbox', { name: 'Search skills' }).fill('fixture-active')
    expect(await (await searchResponse).json()).toMatchObject({ operation_running: true })
    await expect(page.getByRole('link', { name: 'fixture-active', exact: true })).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: /Results may change/ })).toContainText('Activating fixture Skills')
    const operations = page.getByRole('button', { name: /Operations.*Running/ })
    await expect(operations).toBeVisible()
    await expect(operations).toHaveAccessibleDescription(/Available when it finishes/)
    await expect(page.getByRole('button', { name: 'Actions for fixture-active', exact: true }).locator('..')).toHaveAttribute('tabindex', '-1')
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await page.getByRole('combobox', { name: 'Status' }).click()
    await page.getByRole('option', { name: 'Active', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Filters 1' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'fixture-active', exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'fixture-active', exact: true }).click()
    await expect(turnOff).toBeDisabled()
    await open(page, '/audit/fixture-active')
    await expect(page.getByText('Installed copy to review', { exact: true })).toBeVisible()
    await expect(page.getByText('Installed copies unavailable')).toHaveCount(0)
    for (const route of ['/packs', '/audit', '/ingest']) {
      await open(page, route)
      await expect(notice).toContainText('Activating fixture Skills')
    }
    await open(page, '/skills/fixture-active')
    await expect(turnOff).toBeDisabled()
  } finally {
    release()
    await write
  }
  await expect(turnOff).toBeEnabled()
  await expect(page.getByText(/Results may change/)).toHaveCount(0)
})

test('a server restart releases the controls on the open page', async ({ page }) => {
  const running = {
    id: '00000000-0000-4000-8000-000000000001', label: 'Updating Skills', kind: 'update --all',
    status: 'running', done: 1, total: 3, done_items: ['fixture-active'], eta_seconds: 12
  }
  let state = { current_operation: running, last_operation: null }
  await page.route('**/api/operations', route => route.fulfill({ json: state }))
  await open(page, '/skills/fixture-active')
  const turnOff = page.getByRole('button', { name: 'Turn off in all agents' })
  await expect(turnOff).toBeDisabled()
  await expect(page.getByText(/Results may change/)).toBeVisible()
  state = { current_operation: null, last_operation: { ...running, status: 'interrupted' } }
  await expect(turnOff).toBeEnabled()
  await expect(page.getByText(/Results may change/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Operations.*Interrupted/ })).toBeVisible()
})
