import {defineConfig} from 'vitest/config';

export default defineConfig({test:{include:['tests/e2e/*.e2e.mjs'],fileParallelism:false,maxWorkers:1,testTimeout:60000}});
