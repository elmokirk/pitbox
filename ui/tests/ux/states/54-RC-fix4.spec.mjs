import { expect, open, test } from '../fixture.mjs'

const reviewUrl = '/?review=1'
const busyError = {
  code: 'workspace-busy', message: 'Another Pitbox operation is using the workspace.',
  hint: 'Wait for it to finish, then retry.',
}
const repairHint = 'Repair the workspace first'

for (const width of [1280, 1440]) {
  test(`default Skills columns keep row actions in view at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await open(page, '/')
    const table = page.getByRole('table', { name: 'Skills list' })
    await expect(table.locator('thead th')).toHaveText([
      '', 'Name', 'Declared author', 'Verified owner', 'Version', 'Status', 'Installations', 'Bundle', 'Prefix', 'Source date', 'Actions',
    ])
    const actions = table.getByRole('button', { name: 'Actions for fixture-active', exact: true })
    await expect(actions).toBeInViewport({ ratio: 1 })
    await actions.click()
    await expect(page.getByRole('menuitem', { name: 'Manage in agents', exact: true })).toBeVisible()
  })
}

test('repairs the automatically stored provenance default while preserving a custom layout', async ({ page }) => {
  await open(page, '/')
  const table = page.getByRole('table', { name: 'Skills list' })
  const oldDefault = ['name', 'author', 'source_owner', 'lifecycle', 'installations', 'library', 'prefix', 'source_date']
  await page.evaluate(columns => localStorage.setItem('skill-table-columns', JSON.stringify({ version: 1, columns })), oldDefault)
  await open(page, '/')
  await expect(table.getByRole('columnheader', { name: 'Version' })).toBeVisible()
  await page.getByRole('button', { name: 'Choose table columns' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Version', exact: true }).click()
  await open(page, '/')
  await expect(table.getByRole('columnheader', { name: 'Version' })).toHaveCount(0)
  await expect(table.getByRole('columnheader', { name: 'Verified owner' })).toBeVisible()
})

async function expectBlockedToolbar(page, names = ['Add a source', 'Check for updates', 'Skills list actions']) {
  for (const name of names) {
    const button = page.getByRole('button', { name, exact: true })
    await expect(button).toBeDisabled()
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await button.locator('..').hover()
    await expect(page.getByRole('tooltip')).toHaveText(repairHint)
  }
  await expect(page.getByRole('button', { name: 'Retry', exact: true }).first()).toBeEnabled()
  await expect(page.getByRole('link', { name: 'Inbox', exact: true })).toBeEnabled()
}

test.describe('legacy workspace actions', () => {
  test.use({ fixtureProfile: 'legacy-layout' })

  test('disables workspace controls and shows the deep-link error immediately', async ({ page }) => {
    let previews = 0
    page.on('request', request => { if (request.url().includes('/api/actions/')) previews++ })
    await open(page, '/')
    await expect(page.getByRole('main').getByRole('alert').filter({ hasText: 'legacy-layout' })).toBeVisible()
    await expectBlockedToolbar(page)
    await open(page, '/skills/fixture-active?manage=1')
    await expect(page.getByTestId('action-error-details')).toContainText('legacy-layout')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(previews).toBe(0)
  })
})

test('a busy workspace blocks Inbox review and a forced action until Retry succeeds', async ({ page }) => {
  await open(page, reviewUrl)
  const review = page.getByRole('region', { name: 'Selected skills' }).getByRole('button', { name: 'Activate 100 Skills', exact: true })
  await expect(review).toBeEnabled()
  const refresh = /\/api\/harness-audit\?refresh=1$/
  await page.route(refresh, route => route.fulfill({ status: 503, json: { data: busyError } }))
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  const alert = page.getByRole('main').getByRole('alert').filter({ hasText: busyError.code })
  await expect(alert).toBeVisible()
  await expectBlockedToolbar(page, ['Add a source'])
  await expect(review).toBeDisabled()
  let previews = 0
  await page.route('**/api/actions/preview', route => { previews++; return route.abort() })
  await review.dispatchEvent('click')
  const details = alert.getByTestId('action-error-details')
  await expect(details).toContainText(busyError.code)
  await expect(details).toContainText(busyError.hint)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(previews).toBe(0)
  await page.unroute(refresh)
  await alert.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(alert).toHaveCount(0)
  await expect(review).toBeEnabled()
})
