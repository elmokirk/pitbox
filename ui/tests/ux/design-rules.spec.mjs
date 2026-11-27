import { expect, open, test } from './fixture.mjs'

test('Connect agents shows visible brand names and icons', async ({ page }) => {
  await open(page, '/')
  await page.getByRole('button', { name: 'Connect agents', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect your agent' })
  const brand = dialog.getByRole('img', { name: 'Claude Code', exact: true }).first()
  await expect(brand).toHaveText('Claude Code')
  expect(await brand.evaluate(element => [...element.children].some(child =>
    child.getAttribute('aria-hidden') === 'true' && child.getBoundingClientRect().width > 0))).toBe(true)
})

test('catalog does not expose raw folder paths', async ({ page }) => {
  await open(page, '/?q=fixture-active')
  const table = page.getByRole('table', { name: 'Skills list' })
  await expect(table.getByRole('link', { name: 'fixture-active', exact: true })).toBeVisible()
  const visible = await table.innerText()
  expect(visible).not.toMatch(/(?:[A-Z]:\\|~\/|skills\/active\/)/i)
})

test('installation folder path is provided in a tooltip', async ({ page }) => {
  await open(page, '/audit')
  const trigger = page.getByRole('button', { name: /folder information/i }).first()
  const folderPath = /[\\/]home[\\/].+[\\/]skills/i
  await expect(trigger).toBeVisible()
  expect(await page.getByRole('main').innerText()).not.toMatch(folderPath)
  await trigger.hover()
  await expect(page.getByRole('tooltip')).toContainText(folderPath)
})

test('action footer separates its buttons and the content above it', async ({ page }) => {
  await open(page, '/skills/fixture-active')
  await page.getByRole('button', { name: 'Turn off in all agents', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Turn off Skills in all agents' })
  const button = dialog.getByRole('button', { name: 'Turn off 1 Skill', exact: true })
  await expect(button).toBeEnabled()
  const { gap, margin } = await button.evaluate(element => {
    const style = getComputedStyle(element.parentElement)
    return { gap: Number.parseFloat(style.columnGap), margin: Number.parseFloat(style.marginTop) }
  })
  expect(gap).toBeGreaterThanOrEqual(8)
  expect(margin).toBeGreaterThanOrEqual(12)
})

for (const id of ['lifecycle-badge', 'install-state-label']) {
  test('inventory uses the shared ' + id + ' component', async ({ page }) => {
    await open(page, '/?q=fixture-active')
    const row = page.getByRole('row').filter({ hasText: 'fixture-active' })
    await expect(row).toBeVisible()
    await expect(row.getByTestId(id).first()).toBeVisible({ timeout: 1_000 })
  })
}
