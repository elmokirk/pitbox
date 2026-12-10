import path from 'node:path'
import { expect, open, test } from '../fixture.mjs'

test.describe('whole Inbox activation', () => {
  test.use({ fixtureProfile: 'clean-inbox-scale' })

  test('activates all 320 selected Inbox Skills in one operation', async ({ page }) => {
    test.setTimeout(240_000)
    await open(page, '/?review=1')
    const preview = page.waitForRequest(request => new URL(request.url()).pathname === '/api/actions/preview')
    await page.getByRole('region', { name: 'Selected skills' }).getByRole('button', { name: 'Activate 320 Skills', exact: true }).click()
    const intent = (await preview).postDataJSON().intent
    expect(intent.kind).toBe('activateBatch')
    expect(intent.names).toHaveLength(320)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Activate 320 Skills', exact: true }).click()
    await expect(dialog.getByRole('status').filter({ hasText: 'Applying changes' })).toBeVisible()
    await expect(dialog.getByRole('heading', { name: 'Activation results', exact: true })).toBeVisible({ timeout: 180_000 })
    await expect(dialog.getByRole('list', { name: 'Item results' }).getByText('Done', { exact: true })).toHaveCount(320)
  })
})

test('polls a longer activation and shows the shared partial summary and all three outcomes', async ({ page }) => {
  await open(page, '/?review=1')
  await page.getByRole('region', { name: 'Selected skills' }).getByRole('button', { name: 'Clear', exact: true }).click()
  await page.getByRole('button', { name: 'skills.example/fixture-library-1', exact: true }).click()
  const names = ['fixture-candidate-1-01', 'fixture-candidate-1-02', 'fixture-candidate-1-03']
  for (const name of names) await page.getByRole('checkbox', { name: 'Select ' + name, exact: true }).check()
  await page.getByRole('button', { name: 'Activate 3 Skills', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const run_id = '1e5b0604-023d-4785-9a05-6d51af20d540'
  const failed = { code: 'failed', message: 'The Skill could not be activated.', hint: 'Review a fresh activation plan.' }
  const skipped = { code: 'not-run', message: 'Activation stopped before this Skill was attempted.', hint: 'Review the remaining Skills in Inbox before trying again.' }
  let finishPoll
  const pending = new Promise(resolve => { finishPoll = resolve })
  await page.route('**/api/actions/execute', route => route.fulfill({ status: 202, json: { data: { run_id, pending: true } } }))
  await page.route('**/api/actions/activation-status?*', async route => {
    expect(new URL(route.request().url()).searchParams.get('id')).toBe(run_id)
    await pending
    return route.fulfill({ json: {
      actions: [{ type: 'activate', target: names[0], result: 'active' }], warnings: [], errors: [failed, skipped], data: { run_id, items: [
        { skill: names[0], status: 'succeeded' }, { skill: names[1], status: 'failed', error: failed }, { skill: names[2], status: 'skipped', error: skipped }
      ] }
    } })
  })
  await dialog.getByRole('button', { name: 'Activate 3 Skills', exact: true }).click()
  try { await expect(dialog.getByRole('status').filter({ hasText: 'Applying changes' })).toBeVisible() }
  finally { finishPoll() }
  await expect(dialog.getByRole('status').filter({ hasText: /^1 activated, 2 need attention\b/ })).toBeVisible()
  const items = dialog.getByRole('list', { name: 'Item results' }).getByRole('listitem')
  await expect(items).toHaveCount(3)
  for (const [index, label] of ['Done', 'Needs attention', 'Not run'].entries()) {
    await expect(items.filter({ hasText: names[index] }).getByText(label, { exact: true })).toBeVisible()
  }
  await expect(items.last()).toContainText('not-run')
  const capture = process.env.PITBOX_INBOX_CAPTURE_DIR
  if (capture) for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await page.screenshot({ path: path.join(capture, `54-RC-fix2-partial-${width}x800.png`), animations: 'disabled' })
  }
})
