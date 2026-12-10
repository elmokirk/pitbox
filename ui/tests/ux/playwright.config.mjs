import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/ux',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 8_000, toHaveScreenshot: { pathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}{ext}' } },
  use: { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', actionTimeout: 15_000 },
})
