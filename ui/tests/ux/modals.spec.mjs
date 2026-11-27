import { readdir, readFile } from 'node:fs/promises'
import { expect, open, test } from './fixture.mjs'

const directory = new URL('./modals/', import.meta.url)
const registrations = (await readdir(directory)).filter(name => name.endsWith('.json')).sort()
for (const file of registrations) {
  for (const modal of JSON.parse(await readFile(new URL(file, directory), 'utf8'))) {
    test.describe(`${file} ${modal.title}`, () => {
      async function show(page) {
        await open(page, modal.route)
        const trigger = page.getByRole('button', { name: modal.trigger, exact: true })
        await trigger.focus()
        await trigger.press('Enter')
        const dialog = page.getByRole('dialog', { name: modal.title, exact: true })
        await expect(dialog).toBeVisible()
        return { dialog, trigger, primary: dialog.getByRole('button', { name: modal.primary, exact: true }) }
      }

      for (const dismiss of ['Escape', modal.cancel]) {
        test(`${dismiss} closes the sole dialog without executing`, async ({ page }) => {
          let writes = 0
          page.on('request', request => { if (new URL(request.url()).pathname === '/api/actions/execute') writes++ })
          const { dialog, trigger } = await show(page)
          await expect(page.getByRole('dialog')).toHaveCount(1)
          await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
          if (dismiss === 'Escape') await page.keyboard.press('Escape')
          else await dialog.getByRole('button', { name: dismiss, exact: true }).last().click()
          await expect(dialog).toBeHidden()
          await expect(trigger).toBeFocused()
          expect(writes).toBe(0)
        })
      }

      test('footer buttons fit the 1280×800 viewport with at most one vertical scroll region', async ({ page }) => {
        const { dialog, primary } = await show(page)
        const cancel = dialog.getByRole('button', { name: modal.cancel, exact: true }).last()
        for (const button of [primary, cancel]) {
          await expect(button).toBeVisible()
          const box = await button.boundingBox()
          expect(box.y).toBeGreaterThanOrEqual(0)
          expect(box.y + box.height).toBeLessThanOrEqual(800)
        }
        const scrollRegions = await dialog.evaluate(element => [element, ...element.querySelectorAll('*')]
          .filter(node => /auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight).length)
        expect(scrollRegions).toBeLessThanOrEqual(1)
      })

      test(`${modal.closeTodo ? `todo(${modal.closeTodo}) ` : ''}provides a Cancel button`, async ({ page }) => {
        const { dialog } = await show(page)
        test.fail(Boolean(modal.closeTodo), 'Current label is Close')
        await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible({ timeout: 1_000 })
      })

      if (modal.write) {
        test(`${modal.countTodo ? `todo(${modal.countTodo}) ` : ''}names the action and affected count`, async ({ page }) => {
          const { primary } = await show(page)
          await expect(primary).toBeEnabled()
          test.fail(Boolean(modal.countTodo), 'Current primary label is generic')
          const pattern = modal.primaryPattern || '^(?:Activate|Deactivate|Turn off|Add|Delete|Remove|Install) \\d+ Skills?\\b'
          await expect(primary).toHaveAccessibleName(new RegExp(pattern), { timeout: 1_000 })
        })
      }
    })
  }
}
