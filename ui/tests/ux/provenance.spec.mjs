import path from 'node:path'
import { expect, open, test } from './fixture.mjs'

test.use({ fixtureProfile: 'provenance' })

for (const width of [1280, 1440]) {
  test(`Skills list and reader display recorded source provenance at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await open(page, '/?q=fixture-provenance')
    const table = page.getByRole('table', { name: 'Skills list' })
    for (const label of ['Declared author', 'Verified owner', 'Library', 'Prefix', 'Source date']) {
      await expect(table.getByRole('columnheader', { name: label })).toBeVisible()
    }
    const rows = [
      ['github', 'Example Author', 'verified-org', 'sample', '2025-02-03'],
      ['npx', '', 'installer-org', '', 'imported 2026-04-05'],
      ['local', 'Local Author', '', '', ''],
      ['absent', '', '', '', ''],
    ]
    for (const [name, author, owner, prefix, date] of rows) {
      const row = table.getByRole('row').filter({ hasText: `fixture-provenance-${name}` })
      await expect(row.locator('.cell-author')).toHaveText(author)
      await expect(row.locator('.cell-source_owner')).toHaveText(owner)
      await expect(row.locator('.cell-library')).toHaveText('fixture-library-1')
      await expect(row.locator('.cell-prefix')).toHaveText(prefix)
      await expect(row.locator('.cell-source_date')).toHaveText(date)
    }
    await expect(table).not.toContainText('packages/example')
    await expect(table).not.toContainText(/provenance-(?:path|token)-canary/)
    await expect(table.getByRole('row').filter({ hasText: 'fixture-provenance-unsafe' }).locator('.cell-prefix')).toHaveText('p'.repeat(95) + '…')
    await expect(table.getByRole('columnheader', { name: 'Source date' })).toBeInViewport({ ratio: 1 })
    const capture = process.env.PITBOX_PROVENANCE_CAPTURE
    if (capture) await page.screenshot({ path: path.join(capture, `54-07b-table-${width}.png`) })

    for (const [name, author, owner, prefix, date] of rows) {
      await open(page, `/skills/fixture-provenance-${name}`)
      const reader = page.getByRole('article')
      await expect(reader.getByRole('heading', { name: `fixture-provenance-${name}` })).toBeVisible()
      const value = label => reader.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]')
      for (const [label, text] of [['Declared author', author], ['Verified owner', owner], ['Library', 'fixture-library-1'], ['Prefix', prefix], ['Source date', date]]) {
        await expect(value(label)).toHaveText(text)
      }
      await expect(reader).not.toContainText('packages/example')
      if (name === 'github') {
        if (capture) await page.screenshot({ path: path.join(capture, `54-07b-reader-${width}.png`) })
      }
    }
  })

  test(`shows the upstream-folder tooltip on Tab and hover at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await open(page, '/skills/fixture-provenance-github')
    const reader = page.getByRole('article')
    const tooltipTrigger = reader.getByRole('button', { name: 'Upstream folder information' })
    await expect(tooltipTrigger).toBeVisible()
    await reader.getByRole('link', { name: /Repository/ }).focus()
    await page.keyboard.press('Tab')
    await expect(tooltipTrigger).toBeFocused()
    await expect.soft(page.getByRole('tooltip'), 'Tab').toHaveText('packages/example', { timeout: 2_000 })
    await page.keyboard.press('Tab')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await tooltipTrigger.hover()
    await expect.soft(page.getByRole('tooltip'), 'hover').toHaveText('packages/example', { timeout: 2_000 })
  })
}

