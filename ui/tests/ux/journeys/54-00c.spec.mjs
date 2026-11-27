import path from 'node:path'
import { expect, open, test } from '../fixture.mjs'
import { countClicks } from './clicks.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const reviewUrl = '/?lifecycle=inbox&group=library&review=1'
const group = (page, index) => button(page, 'fixture-library-' + index)
const memberNames = index => Array.from({ length: 20 }, (_, offset) => 'fixture-candidate-' + index + '-' + String(offset + 1).padStart(2, '0'))
const groups = page => page.getByRole('button', { name: /^fixture-library-\d+$/ })
const tab = (scope, name) => scope.getByRole('tab', { name, exact: true })

test('J1 add a staged archive to Inbox and show its receipt', async ({ page }, info) => {
  const click = countClicks(info)
  await open(page, '/')
  await click(page.getByRole('link', { name: 'Add skill', exact: true }), 'Add skill')
  await click(tab(page, 'Uploaded files'), 'Uploaded files')
  await click(button(page, 'Review import'), 'Review import')
  const dialog = page.getByRole('dialog')
  await click(button(dialog, 'Confirm changes'), 'Confirm changes')
  await expect(dialog.getByRole('status').filter({ hasText: /0 errors/ })).toBeVisible()
})

test('J8 offers a library-level activation review', async ({ page }) => {
  await open(page, reviewUrl)
  await group(page, 1).click()
  await expect(page.getByRole('table', { name: 'Skills list' }).first()).toBeVisible()
  await expect(button(page, 'Review all 20 Skills')).toBeVisible()
})

test('J8 activates all filtered Skills from the Skills list', async ({ page }, info) => {
  test.setTimeout(150_000)
  const click = countClicks(info)
  await open(page, '/?q=fixture-candidate-1-')
  const filtered = page.getByRole('checkbox', { name: 'Select all 20 filtered Skills' })
  await expect(filtered).toBeVisible()
  await page.waitForLoadState('networkidle')
  await click(filtered, 'Select all 20 filtered Skills')
  await click(button(page, 'Actions for selected skills'), 'Actions for selected skills')
  await click(page.getByRole('menuitem', { name: /^Activate selected/ }), 'Activate selected')
  const dialog = page.getByRole('dialog', { name: 'Activate Skills', exact: true })
  const execution = page.waitForResponse(response => new URL(response.url()).pathname === '/api/actions/execute', { timeout: 90_000 })
  await click(button(dialog, 'Activate 20 Skills'), 'Confirm activation')
  const response = await execution
  expect(response.status(), await response.text()).toBe(200)
  const receipt = page.getByRole('dialog', { name: 'Action results', exact: true })
  await expect(receipt.getByRole('status').filter({ hasText: /20 results.*0 errors/ })).toBeVisible({ timeout: 90_000 })
  const items = receipt.getByRole('list', { name: 'Item results' }).getByRole('listitem')
  await expect(items).toHaveCount(20)
  for (const name of memberNames(1)) await expect(items.filter({ hasText: name }).getByText('Done', { exact: true })).toBeVisible()
})

for (const [library, next] of [[1, 2], [5, 4]]) {
  test('J8 reviews and activates library ' + library + ' of five in three clicks', async ({ page }, info) => {
    test.setTimeout(150_000)
    const click = countClicks(info)
    await open(page, reviewUrl)
    await expect(groups(page)).toHaveText([1, 2, 3, 4, 5].map(index => 'fixture-library-' + index))
    const capture = library === 1 && process.env.PITBOX_INBOX_CAPTURE_DIR
    if (capture) {
      await expect(page.getByRole('heading', { level: 1, name: 'Inbox review' })).toBeVisible()
      await expect(page.getByRole('searchbox', { name: 'Search skills' })).toBeVisible()
    }
    if (capture) await page.screenshot({ path: path.join(capture, '54-05-inbox-collapsed-1280x800.png') })
    await click(group(page, library), 'Expand library')
    await expect(page.getByRole('table', { name: 'Skills list' })).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Select fixture-library-' + library, exact: true })).toBeVisible()
    await expect(page.getByRole('table').getByRole('checkbox', { name: /^Select fixture-candidate/ })).toHaveCount(20)
    for (const name of memberNames(library)) await expect(page.getByRole('checkbox', { name: 'Select ' + name, exact: true })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: /^Library/ })).toHaveCount(0)
    if (capture) await page.screenshot({ path: path.join(capture, '54-05-inbox-expanded-1280x800.png') })
    await click(button(page, 'Review all 20 Skills'), 'Review library activation')
    const dialog = page.getByRole('dialog', { name: 'Activate Skills', exact: true })
    const confirm = button(dialog, 'Activate 20 Skills')
    await expect(confirm).toBeInViewport()
    await expect(button(dialog, 'Cancel')).toBeInViewport()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await click(confirm, 'Confirm activation')
    const result = page.getByRole('dialog')
    await expect(result.getByRole('status').filter({ hasText: /20 results.*0 errors/ })).toBeVisible({ timeout: 90_000 })
    const items = result.getByRole('list', { name: 'Item results' }).getByRole('listitem')
    await expect(items).toHaveCount(20)
    for (const name of memberNames(library)) await expect(items.filter({ hasText: name }).getByText('Done', { exact: true })).toBeVisible()
    await button(result, 'Close').last().click()
    await expect(groups(page)).toHaveText([1, 2, 3, 4, 5].filter(index => index !== library).map(index => 'fixture-library-' + index))
    await expect(group(page, next)).toBeFocused()
    expect(info.annotations.filter(entry => entry.type === 'journey-click')).toHaveLength(3)
  })
}

