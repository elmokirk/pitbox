import { expect, open, test } from '../fixture.mjs'

for (const failed of [false, true]) {
  test(`Check sources shows its spinner until ${failed ? 'failure' : 'success'}`, async ({ page }, testInfo) => {
    await page.route(url => url.pathname === '/api/registry', async route => {
      const response = await route.fetch()
      const registry = await response.json()
      registry.skills.find(skill => skill.name === 'fixture-active').origin_url = 'https://github.com/example/skills'
      await route.fulfill({ response, json: registry })
    })
    let release
    let intent
    const pending = new Promise(resolve => { release = resolve })
    await page.route('**/api/actions/preview', async route => {
      intent = route.request().postDataJSON()
      await pending
      if (failed) {
        await route.fulfill({ status: 502, json: { data: {
          code: 'clone-failed', message: 'The source could not be reached.', hint: 'Check the connection and try again.'
        } } })
        return
      }
      await route.fulfill({ json: {
        intent: { kind: 'updateAll' }, plan_ref: 'a'.repeat(64), plan: [], warnings: [],
        update: { total: 1, checked: 1, repos: ['example/skills'], errors: [] }
      } })
    })
    await open(page, '/')
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Skills refreshed' })).toBeVisible()
    await page.getByRole('button', { name: 'Check for updates' }).click()
    const dialog = page.getByRole('dialog', { name: 'Update Skills from their sources' })
    const check = dialog.getByRole('button', { name: 'Check sources', exact: true })
    const status = dialog.getByRole('status').filter({ hasText: 'Checking 1 sources' })
    const spinner = status.locator('[aria-hidden="true"].motion-safe\\:animate-spin')
    await expect(spinner).toBeHidden()
    try {
      await check.click()
      await expect(spinner).toBeVisible()
      await expect.poll(() => intent).toEqual({ intent: { kind: 'updateAll' } })
      await expect(check).toBeDisabled()
      if (!failed) {
        for (const width of [1280, 1440]) {
          await page.setViewportSize({ width, height: 800 })
          await dialog.screenshot({ path: testInfo.outputPath(`check-sources-${width}.png`) })
        }
      }
      await expect(spinner).toBeVisible()
    } finally {
      release()
    }
    await expect(dialog.getByText(failed ? 'The source could not be reached.' : 'All 1 Skills match their sources', { exact: !failed })).toBeVisible()
    await expect(spinner).toBeHidden()
    await expect(status).toBeHidden()
    await expect(dialog.getByRole('button', { name: failed ? 'Check sources' : 'Check again', exact: true })).toBeEnabled()
  })
}

test('Connect agents labels a transport interruption as incomplete', async ({ page }) => {
  await page.route('**/api/agents/probe', route => route.abort())
  await open(page, '/')
  await page.getByRole('button', { name: 'Connect agents', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect your agent' })
  const check = dialog.getByRole('button', { name: 'Check local server', exact: true })
  await check.click()
  await expect(dialog.getByRole('status')).toContainText('Server check incomplete')
  await expect(dialog.getByRole('status')).toContainText('Agent connection unknown')
  await expect(dialog.getByRole('alert')).toContainText('agent-probe-unavailable')
  await expect(check).toBeEnabled()
})
