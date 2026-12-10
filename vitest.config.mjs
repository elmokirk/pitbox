import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vitest/config';

const gate=process.env.npm_lifecycle_event==='test:gate';
const notices='tests/third-party-notices.test.mjs';

export default defineConfig({
  // Root tests import standalone UI TypeScript without running Nuxt.
  tsconfig: 'tests/tsconfig.json',
  // Nuxt's #shared alias, for UI server code that root tests import directly.
  resolve: {alias: {'#shared': fileURLToPath(new URL('./ui/shared', import.meta.url))}},
  test: {
    // CLI-heavy files otherwise spawn one Node process per CPU at once (particularly costly on Windows).
    maxWorkers: 4,
    setupFiles: ['tests/setup-home.mjs'],
    // One generous limit: most tests spawn the CLI, and CI runners on Windows/macOS are slow.
    // Hosted Windows runners measured 4-5x slower than a local Windows machine (13 s locally, >60 s on CI).
    testTimeout: process.env.CI&&process.platform==='win32'?120000:30000,
    // Setup hooks export or pack the product (spawn timeouts up to 180 s); the 10 s default fails under load.
    hookTimeout: 180000,
    // `npm run test:gate` runs only the publish gate (tests/*.gate.mjs). Every other run, including the
    // default suite, skips it: the publish gate packs and installs the npm tarball.
    exclude: ['node_modules/**', 'skills/**', 'ingest/**', 'private/**', 'ui/**'],
    // Vitest 5 inline projects inherit the settings above. Finish the source/I/O-heavy notices
    // file before starting the other root files, which retain their four-worker pool.
    // Keep includes at project level: inherited include arrays are concatenated.
    ...(gate ? {include:['tests/*.gate.mjs']} : {projects:[
      {test:{name:'notices',include:[notices],sequence:{groupOrder:0}}},
      {test:{name:'scale-reads',include:['tests/repro/scale.repro.mjs'],sequence:{groupOrder:2}}},
      {test:{name:'root',include:['tests/*.test.mjs','tests/contracts/*.test.mjs'],exclude:[notices],sequence:{groupOrder:1}}}
    ]})
  }
});
