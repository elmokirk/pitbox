import { expect, open, test } from '../fixture.mjs'

test('shows progress after reload and opens the cancelled result from the toast', async ({ page }) => {
  const running = {
    id: '00000000-0000-4000-8000-000000000001', label: 'Update Skills', kind: 'update --all',
    status: 'running', done: 1, total: 3, done_items: ['first-skill'], eta_seconds: 12
  }
  let state = { current_operation: running, last_operation: null }
  await page.route('**/api/operations', route => route.fulfill({ json: state }))
  await page.route('**/api/operations/cancel', route => {
    expect(route.request().postDataJSON()).toEqual({ id: running.id })
    state = { current_operation: null, last_operation: {
      ...running, status: 'cancelled', recovery_command: 'pitbox update --all --check'
    } }
    return route.fulfill({ json: { requested: true } })
  })
  await open(page, '/')
  await page.reload()
  await page.getByRole('button', { name: /Operations.*1\/3/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('About 12 sec left')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel operation' }))
    .toHaveAccessibleDescription('Finishes the current item and keeps completed ones.')
  await dialog.getByRole('button', { name: 'Cancel operation' }).click()
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(page.getByText('Update results', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View results' }).click()
  await expect(dialog.getByText('Cancelled', { exact: true })).toBeVisible()
  await dialog.getByText('Completed items (1)').click()
  await expect(dialog.getByText('first-skill')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Copy command' })).toBeVisible()
})

test('shows an interrupted result after reconnecting to the server', async ({ page }) => {
  await page.route('**/api/operations', route => route.fulfill({ json: {
    current_operation: null,
    last_operation: {
      id: '00000000-0000-4000-8000-000000000001', label: 'Update Skills', kind: 'update --all',
      status: 'interrupted', done: 1, total: 3, done_items: ['first-skill'],
      recovery_command: 'pitbox update --all --check'
    }
  } }))
  await open(page, '/')
  await page.getByRole('button', { name: /Operations.*Interrupted/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Update results' })
  await expect(dialog.getByText('Interrupted', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Copy command' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel operation' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Operations.*Interrupted/ })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Check for updates again' }).click()
  await expect(page.getByRole('dialog', { name: 'Update Skills from their sources' })).toBeVisible()
})

test('closes the update dialog while the tracked write continues', async ({ page }) => {
  const skill = 'fixture-active'
  const intent = { kind: 'updateAll' }
  const plan_ref = 'b'.repeat(64)
  let operation = null
  let completed = null
  let finish
  const pending = new Promise(resolve => { finish = resolve })
  await page.route(url => url.pathname === '/api/registry', async route => {
    const response = await route.fetch()
    const registry = await response.json()
    registry.skills.find(entry => entry.name === skill).origin_url = 'https://github.com/example/fixture-skills'
    await route.fulfill({ response, json: registry })
  })
  await page.route('**/api/operations', route => route.fulfill({
    json: { current_operation: operation, last_operation: completed }
  }))
  await page.route('**/api/actions/preview', route => route.fulfill({ json: {
    intent, plan_ref, plan: [{ target: skill, changed: true }], warnings: [],
    update: { total: 1, checked: 1, repos: [], errors: [] }
  } }))
  await page.route('**/api/actions/execute', async route => {
    operation = {
      id: '00000000-0000-4000-8000-000000000001', label: 'Update Skills', kind: 'update --all',
      status: 'running', done: 0, total: 1, done_items: [], eta_seconds: 10
    }
    await pending
    completed = { ...operation, status: 'succeeded', done: 1, done_items: [skill], completed_installations: [{ skill, target: 'agents' }] }
    operation = null
    await route.fulfill({ json: { actions: [], warnings: [], errors: [], data: {} } })
  })
  await open(page, '/')
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Skills refreshed' })).toBeVisible()
  await page.getByRole('button', { name: 'Check for updates' }).click()
  const dialog = page.getByRole('dialog', { name: 'Update Skills from their sources' })
  try {
    await dialog.getByRole('button', { name: 'Check sources' }).click()
    await dialog.getByRole('button', { name: 'Update & install Active' }).click()
    await expect(dialog.getByText('About 10 sec left', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).filter({ hasText: 'Close' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: /Operations.*0\/1/ })).toBeVisible()
  } finally { finish() }
  await page.getByRole('button', { name: 'View results' }).click()
  const result = page.getByRole('dialog', { name: 'Update results' })
  await expect(result.getByText('Installed copies refreshed: 1', { exact: true })).toBeVisible()
  await result.getByText('Completed items (1)', { exact: true }).click()
  await expect(result.getByText(skill, { exact: true })).toBeVisible()
})

test('keeps the exact installation load toast title during and after its entrance', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.route('**/api/manage-state?*', route => route.fulfill({ status: 503, json: {
    data: { code: 'workspace-busy', message: 'Another write is running.', hint: 'Follow it in Operations.' }
  } }))
  await open(page, '/')
  await page.getByRole('button', { name: 'Actions for fixture-active', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Manage in agents', exact: true }).click()
  const title = page.locator('[data-slot="title"]').filter({ hasText: 'Load agent installations' })
  await expect(title).toHaveText('Load agent installations')
  await expect(title).toBeVisible()
  const toast = page.locator('[data-state="open"]').filter({ has: title }).last()
  const screenshot = { animations: 'allow', mask: [toast.locator('[data-slot=progress]')], maxDiffPixelRatio: 0.02 }
  await page.waitForTimeout(50)
  await expect(toast).toHaveScreenshot('installation-load-toast-50ms.png', screenshot)
  await page.waitForTimeout(350)
  await expect(toast).toHaveScreenshot('installation-load-toast-400ms.png', screenshot)
  expect(await title.evaluate(node => getComputedStyle(node.closest('[data-state="open"]')).animationName)).toBe('none')
  expect(await title.evaluate(node => ({ text: node.textContent, children: node.childElementCount })))
    .toMatchObject({ text: 'Load agent installations' })
})

test('polls slowly at idle, pauses while hidden and reports lost connectivity', async ({ page }) => {
  let count = 0
  let disconnected = false
  await page.addInitScript(() => {
    window.pitboxTestHidden = false
    Object.defineProperty(document, 'hidden', { get: () => window.pitboxTestHidden })
    Math.random = () => 0
  })
  await page.route('**/api/operations', async route => {
    count++
    if (disconnected) await route.fulfill({ status: 503 })
    else await route.fulfill({ json: { current_operation: null, last_operation: null } })
  })
  async function visibility(hidden) {
    await page.evaluate(value => {
      window.pitboxTestHidden = value
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  }
  await page.clock.install()
  await open(page, '/')
  await expect.poll(() => count).toBe(1)
  await page.clock.fastForward(2000)
  expect(count).toBe(1)
  await visibility(true)
  await page.clock.fastForward(20000)
  expect(count).toBe(1)
  disconnected = true
  await visibility(false)
  const lost = page.getByText('Connection lost, retrying', { exact: true })
  await expect(lost).toBeVisible({ timeout: 8000 })
  expect(count).toBe(4)
  disconnected = false
  await page.clock.fastForward(5000)
  await expect(lost).toBeHidden()
})

test('shows failed item reasons and codes in the stored operation result', async ({ page }) => {
  await page.route('**/api/operations', route => route.fulfill({ json: {
    current_operation: null,
    last_operation: {
      id: '00000000-0000-4000-8000-000000000001', label: 'Update Skills', kind: 'update --all',
      status: 'partial', done: 2, total: 2, done_items: ['first-skill'],
      errors: [{ skill: 'second-skill', code: 'update-failed', message: 'Pitbox could not update this Skill.', hint: 'Check its source and preview again.' }]
    }
  } }))
  await open(page, '/')
  await page.getByRole('button', { name: /Operations.*Partially completed/ }).click()
  const details = page.getByRole('dialog').getByTestId('action-error-details')
  await expect(details.locator('dd')).toHaveText(['second-skill', 'Pitbox could not update this Skill.', 'Check its source and preview again.', 'update-failed'])
})

test('opens a partial installation review for only the unattempted Skills', async ({ page }) => {
  const remaining = ['fixture-active', ...Array.from({ length: 20 }, (_, i) => 'pending-' + i)]
  let reviewed
  await page.route('**/api/operations', route => route.fulfill({ json: {
    current_operation: null,
    last_operation: {
      id: '00000000-0000-4000-8000-000000000001', label: 'Sync Skills', kind: 'sync-all',
      status: 'partial', done: 1, total: 2, done_items: ['fixture-external', 'fixture-active'],
      planned_items: ['fixture-external', ...remaining], remaining_items: remaining,
      skipped_items: ['skipped-skill'],
      completed_installations: [{ skill: 'fixture-active', target: 'agents' }, { skill: 'fixture-external', target: 'agents' }],
      remaining_installations: remaining.map(skill => ({ skill, target: 'claude-code' })),
      recovery_command: 'pitbox sync-all --resume 00000000-0000-4000-8000-000000000001'
    }
  } }))
  await page.route('**/api/manage-state?*', route => {
    reviewed = new URL(route.request().url()).searchParams.get('names')?.split(',')
    return route.fulfill({ json: { skills: [], install_targets: [], warnings: [] } })
  })
  await open(page, '/')
  await page.getByRole('button', { name: /Operations.*Partially completed/ }).click()
  const result = page.getByRole('dialog', { name: 'Installation results' })
  await result.getByText('Skipped (1)', { exact: true }).click()
  await expect(result.getByText('skipped-skill', { exact: true })).toBeVisible()
  const pending = result.locator('details').filter({ hasText: 'Not run (21)' })
  await pending.getByText('Not run (21)', { exact: true }).click()
  const completed = result.locator('details').filter({ hasText: 'Completed items (2)' })
  await completed.getByText('Completed items (2)', { exact: true }).click()
  await expect(completed.getByRole('listitem').filter({ hasText: 'fixture-active' })).toContainText('General agents')
  await expect(pending.getByRole('listitem').filter({ hasText: 'fixture-active' })).toContainText('Claude Code')
  await expect(pending.getByText('fixture-external', { exact: true })).toHaveCount(0)
  await expect(pending.getByText('1 more. Use Copy command to review the full list.')).toBeVisible()
  await result.getByRole('button', { name: 'Review remaining installations' }).click()
  await expect(page.getByRole('dialog', { name: 'Choose agents' })).toBeVisible()
  await expect.poll(() => reviewed).toEqual(remaining)
})