test('uses the available Name column width and keeps long names discoverable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 })
  await open(page, '/?q=fixture-provenance')
  const table = page.getByRole('table', { name: 'Skills list' })
  const fitting = table.getByRole('link', { name: 'fixture-provenance-invalid-date', exact: true })
  await expect.soft.poll(() => fitting.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  const longName = 'fixture-provenance-' + 'long-name-'.repeat(8) + 'example'
  const long = table.getByRole('link', { name: longName, exact: true })
  await expect(long).toHaveCSS('text-overflow', 'ellipsis')
  await expect.poll(() => long.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  const select = long.locator('xpath=ancestor::tr').getByRole('checkbox')
  const tooltip = page.getByRole('tooltip')
  await select.focus()
  await page.keyboard.press('Tab')
  await expect(long).toBeFocused()
  await expect.soft(tooltip, 'keyboard').toHaveText(longName, { timeout: 2_000 })
  await select.focus()
  await expect(tooltip).toHaveCount(0)
  await long.hover()
  await expect(tooltip, 'hover').toHaveText(longName, { timeout: 2_000 })
})

test('keeps Library on one line and exposes the full name with a keyboard tooltip', async ({ page }) => {
  await open(page, '/?q=fixture-provenance')
  const table = page.getByRole('table', { name: 'Skills list' })
  const row = table.getByRole('row').filter({ hasText: 'fixture-provenance-legacy' })
  const library = row.getByText('fixture-library-with-a-long-name-for-the-table-tooltip', { exact: true })
  const actions = table.getByRole('button', { name: /^Actions for fixture-provenance-/ })
  await expect(actions).toHaveCount(8)
  for (const action of await actions.all()) {
    await expect.soft(action).toBeInViewport({ ratio: 1, timeout: 1_000 })
  }
  await expect.soft(library).toHaveCSS('white-space', 'nowrap')
  await expect.soft(library).toHaveCSS('text-overflow', 'ellipsis')
  await expect.soft.poll(() => library.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  const skillName = row.getByRole('link', { name: 'fixture-provenance-legacy' })
  await skillName.focus()
  await page.keyboard.press('Tab')
  await expect(library).toBeFocused()
  await expect(skillName).not.toHaveAttribute('aria-describedby', /.+/)
  await expect(library).toHaveAttribute('aria-describedby', /.+/)
  const tooltipId = await library.getAttribute('aria-describedby')
  // The closed Skill-name tooltip can briefly remain mounted during its exit animation.
  const tooltip = page.getByRole('tooltip').and(page.locator(`[id=${JSON.stringify(tooltipId)}]`))
  await expect(tooltip).toHaveText('fixture-library-with-a-long-name-for-the-table-tooltip')
})

test('uses the same text style for sortable and plain headers', async ({ page }) => {
  await open(page, '/?q=fixture-provenance')
  const table = page.getByRole('table', { name: 'Skills list' })
  const plain = table.getByRole('columnheader', { name: 'Verified owner' })
  const sortable = table.getByRole('button', { name: 'Declared author column options' })
  const style = await plain.evaluate(el => {
    const { color, fontSize, fontWeight, letterSpacing, lineHeight, textTransform } = getComputedStyle(el)
    return { color, fontSize, fontWeight, letterSpacing, lineHeight, textTransform }
  })
  for (const [property, value] of Object.entries(style)) {
    await expect.soft(sortable).toHaveCSS(property.replace(/[A-Z]/g, char => '-' + char.toLowerCase()), value)
  }
})

for (const [name, label] of [['local', 'Internal'], ['legacy', 'Official']]) {
  test(`shows the ${label} origin badge`, async ({ page }) => {
    await open(page, `/skills/fixture-provenance-${name}`)
    await expect(page.getByRole('article').locator('.reader-badges').getByText(label, { exact: true })).toBeVisible()
  })
}

for (const name of ['boolean', 'number', 'null', 'unknown']) {
  test(`shows an unclassified origin for the ${name} layer`, async ({ page }) => {
    await open(page, `/skills/fixture-layer-${name}`)
    const reader = page.getByRole('article')
    await expect(reader.locator('.reader-badges').getByText('Unclassified origin', { exact: true })).toBeVisible({ timeout: 2_000 })
    await reader.getByRole('button', { name: 'Source and provenance' }).click()
    await expect(reader.getByText('Source layer', { exact: true }).locator('xpath=following-sibling::dd[1]')).toHaveText('Unclassified origin')
  })
}

test('normalises invalid layer types in the registry projection', async ({ request }) => {
  const response = await request.get('/api/registry')
  expect(response.ok()).toBe(true)
  const { skills } = await response.json()
  for (const name of ['boolean', 'number', 'null']) {
    expect.soft(skills.find(skill => skill.name === `fixture-layer-${name}`)?.layer).toBeNull()
  }
})

test('shows the GitHub repository next to its verified owner', async ({ page }) => {
  await open(page, '/skills/fixture-provenance-github')
  const reader = page.getByRole('article')
  const badges = reader.locator('.reader-badges')
  await expect.soft(badges.getByText('External', { exact: true })).toBeVisible({ timeout: 2_000 })
  await expect(badges.getByText('Active', { exact: true })).toBeVisible()
  const owner = reader.getByText('Verified owner', { exact: true }).locator('xpath=following-sibling::dd[1]')
  await expect(owner).toHaveText('verified-org')
  await expect(owner.locator('xpath=following-sibling::*[1]')).toHaveText('Source')
  await expect(owner.locator('xpath=following-sibling::dd[1]').getByRole('link', { name: /Repository/ }))
    .toHaveAttribute('href', 'https://github.com/verified-org/example')
})

test('uses the import date when the recorded change date is impossible', async ({ page }) => {
  await open(page, '/?q=fixture-provenance-invalid-date')
  const row = page.getByRole('row').filter({ hasText: 'fixture-provenance-invalid-date' })
  await expect.soft(row.locator('.cell-source_date')).toHaveText('imported 2026-04-05')
  await open(page, '/skills/fixture-provenance-invalid-date')
  const date = page.getByRole('article').getByText('Source date', { exact: true }).locator('xpath=following-sibling::dd[1]')
  await expect(date).toHaveText('imported 2026-04-05')
})

test('keeps legacy attribution and workspace history in the provenance disclosure', async ({ page }) => {
  await open(page, '/skills/fixture-provenance-legacy')
  const reader = page.getByRole('article')
  await expect(reader.getByText('Declared author', { exact: true }).locator('xpath=following-sibling::dd[1]')).toHaveText('')
  await expect(reader.getByText('Source date', { exact: true }).locator('xpath=following-sibling::dd[1]')).toHaveText('')
  const disclosure = reader.getByRole('button', { name: 'Source and provenance' })
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  await disclosure.click()
  for (const [label, value] of [
    ['Last changed', '2025-01-02 by mcp:example-agent (reported by the client)'],
    ['Author', 'example'],
    ['Author handle', '@example'],
  ]) {
    await expect.soft(reader.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]')).toHaveText(value)
  }
})

test('migrates the old default once and keeps later column choices after reload', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('provenance-test-seeded')) return
    localStorage.setItem('skill-table-columns', '["name","author","version","lifecycle","installations","library"]')
    sessionStorage.setItem('provenance-test-seeded', 'true')
  })
  const route = '/?q=fixture-provenance'
  await open(page, route)
  const table = page.getByRole('table', { name: 'Skills list' })
  const header = label => table.getByRole('columnheader', { name: label })
  await expect(header('Verified owner')).toBeVisible()
  await expect(header(/Version/)).toHaveCount(0)
  const menu = page.getByRole('button', { name: 'Choose table columns' })
  for (const column of ['Verified owner', 'Source date', 'Prefix', 'Version']) {
    await menu.click()
    await page.getByRole('menuitemcheckbox', { name: column, exact: true }).click()
    if (await page.getByRole('menu').isVisible()) await page.keyboard.press('Escape')
  }
  await expect(header(/Version/)).toBeVisible()
  await expect(header('Verified owner')).toHaveCount(0)
  await open(page, route)
  await expect.soft(header(/Version/)).toBeVisible()
  await expect(header('Verified owner')).toHaveCount(0)
})

test('the registry API and reader suppress sensitive source metadata', async ({ page, request }) => {
  const registry = await request.get('/api/registry')
  expect(registry.ok()).toBe(true)
  const github = (await registry.json()).skills.find(skill => skill.name === 'fixture-provenance-github')
  expect(github).toBeDefined()
  expect(github).not.toHaveProperty('upstream_path')
  for (const route of ['/api/registry', '/api/skill-detail?name=fixture-provenance-unsafe']) {
    const response = await request.get(route)
    expect(response.ok()).toBe(true)
    expect(await response.text()).not.toMatch(/provenance-(?:path|token)-canary/)
  }
  await open(page, '/skills/fixture-provenance-unsafe')
  const reader = page.getByRole('article')
  await expect(reader.getByRole('heading', { name: 'fixture-provenance-unsafe' })).toBeVisible()
  await expect(reader.getByText(/<b>Example api-key/, { exact: false })).toBeVisible()
  await expect(reader).not.toContainText(/provenance-(?:path|token)-canary/)
  await expect(reader.getByRole('button', { name: 'Upstream folder information' })).toHaveCount(0)
})
