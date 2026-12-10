import { rmdir } from 'node:fs/promises'
import path from 'node:path'
import { expect, open, test } from '../fixture.mjs'

const catalogs = [
  ['Skills', '/'],
  ['Inbox review', '/?review=1'],
]

test.describe('legacy workspace recovery', () => {
  test.use({ fixtureProfile: 'legacy-layout' })

  for (const [title, url] of catalogs) {
    test(`${title} shows the CLI repair steps and recovers on Retry`, async ({ page, fixtureUi }) => {
      await open(page, url)
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      const alert = page.getByRole('main').getByRole('alert').filter({ hasText: 'legacy-layout' })
      const details = alert.getByTestId('action-error-details')
      await expect(details).toContainText('Workspace')
      await expect(details).toContainText(/legacy|former/i)
      await expect(details).toContainText(/Move raw drops.*ingest\/raw.*pitbox validate/)
      await expect(page.getByRole('status').filter({ hasText: 'Loading Skills' })).toHaveCount(0)

      await rmdir(path.join(fixtureUi.root, 'skills/in-progress/inbox'))
      await rmdir(path.join(fixtureUi.root, 'skills/in-progress'))
      await alert.getByRole('button', { name: 'Retry', exact: true }).click()
      await expect(alert).toHaveCount(0)
      if (title === 'Skills') await expect(page.getByRole('link', { name: 'fixture-active', exact: true })).toBeVisible()
      else await expect(page.getByRole('button', { name: 'skills.example/fixture-library-1', exact: true })).toBeVisible()
    })
  }

  for (const url of ['/ingest', '/packs', '/audit', '/audit/fixture-active', '/skills/fixture-active', '/skills/import']) {
    test(`${url} also offers recovery for the legacy workspace`, async ({ page }) => {
      await open(page, url)
      const alert = page.getByRole('main').getByRole('alert').filter({ hasText: 'legacy-layout' }).first()
      await expect(alert.getByTestId('action-error-details')).toContainText('pitbox validate')
      await expect(alert.getByRole('button', { name: 'Retry', exact: true })).toBeEnabled()
    })
  }
})

const failures = [
  [503, 'workspace-busy', 'Another Pitbox operation is using the workspace.', 'Wait for it to finish, then retry.'],
  [422, 'lock-io', 'Pitbox could not access the workspace lock.', 'Check access to the workspace lock directory and retry.'],
  [409, 'stale-bundle', 'A Skill bundle changed while Pitbox was reading it.', 'Retry to load the current bundle.'],
]

for (const [title, url] of catalogs) {
  test(`${title} recovers from busy, inaccessible, and changing workspaces`, async ({ page }) => {
    await open(page, '/ingest')
    for (const [status, code, message, hint] of failures) {
      const matcher = /\/api\/harness-audit(?:\?.*)?$/
      await page.route(matcher, route => route.fulfill({ status, json: { data: { code, message, hint } } }))
      await page.getByRole('link', { name: url === '/' ? 'Skills' : /^Review \d+ Skills$/, exact: true }).click()
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      const alert = page.getByRole('main').getByRole('alert').filter({ hasText: code })
      await expect(alert.getByTestId('action-error-details')).toContainText(message)
      await expect(alert.getByTestId('action-error-details')).toContainText(hint)
      await expect(page.getByRole('status').filter({ hasText: 'Loading Skills' })).toHaveCount(0)
      await page.unroute(matcher)
      await alert.getByRole('button', { name: 'Retry', exact: true }).click()
      await expect(alert).toHaveCount(0)
      await open(page, '/ingest')
    }
  })
}

test('Import keeps the complete catalog visible during the refresh after adding Skills', async ({ page }) => {
  await open(page, '/skills/import')
  let releaseRefresh
  const refreshing = new Promise(resolve => { releaseRefresh = resolve })
  let refreshStarted = false
  await page.route('**/api/registry?refresh=1', async route => {
    refreshStarted = true
    await refreshing
    await route.continue()
  }, { times: 1 })
  await page.getByRole('checkbox', { name: 'Select fixture-installed' }).check()
  await page.getByRole('button', { name: 'Review selected Skills', exact: true }).click()
  await page.getByRole('button', { name: 'Add 1 Skill to Inbox' }).click()
  await expect(page.getByRole('heading', { name: '1 Skill added to Inbox' })).toBeVisible()

  let release
  const delayed = new Promise(resolve => { release = resolve })
  let requested = false
  await page.route('**/api/adoption/catalog', async route => {
    requested = true
    await delayed
    await route.continue()
  }, { times: 1 })
  await page.getByRole('button', { name: 'Import more' }).click()
  try {
    await expect.poll(() => refreshStarted).toBe(true)
    await expect.poll(() => requested).toBe(true)
    await expect(page.getByRole('status').filter({ hasText: 'Refreshing installed Skills' })).toBeVisible()
    await expect(page.getByRole('row', { name: /fixture-installed/ })).toContainText('Ready')
    await expect(page.getByRole('checkbox', { name: 'Select fixture-installed' })).toBeDisabled()
  } finally {
    releaseRefresh()
    release()
  }
  await expect(page.getByRole('status').filter({ hasText: 'Refreshing installed Skills' })).toHaveCount(0)
  await expect(page.getByRole('row', { name: /fixture-installed/ }).getByRole('link', { name: 'Open Skill' })).toBeVisible()
})

test('Returning to Import keeps the last complete catalog through an incomplete refresh', async ({ page }) => {
  await open(page, '/skills/import')
  const skill = page.getByRole('checkbox', { name: 'Select fixture-installed' })
  await expect(skill).toBeEnabled()
  await page.getByRole('link', { name: 'Skills', exact: true }).click()
  await page.route('**/api/adoption/catalog', route => route.fulfill({
    json: { catalog_version: 1, complete: false, units: [], discovery_errors: [] },
  }), { times: 1 })
  await page.getByRole('button', { name: 'Skills list actions' }).click()
  await page.getByRole('menuitem', { name: 'Bring installed Skills', exact: true }).click()
  const alert = page.getByRole('alert').filter({ hasText: 'discovery-incomplete' })
  await expect(alert).toBeVisible()
  await expect(skill).toBeVisible()
  await expect(skill).toBeDisabled()
  await alert.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(alert).toHaveCount(0)
  await expect(skill).toBeEnabled()
})
