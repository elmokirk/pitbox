import { expect, open, test } from '../fixture.mjs'
import { countClicks } from './clicks.mjs'

test('check the local server in one branded Connect view', async ({ page }, testInfo) => {
  const click = countClicks(testInfo)
  await open(page, '/')
  const setupResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/agents/setup')
  await click(page.getByRole('button', { name: 'Connect agents', exact: true }), 'Open Connect agents')
  const dialog = page.getByRole('dialog', { name: 'Connect your agent' })
  await expect(page.getByRole('dialog')).toHaveCount(1)
  for (const name of ['Claude Code', 'Codex', 'Pi', 'OpenCode', 'Hermes']) {
    await expect(dialog.getByRole('img', { name, exact: true }).first()).toBeVisible()
  }
  await expect(dialog).not.toContainText(/npm (install|link)/)
  await expect(dialog.getByText('pitbox connect codex --json', { exact: true })).toBeVisible()
  const setup = await (await setupResponse).json()
  expect(JSON.parse(setup.genericStdioJson).mcpServers.pitbox).toMatchObject({
    args: ['<pitbox-package>/scripts/mcp-server.mjs'],
    env: { PITBOX_ROOT: '<pitbox-workspace>' }
  })
  const machinePath = /(?:[a-z]:[\\/]|%3a(?:%5c|%2f)|\\\\|\/(?:home|Users|tmp|var)\/)/i
  expect(JSON.stringify(setup)).not.toMatch(machinePath)
  expect(await dialog.textContent()).not.toMatch(machinePath)
  const probe = page.waitForResponse(response => new URL(response.url()).pathname === '/api/agents/probe')
  await click(dialog.getByRole('button', { name: 'Check local server' }), 'Check local server')
  const response = await probe
  expect(response.request().postDataJSON()).toEqual({})
  expect(await response.json()).toEqual({ server: 'ready', clientConnection: 'unknown', toolCount: 8 })
  await expect(dialog.getByRole('status')).toContainText('8 tools advertised')
  await expect(dialog.getByText(/Verify Pitbox in your agent/)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    const path = testInfo.outputPath(`connect-${width}.png`)
    await dialog.screenshot({ path })
    await testInfo.attach(`Connect agents at ${width}`, { path, contentType: 'image/png' })
  }

  const supplied = 'C:/synthetic private?token=fixture-secret'
  const rejected = await page.request.post('/api/agents/probe', {
    headers: { origin: new URL(page.url()).origin },
    data: { path: supplied, encoded: encodeURIComponent(supplied) }
  })
  expect(rejected.status()).toBe(400)
  expect(await rejected.json()).toMatchObject({ error: {
    code: 'agent-probe-invalid-body', message: expect.any(String), hint: expect.any(String)
  } })
  const raw = await rejected.text()
  for (const rejectedValue of [supplied, encodeURIComponent(supplied), 'fixture-secret']) expect(raw).not.toContain(rejectedValue)
})
