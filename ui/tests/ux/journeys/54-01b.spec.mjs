import { expect, open, test } from '../fixture.mjs'

test('Pack installation explains the excluded Off Skill and can review an eligible member', async ({ page }) => {
  await open(page, '/packs')
  const intent = { kind: 'packCreate', name: 'fixture-pack', members: ['fixture-off-a', 'fixture-active'] }
  const headers = { origin: new URL(page.url()).origin }
  const preview = await page.request.post('/api/actions/preview', { headers, data: { intent } })
  expect(preview.ok()).toBe(true)
  const { plan_ref } = await preview.json()
  const receipt = await page.request.post('/api/actions/execute', { headers, data: { intent, plan_ref } })
  expect(receipt.ok()).toBe(true)
  expect((await receipt.json()).errors).toEqual([])
  await open(page, '/packs')
  await page.getByRole('button', { name: 'Actions for fixture-pack' }).click()
  await page.getByRole('menuitem', { name: 'Manage in agents' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('fixture-off-a is excluded because it is Off.')).toBeVisible()
  await expect(dialog.getByText('Open fixture-off-a and choose Turn on, then review the Pack again. (off-skill)')).toBeVisible()
  await expect(dialog.getByRole('row', { name: /fixture-off-a/ })).toHaveCount(0)
  const active = dialog.getByRole('row', { name: /fixture-active/ })
  await active.getByRole('checkbox', { name: /General agents/i }).check()
  await dialog.getByRole('button', { name: 'Review changes' }).click()
  await expect(dialog.getByRole('heading', { name: 'Installations', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Confirm', exact: true })).toBeEnabled()
  await expect(dialog.getByText('fixture-off-a is excluded because it is Off.')).toBeVisible()
})

test('Off Reader turns the Skill on through a reviewed plan', async ({ page }) => {
  await open(page, '/skills/fixture-off-a')
  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Turn on Skill fixture-off-a without installing it')).toBeVisible()
  await dialog.getByRole('button', { name: 'Confirm changes', exact: true }).click()
  await expect(dialog).toHaveAccessibleName('Activation results')
  await expect(dialog.getByRole('status').filter({ hasText: 'All Skills were activated' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  const heading = page.locator('.reader-heading').filter({ has: page.getByRole('heading', { name: 'fixture-off-a', exact: true }) })
  await expect(heading.getByRole('button', { name: 'Manage in agents', exact: true })).toBeVisible()
})
