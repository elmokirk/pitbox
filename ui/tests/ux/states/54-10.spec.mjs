import { expect, open, test } from '../fixture.mjs'

test('probe stays in the dialog while pending and offers a structured failure and retry', async ({ page }) => {
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/agents/probe', async route => {
    await pending
    await route.fulfill({ json: {
      server: 'blocked', clientConnection: 'unknown', error: {
        code: 'agent-probe-timeout', source: 'Local Pitbox server',
        message: 'The server did not respond within 5 seconds.',
        hint: 'Run pitbox doctor in your workspace, then check again.'
      }
    } })
  }, { times: 1 })
  await open(page, '/')
  await expect(page.getByRole('table', { name: 'Skills list' })).toBeVisible()
  const trigger = page.getByRole('button', { name: 'Connect agents', exact: true })
  await trigger.focus()
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Connect your agent' })
  const check = dialog.getByRole('button', { name: 'Check local server', exact: true })
  await expect(check).toBeEnabled()
  await check.press('Enter')
  try {
    await expect(dialog.getByRole('status')).toContainText('Checking local server')
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
  } finally {
    release()
  }
  const error = dialog.getByRole('alert')
  for (const text of ['agent-probe-timeout', 'Local Pitbox server', 'did not respond within 5 seconds', 'Run pitbox doctor']) {
    await expect(error).toContainText(text)
  }
  await expect(check).toBeEnabled()
  await check.press('Enter')
  await expect(dialog.getByRole('status')).toContainText('8 tools advertised')
  await expect(error).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})
