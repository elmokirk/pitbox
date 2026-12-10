import {defineConfig} from 'vitest/config';

export default defineConfig({
  // CLI and UI subprocesses use the per-test fixture home.
  test: {include: ['tests/repro/*.repro.mjs','tests/operations.test.mjs','tests/scale-activation.test.mjs'], maxWorkers: 1, hookTimeout: 30000, testTimeout: 90000}
});
