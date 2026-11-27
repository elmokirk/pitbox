import {defineConfig} from 'vitest/config';

export default defineConfig({
  tsconfig: 'tests/tsconfig.json',
  test:{include:['tests/e2e/*.e2e.mjs'],fileParallelism:false,maxWorkers:1,testTimeout:60000}
});
