import { expect, open, test } from '../fixture.mjs'

// AC7 (ADR-004): a Source with 180 Skills pages inside its group and installs through chunked reviewed plans with one receipt.
test.use({ fixtureProfile: 'large-source' })

test('pages and searches inside a 180-Skill Source and installs it in reviewed chunks of 100', async ({ page }) => {
  test.setTimeout(420_000)
  await open(page, '/?review=1')
  const title = 'acme/big-library'
  const counts = page.getByLabel(new RegExp(`^${title}: `))
  await expect(counts).toHaveText('180 selected / 180 matching / 180 in Inbox')

  // Paging inside the group keeps the catalog page size.
  await page.getByRole('button', { name: title, exact: true }).click()
  const rows = page.getByRole('table', { name: 'Skills list' }).getByRole('row')
  await expect(rows).toHaveCount(51)
  const pager = page.getByRole('navigation', { name: `Pages of ${title}` })
  await expect(pager).toContainText('1 / 4')
  await pager.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByRole('link', { name: 'big-skill-051', exact: true })).toBeVisible()

  // A filtered group checkbox selects only matching rows and says so.
  await page.getByRole('searchbox', { name: `Search in ${title}` }).fill('big-skill-17')
  await expect(page.getByText('The Source checkbox selects only the 10 Skills matching the search.')).toBeVisible()
  await page.getByRole('checkbox', { name: `Select 10 Skills matching the search in ${title}`, exact: true }).uncheck()
  await expect(counts).toHaveText('170 selected / 10 matching / 180 in Inbox')
  await page.getByRole('checkbox', { name: `Select 10 Skills matching the search in ${title}`, exact: true }).check()
  await expect(counts).toHaveText('180 selected / 10 matching / 180 in Inbox')

  // Activate all 180, then install them through two reviewed plans of up to 100 names.
  await page.getByRole('region', { name: 'Selected skills' }).getByRole('button', { name: 'Activate 180 Skills', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Activate 180 Skills', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Activation results', exact: true })).toBeVisible({ timeout: 240_000 })
  const reads = []
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/manage-state') reads.push(new URL(request.url()).searchParams.get('names').split(',').length) })
  await dialog.getByRole('button', { name: 'Install in agents', exact: true }).click()
  const all = dialog.getByRole('checkbox', { name: 'All 180 Skills: General agents', exact: true })
  await all.check()
  expect(reads).toEqual([100, 80])
  const previews = []
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/actions/preview') previews.push(request.postDataJSON().intent) })
  await dialog.getByRole('button', { name: 'Review changes', exact: true }).click()
  await expect(dialog.getByTestId('chunked-review')).toContainText('180 Skill changes are reviewed in 2 plans of up to 100 Skills', { timeout: 120_000 })
  expect(previews.map(intent => [intent.kind, intent.names.length])).toEqual([['manageInstall', 100], ['manageInstall', 80]])
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  const results = dialog.getByRole('list', { name: 'Item results' }).getByText('Done', { exact: true })
  await expect(results).toHaveCount(180, { timeout: 240_000 })
})
