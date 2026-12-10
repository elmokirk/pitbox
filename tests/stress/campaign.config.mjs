import {defineConfig} from 'vitest/config';

// Separate from the ten-minute stress suite. One test owns setup through cleanup.
export default defineConfig({test:{
  include:['tests/stress/*.campaign.mjs', 'tests/stress/campaign.*.test.mjs'],
  setupFiles:['tests/setup-config.mjs'], fileParallelism:false, maxWorkers:1, testTimeout:900000, hookTimeout:30000,
  retry:0
}});
