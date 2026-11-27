import { expect, open, test } from '../fixture.mjs'

async function hold(page, url) {
  let release
  let started = false
  const pending = new Promise(resolve => { release = resolve })
  await page.route(url, async route => {
    const response = await route.fetch()
    started = true
    await pending
    await route.fulfill({ response })
  }, { times: 1 })
  return { release, get started() { return started } }
}

test('Skills waits for installation data before showing the first inventory', async ({ page }) => {
  await open(page, '/ingest')
  const audit = await hold(page, '**/api/harness-audit')
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Skills' }).click()
  const table = page.getByRole('table', { name: 'Skills list' })
  try {
    await expect.poll(() => audit.started, { timeout: 8_000 }).toBe(true)
    await expect(page.getByRole('status').and(page.locator('[aria-busy=true]')).filter({ hasText: 'Loading Skills' })).toBeVisible()
    await expect(table).toBeHidden()
    await expect(page.getByText(/installed in \d+ agents?/)).toBeHidden()
  } finally {
    audit.release()
  }
  const skill = table.getByRole('row').filter({ hasText: 'fixture-active' })
  await expect(skill.getByTestId('lifecycle-badge')).toHaveText('Active')
  await expect(skill.getByTestId('install-state-label').first()).toBeVisible()
})

test('Refresh waits for all data and keeps its result until dismissed', async ({ page }) => {
  await open(page, '/')
  const table = page.getByRole('table', { name: 'Skills list' })
  await expect(table).toBeVisible()
  const packs = await hold(page, '**/api/packs')
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  try {
    await expect(page.getByRole('status').and(page.locator('[aria-busy=true]')).filter({ hasText: 'Refreshing Skills' })).toBeVisible()
    await expect.poll(() => packs.started, { timeout: 8_000 }).toBe(true)
    await expect(table).toBeHidden()
    await expect(page.getByText(/installed in \d+ agents?/)).toBeHidden()
  } finally {
    packs.release()
  }
  await expect(table.getByRole('link', { name: 'fixture-active', exact: true })).toBeVisible()
  const result = page.getByRole('status').filter({ hasText: 'Skills refreshed' })
  await expect(result).toBeVisible()
  await result.getByRole('button', { name: 'Dismiss refresh result' }).click()
  await expect(result).toBeHidden()
})

test('clearing an empty search keeps keyboard focus at the inventory', async ({ page }) => {
  await open(page, '/?q=no-such-fixture-skill')
  await expect(page.getByText('No skills match your search.')).toBeVisible()
  const clear = page.getByRole('button', { name: 'Clear filters', exact: true })
  await clear.focus()
  await expect(clear).toBeFocused()
  const scrollBefore = await page.evaluate(() => window.scrollY)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('table', { name: 'Skills list' })).toBeVisible()
  const search = page.getByRole('searchbox', { name: 'Search skills' })
  await expect(search).toBeFocused()
  await expect(search).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Filters', exact: true })).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore)
})

test('Clear filters restores results after contradictory Status and Library filters', async ({ page }) => {
  await open(page, '/')
  const table = page.getByRole('table', { name: 'Skills list' })
  const status = table.getByRole('button', { name: 'Status column options' })
  await status.click()
  await page.getByRole('checkbox', { name: 'Active', exact: true }).check()
  await page.keyboard.press('Escape')
  await table.getByRole('button', { name: 'Library column options' }).click()
  await page.getByRole('checkbox', { name: 'fixture-library-1', exact: true }).check()
  await expect(page.getByText('No skills match your search.')).toBeVisible()
  await expect(table.getByRole('rowgroup').last().getByRole('row')).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(table.getByRole('link', { name: 'fixture-active', exact: true })).toBeVisible()
})
