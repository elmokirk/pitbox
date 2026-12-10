import { expect, open, test } from '../fixture.mjs'

for (const [view, row] of [
  ['Skills', 'Installations of fixture-active'],
  ['Installations', 'Agent installation matrix']
]) {
  test(`shows snapshot feedback once above the rows on ${view}`, async ({ page }) => {
    await page.route(url => url.pathname === '/api/harness-audit', async route => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...await response.json(), stale: true } })
    })
    await open(page, '/ingest')
    await page.getByRole('link', { name: view, exact: true }).click()
    await expect(page.getByText('Older snapshot · Previous result', { exact: true })).toHaveCount(1)
    const table = page.getByRole(view === 'Skills' ? 'group' : 'region', { name: row, exact: true })
    await expect(table).toBeVisible()
    await expect(table).not.toContainText('Previous result')
  })
}
