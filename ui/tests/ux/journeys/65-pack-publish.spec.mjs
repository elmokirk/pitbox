import fs from 'node:fs'
import path from 'node:path'
import { expect, open, test } from '../fixture.mjs'

// AC12: publish a Pack from the Pack page through a fake gh; Private is preselected and the receipt shows the URL.
test.use({ fixtureProfile: 'pack-publish' })

test('publishes a Pack privately from the Pack page and shows its URL', async ({ page, fixtureUi }) => {
  test.setTimeout(120_000)
  await open(page, '/packs')
  await page.getByRole('button', { name: 'Actions for team-tools', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Share as repository' }).click()
  const share = page.getByRole('dialog', { name: 'Share as repository' })
  await share.getByRole('textbox', { name: 'GitHub repository' }).fill('example/team-tools')
  await expect(share.getByRole('radio', { name: /^Private/ })).toBeChecked()
  await share.getByRole('button', { name: 'Publish to GitHub', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: 'Publish privately', exact: true })
  await expect(confirm).toBeEnabled({ timeout: 60_000 })
  await confirm.click()
  await expect(dialog.getByTestId('publish-url')).toContainText('https://github.com/example/team-tools', { timeout: 60_000 })
  // The fake gh created exactly one private remote; a private publish leaves the member manifests unmarked.
  const remotes = path.join(path.dirname(fixtureUi.root), 'remotes', 'example')
  expect(fs.readFileSync(path.join(remotes, 'team-tools.visibility'), 'utf8')).toBe('private')
  expect(fs.readFileSync(path.join(fixtureUi.root, 'skills/active/meta/team-alpha/skill.yaml'), 'utf8')).toContain('publication: private')
})

test('exports a Pack from the same Share menu into the managed export folder', async ({ page, fixtureUi }) => {
  test.setTimeout(120_000)
  await open(page, '/packs')
  await page.getByRole('button', { name: 'Actions for team-tools', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Share as repository' }).click()
  const share = page.getByRole('dialog', { name: 'Share as repository' })
  await share.getByRole('textbox', { name: 'GitHub repository' }).fill('example/team-tools')
  await share.getByRole('button', { name: 'Export', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: 'Export', exact: true })
  await expect(confirm).toBeEnabled({ timeout: 60_000 })
  await confirm.click()
  await expect(dialog.getByRole('status').filter({ hasText: 'Exported to the Pitbox export folder' })).toBeVisible({ timeout: 60_000 })
  // The managed folder holds the generated repository; nothing was published.
  const parent = path.dirname(fixtureUi.root)
  const exported = fs.readdirSync(parent, { recursive: true }).map(file => String(file).replaceAll('\\', '/')).filter(file => file.endsWith('exports/team-tools/skillpack.yaml'))
  expect(exported).toHaveLength(1)
  expect(fs.existsSync(path.join(parent, 'remotes', 'example', 'team-tools.visibility'))).toBe(false)
})
