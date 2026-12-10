import { createHash } from 'node:crypto'
import { mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from '@playwright/test'
import { repository, startFixtureUi } from './server.mjs'

async function outsideRepository(directory) {
  const root = await realpath(repository)
  const parent = await realpath(directory).catch(async error => {
    if (error.code !== 'ENOENT' || path.dirname(directory) === directory) throw error
    return path.join(await outsideRepository(path.dirname(directory)), path.basename(directory))
  })
  const relative = path.relative(root, parent)
  if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) {
    throw new Error('CAPTURE_OUTPUT: Screenshot output is inside the repository. Choose a private directory outside it.')
  }
  return parent
}

async function capture() {
  const { values, positionals } = parseArgs({
    options: { out: { type: 'string' }, fixture: { type: 'string', default: 'standard' } },
    allowPositionals: true,
  })
  const routes = [...new Set(positionals)]
  if (!values.out || !routes.length || routes.some(route => !/^\/(?!\/)/.test(route) || route.includes('\\'))) {
    throw new Error('CAPTURE_ARGS: An output directory and local routes are required. Use capture.mjs --out <private-dir> / /audit.')
  }
  const out = await outsideRepository(path.resolve(values.out))
  const server = await startFixtureUi(values.fixture)
  let browser
  try {
    await mkdir(out, { recursive: true })
    browser = await chromium.launch()
    for (const [width, height] of [[1280, 800], [1440, 900]]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
      await page.route('**/*', route => new URL(route.request().url()).origin === new URL(server.baseURL).origin ? route.continue() : route.abort())
      for (const route of routes) {
        const response = await page.goto(new URL(route, server.baseURL).href, { waitUntil: 'networkidle' })
        if (!response?.ok()) throw new Error('CAPTURE_ROUTE: A route did not load successfully. Check the supplied route and retry.')
        await page.evaluate(() => document.fonts.ready.then(() => undefined))
        const slug = new URL(route, server.baseURL).pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 48) || 'home'
        const suffix = createHash('sha256').update(route).digest('hex').slice(0, 12)
        const file = `${slug}-${suffix}-${width}x${height}.png`
        await page.screenshot({ path: path.join(out, file), animations: 'disabled' })
        console.log(file)
      }
      await page.close()
    }
  } finally {
    try { await browser?.close() } finally { await server.dispose() }
  }
}

capture().catch(error => {
  console.error(error.message.startsWith('CAPTURE_') ? error.message
    : 'CAPTURE_RUN: Screenshot capture could not finish. Check the arguments, output permissions, and Playwright Chromium installation.')
  process.exitCode = 1
})
