import { expect, open, test } from '../fixture.mjs'

async function expectBrand(brand) {
  await expect(brand).toBeVisible()
  await expect(brand.locator('[aria-hidden="true"]').first()).toBeVisible()
}

test('catalog uses branded agent marks and links to Inbox', async ({ page }) => {
  await open(page, '/')
  await expect(page.getByRole('link', { name: 'Inbox', exact: true })).toBeVisible()
  const table = page.getByRole('table', { name: 'Skills list' })
  const active = table.getByRole('row').filter({ has: page.getByRole('link', { name: 'fixture-active', exact: true }) })
  await expectBrand(active.getByRole('img', { name: 'General agents', exact: true }))
})

test('the installation matrix pairs agent names with visible marks', async ({ page }) => {
  await open(page, '/audit')
  const matrix = page.getByRole('region', { name: 'Agent installation matrix' })
  const headings = matrix.getByRole('columnheader')
  await expect(headings.getByRole('img', { name: 'General agents', exact: true })).toHaveText('Agents')
  const agents = headings.getByRole('img')
  expect(await agents.count()).toBeGreaterThan(0)
  for (const brand of await agents.all()) {
    await expectBrand(brand)
    await expect(brand).toHaveText(/\S/)
  }
})

test('the guide names Off and displays marks for the agents it describes', async ({ page }) => {
  await open(page, '/')
  await page.getByRole('button', { name: 'Guide and status legend', exact: true }).click()
  const guide = page.getByRole('dialog', { name: 'Guide and status legend' })
  await expect(guide.getByText('Off', { exact: true })).toBeVisible()
  await guide.getByRole('tab', { name: 'Agents and folders' }).click()
  for (const name of ['Claude Code', 'General agents', 'Codex', 'Cursor', 'GitHub Copilot', 'OpenCode', 'Pi']) {
    await expectBrand(guide.getByRole('img', { name, exact: true }).first())
  }
})
