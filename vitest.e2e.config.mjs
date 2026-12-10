import {defineConfig} from 'vitest/config';

export default defineConfig({
  tsconfig: 'tests/tsconfig.json',
  test:{include:['tests/e2e/*.e2e.mjs'],setupFiles:['tests/setup-config.mjs'],fileParallelism:false,maxWorkers:1,testTimeout:60000}
});
