import { expect, open, test } from '../fixture.mjs'

// AC6 (ADR-004): one Source-grouped Inbox review, preselected, with an install handoff for exactly the activated Skills.
test.use({ fixtureProfile: 'source-review' })

const bar = page => page.getByRole('region', { name: 'Selected skills' })
const group = (page, title) => page.getByRole('checkbox', { name: `Select ${title}`, exact: true })

test('reviews Inbox Skills by Source and installs exactly the activated ones', async ({ page, fixtureUi }) => {
  test.setTimeout(180_000)
  await open(page, '/ingest')
  await page.getByRole('link', { name: 'Review 6 Skills', exact: true }).click()
  await expect(page).toHaveURL(/\?review=1$/)
  await expect(page.getByRole('tab', { name: /candidates/i })).toHaveCount(0)

  // Groups by Source, collapsed, every eligible Skill preselected; legacy Skills get their own group without a path.
  for (const title of ['acme/tool-kit', 'acme/writing-kit', 'Source not recorded · loose-note']) {
    await expect(page.getByRole('button', { name: title, exact: true })).toHaveAttribute('aria-expanded', 'false')
    await expect(group(page, title)).toBeChecked()
  }
  await expect(bar(page).getByRole('button', { name: 'Activate 6 Skills', exact: true })).toBeVisible()
  // The review offers one header action, adding a Source; Skills list actions stay on the Skills page.
  await expect(page.getByRole('link', { name: 'Add a source', exact: true })).toHaveAttribute('href', '/ingest')
  for (const name of ['Check for updates', 'Skills list actions']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  const text = await page.locator('main').innerText()
  for (const forbidden of [fixtureUi.root, fixtureUi.root.replaceAll('\\', '/'), 'skills/inbox']) expect(text).not.toContain(forbidden)

  // Partly active Source and a Bundle with its nested Skill read-only.
  const writing = page.locator('.inbox-group').filter({ has: page.getByRole('button', { name: 'acme/writing-kit', exact: true }) })
  await expect(writing.getByText('1 of 4 active', { exact: true })).toBeVisible()
  // A Source with a risky Skill says so before it is opened.
  await expect(writing.getByText('1 High finding', { exact: true })).toBeVisible()
  const tools = page.locator('.inbox-group').filter({ has: page.getByRole('button', { name: 'acme/tool-kit', exact: true }) })
  await expect(tools.getByText('Bundle', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'acme/tool-kit', exact: true }).click()
  await expect(page.getByText('Bundle with 1 more Skill, activates as a whole')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Select tool-helper', exact: true })).toHaveCount(0)

  // One checkbox selects or clears a whole Source.
  await group(page, 'acme/tool-kit').uncheck()
  await expect(bar(page).getByRole('button', { name: 'Activate 4 Skills', exact: true })).toBeVisible()
  await group(page, 'acme/tool-kit').check()
  await expect(bar(page).getByRole('button', { name: 'Activate 6 Skills', exact: true })).toBeVisible()

  // A single deselection makes the Source partial and survives a refresh.
  await page.getByRole('button', { name: 'acme/writing-kit', exact: true }).click()
  // Review columns by default; the risky row carries the shared High finding badge.
  const table = page.getByRole('table', { name: 'Skills list' }).last()
  for (const name of ['Name', 'Description', 'Findings', 'Version', 'Status']) await expect(table.getByRole('columnheader', { name, exact: true })).toBeVisible()
  for (const name of ['Declared author', 'Installations', 'Bundle', 'Prefix', 'Source date']) await expect(table.getByRole('columnheader', { name, exact: true })).toHaveCount(0)
  const row = name => table.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) })
  await expect(row('writing-risky').locator('.cell-findings').getByText('1 High finding', { exact: true })).toBeVisible()
  await expect(row('writing-risky').locator('.cell-name').getByText('1 High finding', { exact: true })).toBeHidden()
  await expect(row('writing-draft').getByText(/High finding/)).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Select writing-edit', exact: true }).uncheck()
  await expect(group(page, 'acme/writing-kit')).toHaveAttribute('aria-checked', 'mixed')
  await page.reload()
  await page.waitForFunction(() => document.getElementById('__nuxt')?.__vue_app__?.$nuxt?.isHydrating === false)
  await expect(bar(page).getByRole('button', { name: 'Activate 5 Skills', exact: true })).toBeVisible()
  await expect(group(page, 'acme/writing-kit')).toHaveAttribute('aria-checked', 'mixed')

  // Activation names the selection, so the High finding goes through "Review the risks".
  const preview = page.waitForRequest(request => new URL(request.url()).pathname === '/api/actions/preview')
  await bar(page).getByRole('button', { name: 'Activate 5 Skills', exact: true }).click()
  const selected = ['loose-note', 'tool-kit', 'tool-single', 'writing-draft', 'writing-risky']
  expect((await preview).postDataJSON().intent.names.sort()).toEqual(selected)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Review the risks', exact: true }).click()
  await dialog.getByRole('button', { name: 'Accept risks and activate 5 Skills', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Activation results', exact: true })).toBeVisible({ timeout: 120_000 })
  const done = dialog.getByRole('list', { name: 'Item results' }).getByRole('listitem').filter({ has: page.getByText('Done', { exact: true }) })
  await expect(done.first()).toBeVisible()
  const activated = (await done.locator('strong').allInnerTexts()).map(name => name.trim()).sort()
  expect(activated).toEqual(expect.arrayContaining(selected))
  expect(activated).not.toContain('writing-edit')

  // The receipt hands exactly the activated names to the agent installation review.
  const manage = page.waitForRequest(request => new URL(request.url()).pathname === '/api/manage-state')
  await dialog.getByRole('button', { name: 'Install in agents', exact: true }).click()
  expect(new URL((await manage).url()).searchParams.get('names').split(',').sort()).toEqual(activated)
  for (const name of activated) await expect(dialog.getByRole('rowheader', { name, exact: true })).toBeVisible()
  await expect(dialog.getByRole('rowheader', { name: 'writing-edit', exact: true })).toHaveCount(0)
})

// Product/UX: an import ends with one primary step into the Inbox review of the new Skills.
test('hands an imported Source to the Inbox review', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, '/ingest')
  await page.getByRole('tab', { name: 'Uploaded files', exact: true }).click()
  await page.getByRole('button', { name: 'Review import', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Confirm changes', exact: true }).click()
  await expect(dialog).toHaveAccessibleName('Import results', { timeout: 90_000 })
  await dialog.getByRole('link', { name: 'Review 1 new Skill', exact: true }).click()
  await expect(page).toHaveURL(/\/\?review=1$/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // The new Source is listed and preselected next to the earlier ones.
  await expect(group(page, 'fixture-upload.zip')).toBeChecked()
  await expect(bar(page).getByRole('button', { name: 'Activate 7 Skills', exact: true })).toBeVisible()
})

// Product/UX: in the Skills list grouped by Source, a section's checkbox selects only that Source's Skills.
test('selects all Skills of one Source in the grouped Skills list', async ({ page }) => {
  await open(page, '/?group=source')
  await page.getByRole('checkbox', { name: 'Select all 4 Skills from acme/writing-kit', exact: true }).check()
  await expect(bar(page).getByText('4 selected', { exact: true })).toBeVisible()
  for (const name of ['writing-draft', 'writing-edit', 'writing-risky', 'writing-style']) await expect(page.getByRole('checkbox', { name: `Select ${name}`, exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Select tool-single', exact: true })).not.toBeChecked()
})

// Product/UX: on a phone the per-Source counts stay readable instead of running off screen.
test('keeps the Source counts visible at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, '/?review=1')
  const counts = page.locator('.inbox-group .group-counts')
  await expect(counts).toHaveCount(3)
  for (const box of await counts.evaluateAll(nodes => nodes.map(node => ({ right: node.getBoundingClientRect().right, overflow: node.scrollWidth - node.clientWidth })))) {
    expect(box.right).toBeLessThanOrEqual(390)
    expect(box.overflow).toBeLessThanOrEqual(0)
  }
  await expect(counts.first()).toHaveText(/^\d+ selected \/ \d+ matching \/ \d+ in Inbox$/)
  // The High finding badge sits under the Skill name, so it shows without scrolling to the Findings column.
  await page.getByRole('button', { name: 'acme/writing-kit', exact: true }).click()
  const name = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'writing-risky', exact: true }) }).locator('.cell-name')
  await expect(name.getByText('1 High finding', { exact: true })).toBeInViewport()
  // Description and Status give way on a phone; the name, its badge and the version stay.
  const table = page.getByRole('table', { name: 'Skills list' }).last()
  for (const column of ['Description', 'Status']) await expect(table.getByRole('columnheader', { name: column, exact: true })).toBeHidden()
  await expect(table.getByRole('columnheader', { name: 'Version', exact: true })).toBeVisible()
})
