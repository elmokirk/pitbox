import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/stress/*.stress.mjs', 'tests/stress/history-properties.test.mjs'],
    setupFiles: ['tests/setup-config.mjs'],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 120000,
    hookTimeout: 120000
  }
});
