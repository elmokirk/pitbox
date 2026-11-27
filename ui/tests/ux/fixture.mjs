import { test as base } from '@playwright/test'
import { startFixtureUi } from '../visual/server.mjs'

export { expect } from '@playwright/test'
export const test = base.extend({
  fixtureProfile: ['standard', { option: true }],
  fixtureUi: [async ({ fixtureProfile }, use) => {
    const server = await startFixtureUi(fixtureProfile)
    try { await use(server) } finally { await server.dispose() }
  }, { timeout: 30_000 }],
  baseURL: async ({ fixtureUi }, use) => use(fixtureUi.baseURL),
  page: async ({ page, baseURL }, use) => {
    const origin = new URL(baseURL).origin
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    await use(page)
  },
})

export async function open(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.getElementById('__nuxt')?.__vue_app__?.$nuxt?.isHydrating === false)
}