for (const [library, next] of [[1, 2], [5, 4]]) {
  test('J8 returns keyboard focus after activating the selection in library ' + library, async ({ page }) => {
    test.setTimeout(150_000)
    await open(page, reviewUrl)
    const selected = page.getByRole('checkbox', { name: 'Select fixture-library-' + library, exact: true })
    await selected.press('Space')
    await expect(selected).toBeChecked()
    await button(page, 'Activate selected').press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Activate Skills', exact: true })
    await button(dialog, 'Activate 20 Skills').press('Enter')
    const receipt = page.getByRole('dialog', { name: 'Action results', exact: true })
    await expect(receipt.getByRole('status').filter({ hasText: /20 results.*0 errors/ })).toBeVisible({ timeout: 90_000 })
    await button(receipt, 'Close').last().press('Enter')
    await expect(receipt).toBeHidden()
    await expect(group(page, library)).toHaveCount(0)
    await expect(group(page, next)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(group(page, next)).toHaveAttribute('aria-expanded', 'true')
  })
}

test('J8 group and row selection stay independent of disclosure', async ({ page }) => {
  await open(page, reviewUrl)
  const group = page.getByRole('checkbox', { name: 'Select fixture-library-2', exact: true })
  const disclosure = button(page, 'fixture-library-2')
  await group.focus()
  await group.press('Space')
  await expect(group).toBeChecked()
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByText('20 selected', { exact: true })).toBeVisible()
  await disclosure.press('Enter')
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
  const member = page.getByRole('checkbox', { name: 'Select fixture-candidate-2-01', exact: true })
  await expect(member).toBeChecked()
  await member.uncheck()
  await expect(group).toHaveAttribute('aria-checked', 'mixed')
  await expect(page.getByText('19 selected', { exact: true })).toBeVisible()
  const activate = button(page, 'Review all 20 Skills')
  await activate.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Activate Skills', exact: true })
  await expect(button(dialog, 'Activate 20 Skills')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(activate).toBeFocused()
  await expect(disclosure).toHaveText('fixture-library-2')
  await button(page, 'Activate selected').click()
  await expect(button(dialog, 'Activate 19 Skills')).toBeVisible()
  await expect(dialog.getByText('fixture-candidate-2-01', { exact: true })).toHaveCount(0)
  await expect(dialog.getByText('fixture-candidate-2-02', { exact: true })).toBeVisible()
})

test('J3 deactivation shows Off after its visible receipt', async ({ page }, info) => {
  const click = countClicks(info)
  await open(page, '/ingest')
  await expect(page.getByRole('link', { name: 'To review 100', exact: true })).toBeVisible()
  await open(page, '/skills/fixture-external')
  await click(button(page, 'Turn off in all agents'), 'Turn off in all agents')
  const dialog = page.getByRole('dialog')
  await click(button(dialog, 'Turn off 1 Skill'), 'Turn off 1 Skill')
  await expect(dialog.getByRole('status').filter({ hasText: /0 errors/ })).toBeVisible()
  await click(button(dialog, 'Close').last(), 'Close receipt')
  await expect(page.getByText('Off', { exact: true })).toBeVisible()
  await open(page, '/ingest')
  await expect(page.getByRole('link', { name: 'To review 100', exact: true })).toBeVisible()
  expect(info.annotations.filter(entry => entry.type === 'journey-click')).toHaveLength(3)
})

test.describe('single-library Inbox', () => {
  test.use({ fixtureProfile: 'single-library' })

  test('completes review and focuses the next action when the library disappears', async ({ page }) => {
    test.setTimeout(150_000)
    await open(page, reviewUrl)
    await expect(groups(page)).toHaveCount(1)
    await group(page, 1).click()
    await button(page, 'Review all 20 Skills').click()
    const dialog = page.getByRole('dialog')
    await button(dialog, 'Activate 20 Skills').click()
    await expect(dialog.getByRole('status').filter({ hasText: /20 results.*0 errors/ })).toBeVisible({ timeout: 90_000 })
    await button(dialog, 'Close').last().click()
    await expect(page.getByText('Inbox review complete', { exact: true })).toBeVisible()
    const back = page.getByRole('link', { name: 'Back to Inbox' })
    await expect(back).toBeFocused()
    await back.press('Enter')
    await expect(page).toHaveURL(/\/ingest$/)
  })
})

test('shows each item and the summary for mixed activation outcomes', async ({ page }) => {
  await open(page, reviewUrl)
  await group(page, 1).click()
  await page.getByRole('checkbox', { name: 'Select fixture-candidate-1-01', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Select fixture-candidate-1-02', exact: true }).check()
  await button(page, 'Activate selected').click()
  const dialog = page.getByRole('dialog')
  const error = { code: 'plan-stale', message: 'The Skill changed.', hint: 'Review a fresh activation plan.' }
  await page.route('**/api/actions/execute', route => route.fulfill({ json: {
    plan: [], actions: [{ type: 'activate', target: 'fixture-candidate-1-01', result: 'active' }],
    warnings: [], errors: [error], data: { items: [
      { skill: 'fixture-candidate-1-01', status: 'succeeded' },
      { skill: 'fixture-candidate-1-02', status: 'failed', error },
    ] },
  } }))
  await button(dialog, 'Activate 2 Skills').click()
  await expect(dialog.getByRole('status').filter({ hasText: /^1 activated, 1 needs attention\b/ })).toBeVisible()
  await expect(dialog.getByText('Action failed', { exact: true })).toHaveCount(0)
  const items = dialog.getByRole('list', { name: 'Item results' }).getByRole('listitem')
  await expect(items).toHaveCount(2)
  await expect(items.filter({ hasText: 'fixture-candidate-1-01' }).getByText('Done', { exact: true })).toBeVisible()
  await expect(items.filter({ hasText: 'fixture-candidate-1-02' }).getByText('Needs attention', { exact: true })).toBeVisible()
})
