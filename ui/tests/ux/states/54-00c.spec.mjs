import { expect, open, test } from '../fixture.mjs'

test('empty candidate search explains the result and gives a recovery action', async ({ page }) => {
  await open(page, '/ingest')
  await page.getByRole('tab', { name: 'Review candidates' }).click()
  await page.getByRole('searchbox', { name: 'Search candidates' }).fill('no-such-fixture-skill')
  await expect(page.getByText(/No candidates match/)).toBeVisible()
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(page.getByRole('link', { name: 'fixture-candidate-1-01', exact: true })).toBeVisible()
})

test('execution keeps the modal open and shows progress while the request is pending', async ({ page }) => {
  await open(page, '/skills/fixture-active')
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/actions/execute', async route => {
    await pending
    await route.abort()
  })
  await page.getByRole('button', { name: 'Turn off in all agents' }).click()
  const dialog = page.getByRole('dialog', { name: 'Turn off Skills in all agents' })
  try {
    await dialog.getByRole('button', { name: 'Turn off 1 Skill' }).click()
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true }).last()).toBeDisabled()
    await expect(dialog.getByRole('status').filter({ hasText: /applying|running|executing/i })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
  } finally {
    release()
  }
})
