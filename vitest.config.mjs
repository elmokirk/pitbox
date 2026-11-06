import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vitest/config';

export default defineConfig({
  // Nuxt's #shared alias, for UI server code that root tests import directly.
  resolve: {alias: {'#shared': fileURLToPath(new URL('./ui/shared', import.meta.url))}},
  test: {
    // CLI-heavy files otherwise spawn one Node process per CPU at once (particularly costly on Windows).
    maxWorkers: 4,
    setupFiles: ['tests/setup-home.mjs'],
    // One generous limit: most tests spawn the CLI, and CI runners on Windows/macOS are slow.
    testTimeout: 30000,
    // Setup hooks export or pack the product (spawn timeouts up to 180 s); the 10 s default fails under load.
    hookTimeout: 180000,
    // `npm run test:gate` runs only the publish gate (tests/*.gate.mjs). Every other run, including the
    // default suite, skips it: the publish gate packs and installs the npm tarball.
    include: process.env.npm_lifecycle_event === 'test:gate' ? ['tests/*.gate.mjs'] : ['tests/*.test.mjs'],
    exclude: ['node_modules/**', 'skills/**', 'ingest/**', 'private/**', 'ui/**']
  }
});
