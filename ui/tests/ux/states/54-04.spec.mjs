import { expect, open, test } from '../fixture.mjs'

test('Import keeps review controls disabled while the current selection is checked', async ({ page }) => {
  let release
  const waiting = new Promise(resolve => { release = resolve })
  await page.route('**/api/actions/preview', async route => {
    await waiting
    await route.continue()
  }, { times: 1 })
  await open(page, '/skills/import')
  await page.getByRole('checkbox', { name: 'Select fixture-installed' }).check()
  await page.getByRole('button', { name: 'Review selected Skills', exact: true }).click()
  try {
    await expect(page.getByRole('status').filter({ hasText: /Checking 1 Skill/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add 1 Skill to Inbox' })).toBeDisabled()
    await expect(page.getByRole('table')).toHaveCount(0)
  } finally {
    release()
  }
  const confirm = page.getByRole('button', { name: 'Add 1 Skill to Inbox' })
  await expect(confirm).toBeEnabled()
  await confirm.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /fixture-installed.*Added to Inbox/ })).toBeVisible()
})
