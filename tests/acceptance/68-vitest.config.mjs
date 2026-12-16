// Plan 0.1.1 acceptance folder. Run through `node tests/acceptance/68-gate.mjs`, which compares passed ids with 68-expected.json.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  test: {
    include: ['tests/acceptance/68-*.test.mjs'],
    globalSetup: ['tests/acceptance/68-global-setup.mjs'],
    // CLI-heavy files: few workers, generous limits; journeys spawn the real installer.
    maxWorkers: 3,
    testTimeout: 180000,
    hookTimeout: 300000
  }
});
